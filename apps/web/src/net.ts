import { ServerMsg, type ClientMsg } from '../../../packages/shared/protocol';
import { remoteServer, serverUrl } from './site';

export type Status = 'connecting' | 'open';
export type TransportKind = 'ws' | 'sse';

interface Transport {
  send(msg: ClientMsg): void;
  close(): void;
}

interface TransportEvents {
  onOpen(): void;
  onMessage(raw: string): void;
  onClose(): void;
}

function openWebSocket(ev: TransportEvents, room?: string): Transport {
  const ws = new WebSocket(serverUrl(room ? `/ws?room=${room}` : '/ws', 'ws'));
  ws.onopen = ev.onOpen;
  ws.onmessage = (e) => ev.onMessage(String(e.data));
  ws.onclose = ev.onClose;
  return {
    send: (msg) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg)),
    close: () => ws.close(),
  };
}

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
  return {
    send: (msg) =>
      void fetch(serverUrl(`/in?sid=${sid}`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg),
        keepalive: true,
      })
        .then((res) => res.ok || close())
        .catch(close),
    close,
  };
}

const OPEN_TIMEOUT_MS = 5_000;
const PING_MS = 15_000;
const SILENCE_MS = 35_000;
const WS_ATTEMPTS = 2;

export interface Link {
  send(msg: ClientMsg): void;
  close(): void;
}

export interface LinkHandlers {
  /** Called on every (re)connect: send the hello here. */
  onOpen(link: Link): void;
  onMessage(msg: ServerMsg): void;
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

  const link: Link = {
    send: (msg) => transport?.send(msg),
    close: () => {
      stopped = true;
      clearTimeout(retryTimer);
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
        handlers.onOpen(link);
      },
      onMessage(raw) {
        lastHeard = Date.now();
        try {
          const msg = ServerMsg.safeParse(JSON.parse(raw));
          if (msg.success) handlers.onMessage(msg.data);
          else console.warn('dropped invalid message', raw);
        } catch {
          console.warn('dropped non-JSON message');
        }
      },
      onClose() {
        if (done) return;
        done = true;
        clearTimeout(openTimer);
        if (transport === mine) transport = null;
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
    const openTimer = window.setTimeout(() => mine.close(), OPEN_TIMEOUT_MS);
  }

  const pingTimer = window.setInterval(() => {
    if (!transport) return;
    if (lastHeard && Date.now() - lastHeard > SILENCE_MS) return transport.close();
    transport.send({ t: 'ping', d: { c: Date.now() } });
  }, PING_MS);

  // Phones suspend sockets when the screen locks; come straight back on wake.
  function onVisible() {
    if (document.visibilityState !== 'visible' || stopped) return;
    if (!transport) {
      retryMs = 300;
      open();
    } else {
      transport.send({ t: 'ping', d: { c: Date.now() } });
    }
  }
  document.addEventListener('visibilitychange', onVisible);

  open();
  return link;
}
