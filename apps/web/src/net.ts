import { ServerMsg, type ClientMsg } from '@tapup/shared/protocol';
import { buildOf } from './build';
import { remoteServer, serverUrl } from './site';

export type Status = 'connecting' | 'open';
export type TransportKind = 'ws' | 'sse';

interface Transport {
  /** `replay` marks an input sent again after a reconnect, which must arrive in the order it was made. */
  send(msg: ClientMsg, replay?: boolean): void;
  close(): void;
}

interface TransportEvents {
  onOpen(): void;
  onMessage(raw: string): void;
  onClose(): void;
}

function openWebSocket(ev: TransportEvents, room?: string): Transport {
  const at = new URL(serverUrl('/ws', 'ws'));
  if (room) at.searchParams.set('room', room);
  // The room does not start a game on a page behind its own build: it sends the page for the new one first.
  const build = buildOf(document);
  if (build) at.searchParams.set('build', build);
  const ws = new WebSocket(at);
  ws.onopen = ev.onOpen;
  ws.onmessage = (e) => ev.onMessage(String(e.data));
  ws.onclose = ev.onClose;
  return {
    send: (msg) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg)),
    close: () => ws.close(),
  };
}

const KEEPALIVE_MAX = 32_000;

function openSse(ev: TransportEvents): Transport {
  const sid = crypto.randomUUID();
  const es = new EventSource(serverUrl(`/sse?sid=${sid}`));
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    es.close();
    ev.onClose();
  };
  es.onopen = ev.onOpen;
  es.onmessage = (e) => ev.onMessage(String(e.data));
  // EventSource retries by itself, but the server forgets the sid; start over instead.
  es.onerror = close;
  // Browsers refuse a keepalive request once those in flight carry 64 KiB; past half of that, do without it.
  let keptAlive = 0;
  const post = (msg: ClientMsg) => {
    const body = JSON.stringify(msg);
    const keepalive = keptAlive + body.length <= KEEPALIVE_MAX;
    if (keepalive) keptAlive += body.length;
    return fetch(serverUrl(`/in?sid=${sid}`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive,
    })
      .then((res) => void (res.ok || close()))
      .catch(close)
      .finally(() => void (keepalive && (keptAlive -= body.length)));
  };
  let posted: Promise<unknown> = Promise.resolve();
  let replaying = 0;
  return {
    send: (msg, replay = false) => {
      // POSTs can overtake each other. A ping waits for those before it, so its pong still means they arrived;
      // replayed inputs, whatever is sent while they drain, and an engine turn's inputs go one at a time to arrive in the order made.
      const inOrder = replay || replaying > 0 || msg.t === 'ping' || (msg.t === 'input' && ofTurn(msg.d));
      if (replay) replaying++;
      const sent = inOrder ? posted.then(() => post(msg)) : post(msg);
      if (replay) void sent.finally(() => replaying--);
      posted = Promise.all([posted, sent]);
    },
    close,
  };
}

/** A swipe on the engine's turn-based phone builds on the one before. Other inputs, an aim among them, carry the whole answer or when it was made, and must not wait. */
const ofTurn = (d: unknown) =>
  typeof d === 'object' && d !== null && 'control' in d && 'turn' in d && d.turn !== undefined && !('value' in d && typeof d.value === 'object');

const OPEN_TIMEOUT_MS = 5_000;
const PING_MS = 15_000;
const SILENCE_MS = 35_000;
const WS_ATTEMPTS = 2;
/** How soon after an input the client asks whether it arrived. */
const CONFIRM_MS = 250;
/** An input older than this is not sent again: the room gives up a silent phone's seat after a minute. */
const RESEND_MS = 60_000;

type Input = Extract<ClientMsg, { t: 'input' }>;
/** An input the server has not confirmed; `ping` is the ping sent after it, whose pong confirms it. */
interface Unconfirmed {
  msg: Input;
  at: number;
  ping?: number;
}

export interface Link {
  send(msg: ClientMsg): void;
  close(): void;
}

export interface LinkHandlers {
  /** Called on every (re)connect: send the hello here. */
  onOpen(link: Link): void;
  onMessage(msg: ServerMsg): void;
  /** The server answered a ping `rtt` ms after it left, with its own time `serverAt`. */
  onPong?(rtt: number, serverAt: number): void;
  onStatus(status: Status, kind: TransportKind): void;
  /**
   * The room this screen belongs to, if it knows one, asked on every (re)connect. A server that
   * keeps each room in its own place (Cloudflare Workers) routes the socket by it.
   */
  room?(): string | undefined;
}

/**
 * A connection that stays up: WebSocket first, SSE + POST if a WebSocket
 * fails to open twice, reconnecting with backoff either way. A room server
 * on another origin is reached by WebSocket only: SSE and POST would need CORS.
 *
 * Game inputs are kept until a pong confirms them and are sent again after a
 * reconnect, so what a player does while the connection is cut still counts.
 */
export function connect(handlers: LinkHandlers): Link {
  const forced = new URLSearchParams(location.search).get('transport');
  let kind: TransportKind = forced === 'sse' && !remoteServer ? 'sse' : 'ws';
  let wsFailures = 0;
  let transport: Transport | null = null;
  let stopped = false;
  let retryMs = 300;
  let retryTimer: number | undefined;
  let lastHeard = 0;
  let unconfirmed: Unconfirmed[] = [];
  /** The game the unconfirmed inputs were made for. */
  let gameId: string | null = null;
  /** True once this connection's room snapshot has arrived: only then is it known which game inputs would reach. */
  let synced = false;
  /** Numbers each input so the server counts one that is sent twice once; starts at the time so a reload never reuses one. */
  let inputNo = Date.now();
  let lastPing = 0;
  /** When each ping not yet answered left, on the clock that setting the phone's time does not move. */
  const pinged = new Map<number, number>();
  let confirmTimer: number | undefined;

  function ping() {
    // A ping's number only orders it among the others: after the phone's clock is set back it is not the time.
    const c = (lastPing = Math.max(Date.now(), lastPing + 1));
    pinged.set(c, performance.now());
    if (synced) for (const input of unconfirmed) input.ping ??= c;
    transport?.send({ t: 'ping', d: { c } });
  }

  function confirmSoon() {
    confirmTimer ??= window.setTimeout(() => {
      confirmTimer = undefined;
      if (synced) ping();
    }, CONFIRM_MS);
  }

  /** The room as this connection first reports it: inputs for a game that is still running go out again. */
  function resend() {
    const fresh = Date.now() - RESEND_MS;
    unconfirmed = unconfirmed.filter((input) => input.at >= fresh);
    for (const input of unconfirmed) transport?.send(input.msg, true);
    if (unconfirmed.length > 0) ping();
  }

  function heard(msg: ServerMsg) {
    if (msg.t === 'pong') {
      unconfirmed = unconfirmed.filter((input) => input.ping === undefined || input.ping > msg.d.c);
      const left = pinged.get(msg.d.c);
      // Pongs come back in the order their pings left: one that is passed over was lost.
      for (const c of pinged.keys()) if (c <= msg.d.c) pinged.delete(c);
      if (left !== undefined) handlers.onPong?.(performance.now() - left, msg.d.s);
    } else if (msg.t === 'room') {
      const playing = msg.d.phase === 'playing' ? msg.d.gameId : null;
      // An input belongs to one game: never hand it to the next one.
      if (playing !== gameId) unconfirmed = [];
      gameId = playing;
      if (!synced) {
        synced = true;
        resend();
      }
    }
  }

  const link: Link = {
    send: (msg) => {
      if (msg.t !== 'input') return transport?.send(msg);
      const input: Input = { ...msg, n: ++inputNo };
      unconfirmed.push({ msg: input, at: Date.now() });
      if (!synced) return;
      transport?.send(input);
      confirmSoon();
    },
    close: () => {
      stopped = true;
      clearTimeout(retryTimer);
      clearTimeout(confirmTimer);
      clearInterval(pingTimer);
      document.removeEventListener('visibilitychange', onVisible);
      transport?.close();
    },
  };

  function open() {
    if (stopped) return;
    clearTimeout(retryTimer);
    handlers.onStatus('connecting', kind);
    let opened = false;
    let done = false;
    const events: TransportEvents = {
      onOpen() {
        opened = true;
        clearTimeout(openTimer);
        wsFailures = 0;
        retryMs = 300;
        lastHeard = Date.now();
        handlers.onStatus('open', kind);
        ping();
        handlers.onOpen(link);
      },
      onMessage(raw) {
        lastHeard = Date.now();
        let json: unknown;
        try {
          json = JSON.parse(raw);
        } catch {
          return console.warn('dropped non-JSON message', raw);
        }
        const msg = ServerMsg.safeParse(json);
        if (!msg.success) return console.warn('dropped invalid message', raw);
        if (transport === mine) heard(msg.data);
        handlers.onMessage(msg.data);
      },
      onClose() {
        if (done) return;
        done = true;
        clearTimeout(openTimer);
        if (transport === mine) {
          transport = null;
          synced = false;
          // A pong on the next connection says nothing about what was sent on this one.
          for (const input of unconfirmed) input.ping = undefined;
          pinged.clear();
        }
        if (stopped) return;
        if (!opened && kind === 'ws' && forced !== 'ws' && !remoteServer && ++wsFailures >= WS_ATTEMPTS) kind = 'sse';
        // A server without the fallback (Cloudflare Workers) refuses it outright: go back to the WebSocket.
        else if (!opened && kind === 'sse' && forced !== 'sse') kind = 'ws';
        handlers.onStatus('connecting', kind);
        retryTimer = window.setTimeout(open, retryMs);
        retryMs = Math.min(retryMs * 2, 5_000);
      },
    };
    const mine = kind === 'ws' ? openWebSocket(events, handlers.room?.()) : openSse(events);
    transport = mine;
    synced = false;
    const openTimer = window.setTimeout(() => mine.close(), OPEN_TIMEOUT_MS);
  }

  const pingTimer = window.setInterval(() => {
    if (!transport) return;
    if (lastHeard && Date.now() - lastHeard > SILENCE_MS) return transport.close();
    ping();
  }, PING_MS);

  // Phones suspend sockets when the screen locks; come straight back on wake.
  function onVisible() {
    if (document.visibilityState !== 'visible' || stopped) return;
    if (!transport) {
      retryMs = 300;
      open();
    } else {
      ping();
    }
  }
  document.addEventListener('visibilitychange', onVisible);

  open();
  return link;
}
