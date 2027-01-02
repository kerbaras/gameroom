import { DurableObject } from 'cloudflare:workers';
import type { SavedGame } from '@tapup/engine/runtime';
import { buildOf } from '../src/build';
import { Hub, type Binding, type Conn } from '../src/hub';
import { RoomStore, type Room } from '../src/rooms';
import type { Env } from './index';

const SAVED = 'room';
const SAVED_GAME = 'game';
const MAX_MESSAGE = 16 * 1024;
/** How often a room with a game running checks whether it has something to save: what a restart can take from the game. */
const TICK_MS = 1_000;
/** How stale the saved "last used" time may get before it is written again. */
const ACTIVE_SLACK_MS = 5 * 60_000;
/** How long a game waits for the screens that were sent for the new build: one that cannot move must not hold the room. */
const UPDATE_MS = 5_000;
const MAX_WAITS = 2;

/** What a socket carries through hibernation: the room it reached and what it holds there. */
interface Attachment {
  code: string;
  binding?: Binding;
  /** Set on a TV's socket that was given this code to open a room with and has not said hello yet. */
  opening?: boolean;
  /** The build of the page behind the socket; none for a page from before pages said so. */
  build?: string;
}

const attached = (ws: WebSocket) => ws.deserializeAttachment() as Attachment | null;
/** Who a screen is in its room, whichever socket it comes back on. */
const screenOf = (binding: Binding) => (binding.role === 'tv' ? 'tv' : binding.seatId);

/** The game a start message names; the message is as the phone sent it, so it may name none. */
const gameOf = (raw: unknown) => {
  const gameId = (raw as { d?: { gameId?: unknown } } | null)?.d?.gameId;
  return typeof gameId === 'string' ? gameId : null;
};

/** A start the room is holding back while screens move to its build. */
interface HeldStart {
  /** The start the room's host asked for last, and the seat that asked. */
  raw: unknown;
  by: string;
  /** How many more times it waits for a screen that is still away when its time is up. */
  waits: number;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * One room. It lives in the Cloudflare location nearest the TV that opened it, and the phones in
 * front of that TV connect to it there.
 *
 * Between events an idle room is dropped from memory with its sockets left open (hibernation), so
 * the room is saved whenever it changes and rebuilt from storage and the sockets' attachments on
 * the next event. A running game is the exception: its timers are in memory, so the room stays
 * awake while it plays. The game is saved every second it changes, and a restart (every deploy is
 * one) goes on with it from there once the TV and the phones are back.
 */
export class RoomObject extends DurableObject<Env> {
  private code = '';
  private readonly store: RoomStore;
  private readonly hub: Hub;
  private readonly conns = new Map<WebSocket, Conn>();
  /** The room as last written to storage. */
  private saved: string | null = null;
  private savedActiveAt = 0;
  /** The running game's `steps` when it was last written to storage; null with none stored. */
  private savedSteps: number | null = null;
  private alarmAt: number | null = null;
  private tick: ReturnType<typeof setInterval> | undefined;
  /** The build of the pages this server hands out; unknown when it could not be read, and then no start is held. */
  private build: string | undefined;
  /** The screens already sent for this build: one that came back without it is not sent again. */
  private readonly sent = new Set<string>();
  /** The screens sent for this build that a start still waits for. */
  private readonly moving = new Set<string>();
  private held: HeldStart | undefined;
  /** When the version of the Worker that `build` belongs to was made; unknown without the binding, and then the room keeps its own. */
  private builtAt: number;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.builtAt = Date.parse(env.CF_VERSION_METADATA?.timestamp ?? '');
    this.store = new RoomStore({
      roomTtlMs: Number(env.ROOM_TTL_MIN ?? 180) * 60_000,
      seatGraceMs: Number(env.SEAT_GRACE_SEC ?? 60) * 1000,
      randomCode: () => this.code,
      maxRooms: 1,
    });
    this.hub = new Hub(
      this.store,
      (msg, extra) => (extra === undefined ? console.log(msg) : console.log(msg, extra)),
      () => this.settle(),
    );
    void ctx.blockConcurrencyWhile(async () => {
      const [room, game, alarmAt, build] = await Promise.all([
        ctx.storage.get<Room>(SAVED),
        ctx.storage.get<SavedGame>(SAVED_GAME),
        ctx.storage.getAlarm(),
        servedBuild(env.ASSETS),
      ]);
      this.alarmAt = alarmAt;
      this.build = build;
      if (room) this.restore(room, game);
      else if (game) void ctx.storage.delete(SAVED_GAME);
    });
  }

  private restore(room: Room, game?: SavedGame): void {
    // A room saved before games had levels has picked none.
    room.levels ??= {};
    this.code = room.code;
    this.saved = JSON.stringify({ ...room, lastActiveAt: 0 });
    this.savedActiveAt = room.lastActiveAt;
    this.store.adopt(room);
    let tv = false;
    const seated = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const binding = attached(ws)?.binding;
      if (!binding) continue;
      this.hub.adopt(this.connFor(ws), binding);
      if (binding.role === 'tv') tv = true;
      else seated.add(binding.seatId);
    }
    // A restart closes every socket without a word: the seats wait for their phones, and the game goes on from where it was saved.
    if (room.tvConnected && !tv) this.store.tvLeft(room);
    for (const seat of room.seats) if (seat.connected && !seated.has(seat.id)) this.store.padLeft(room, seat.id);
    if (game) this.savedSteps = -1;
    if (room.phase === 'playing') this.hub.resume(room, game);
    this.settle();
  }

  override async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    this.code ||= url.searchParams.get('room') ?? '';
    // A TV opening a new room is turned away from a code that is taken or about to be.
    // Only a room or another TV opening one holds the code: a socket that merely named it does not.
    const opening = url.searchParams.has('open');
    const held = () => this.ctx.getWebSockets().some((ws) => attached(ws)?.opening);
    if (opening && (this.store.size > 0 || held())) return new Response(null, { status: 409 });
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server);
    this.follow(url.searchParams.get('site'), url.searchParams.get('at'));
    const build = url.searchParams.get('build') ?? undefined;
    server.serializeAttachment({ code: this.code, ...(opening && { opening }), ...(build && { build }) } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * A deploy does not restart a room with a game in play: it stays on the version before while the site moves on, and its
   * screens move with the site once the game is over. Every socket reaches the room through the site as it is now, which
   * says the build it serves and when its version was made; a room told of a later one than its own takes that for the
   * build its screens are to be on. An earlier one is the site still answering from the version before, and is not followed.
   */
  private follow(build: string | null, at: string | null): void {
    const builtAt = Date.parse(at ?? '');
    if (!build || !(builtAt > this.builtAt)) return;
    this.build = build;
    this.builtAt = builtAt;
    this.sent.clear();
  }

  override webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): void {
    if (typeof data !== 'string' || data.length > MAX_MESSAGE) return;
    let raw: unknown;
    try {
      raw = JSON.parse(data);
    } catch {
      return;
    }
    this.code ||= attached(ws)?.code ?? '';
    const conn = this.connFor(ws);
    if (this.fromAnotherTv(conn, raw)) {
      // Its own room is gone and the code now belongs to someone else: it starts over with a new one.
      conn.send({ t: 'error', d: { code: 'room_closed' } });
      conn.close();
      return;
    }
    const before = this.hub.bindingOf(conn);
    if (!this.holdsStart(conn, raw)) this.hub.handle(conn, raw);
    const binding = this.hub.bindingOf(conn);
    if (binding !== before) {
      const build = attached(ws)?.build;
      ws.serializeAttachment({ code: this.code, binding, ...(build && { build }) } satisfies Attachment);
    }
    if (this.held) {
      // A phone on the page before that took a seat meanwhile moves too.
      this.sendBehind();
      if (this.moved()) this.startHeld();
    }
    this.settle();
  }

  /**
   * A deploy leaves the sockets open, so a room can wake on this server with screens still on the pages before it,
   * and a game whose server side changed sends those a view they cannot draw. When the host starts a game, every
   * such screen is sent for the new page first, by closing its socket: a page asks for the build whenever it
   * connects, loads itself again and takes its seat back. The start is held meanwhile and goes ahead by itself once
   * they are back, or after `UPDATE_MS` for a screen that could not move. True when the message is a start it holds.
   */
  private holdsStart(conn: Conn, raw: unknown): boolean {
    const host = this.hub.bindingOf(conn);
    const room = this.store.get(this.code);
    const msg = raw as { t?: unknown; d?: { action?: unknown } } | null;
    if (msg?.t !== 'menu') return false;
    if (!room || room.phase === 'playing' || host?.role !== 'pad' || host.seatId !== room.hostId) return false;
    if (msg.d?.action !== 'start') {
      // The host went on to something else, another game or the lobby: the start is not wanted any more.
      if (this.held) clearTimeout(this.held.timer);
      this.held = undefined;
      this.hub.setStarting(this.code, null);
      return false;
    }
    if (this.held) {
      // The host may be another player by now, or have picked another game.
      this.held.raw = raw;
      this.held.by = host.seatId;
      this.hub.setStarting(this.code, gameOf(raw));
      return true;
    }
    if (this.build === undefined) return false;
    this.sendBehind();
    // Screens sent for a start the host has dropped since are waited for by this one.
    if (this.moved()) {
      this.keepToFirstLevels(raw);
      return false;
    }
    this.held = { raw, by: host.seatId, waits: MAX_WAITS, timer: setTimeout(() => this.startHeld(), UPDATE_MS) };
    this.hub.setStarting(this.code, gameOf(raw));
    return true;
  }

  /** Closes the socket of every screen behind this server's build that was not sent before; a start waits for those. */
  private sendBehind(): void {
    for (const ws of this.ctx.getWebSockets()) {
      const { binding, build } = attached(ws) ?? {};
      if (!binding || build === this.build || this.sent.has(screenOf(binding))) continue;
      this.sent.add(screenOf(binding));
      this.moving.add(screenOf(binding));
      // What it held is its page's to take back on the next socket.
      ws.serializeAttachment(null);
      this.gone(ws);
    }
  }

  /**
   * A game about to start on a TV that did not move to this server's build is played as its first level, which every TV draws.
   * A start the room turns down changes nothing.
   */
  private keepToFirstLevels(start: unknown): void {
    if (this.connected('tv') && !this.onBuild('tv') && this.hub.canStart(this.code, start)) this.hub.firstLevels(this.code);
  }

  /** True once every screen a start waits for is back on this server's build. */
  private moved(): boolean {
    return [...this.moving].every((screen) => this.onBuild(screen));
  }

  private connected(screen: string): boolean {
    return this.ctx.getWebSockets().some((ws) => {
      const binding = attached(ws)?.binding;
      return binding && screenOf(binding) === screen;
    });
  }

  private onBuild(screen: string): boolean {
    return this.ctx.getWebSockets().some((ws) => {
      const { binding, build } = attached(ws) ?? {};
      return binding && screenOf(binding) === screen && build === this.build;
    });
  }

  /**
   * Starts the game the host asked for, on the socket the room's host has now. A start the room turns down while a screen is
   * still loading its new page (the host's own, the TV, or a player the game cannot do without) waits for it a little longer.
   * So does one with a screen that is back on the page before: the site hands that out for a moment after a deploy, and the
   * screen asks again.
   */
  private startHeld(): void {
    if (!this.held) return;
    const held = this.held;
    clearTimeout(held.timer);
    this.held = undefined;
    const pad = (seatId: string | null | undefined) =>
      this.ctx.getWebSockets().find((ws) => {
        const binding = attached(ws)?.binding;
        return binding?.role === 'pad' && binding.seatId === seatId;
      });
    const away = [...this.moving].some((screen) => !this.connected(screen));
    const behind = [...this.moving].some((screen) => this.connected(screen) && !this.onBuild(screen));
    const ready = pad(held.by) && this.connected('tv') && this.hub.canStart(this.code, held.raw);
    if (held.waits > 0 && (behind || (away && !ready))) {
      this.held = { ...held, waits: held.waits - 1, timer: setTimeout(() => this.startHeld(), UPDATE_MS) };
      return;
    }
    // A screen that has not moved by now is not waited for again.
    this.moving.clear();
    // The one who asked may have handed the room over meanwhile; a start nobody here asked for is dropped.
    const host = pad(this.store.get(this.code)?.hostId);
    if (host && pad(held.by)) {
      this.keepToFirstLevels(held.raw);
      this.hub.handle(this.connFor(host), held.raw);
    }
    this.hub.setStarting(this.code, null);
    this.settle();
  }

  /** True for a hello from a TV that is not this room's: one Durable Object holds one room. */
  private fromAnotherTv(conn: Conn, raw: unknown): boolean {
    const room = this.store.get(this.code);
    if (!room || this.hub.bindingOf(conn)) return false;
    const msg = raw as { t?: unknown; d?: { tvToken?: unknown } } | null;
    return msg?.t === 'tv.hello' && msg.d?.tvToken !== room.tvToken;
  }

  override webSocketClose(ws: WebSocket): void {
    this.gone(ws);
  }

  override webSocketError(ws: WebSocket): void {
    this.gone(ws);
  }

  private gone(ws: WebSocket): void {
    const conn = this.conns.get(ws);
    this.conns.delete(ws);
    try {
      ws.close();
    } catch {
      // already closed
    }
    if (conn) this.hub.disconnected(conn);
    this.settle();
  }

  /** Stands in for the 5 s sweep of a server that never sleeps: wakes the room when a seat or the room is due to expire. */
  override alarm(): void {
    this.alarmAt = null;
    this.hub.sweep();
    this.settle();
  }

  private connFor(ws: WebSocket): Conn {
    let conn = this.conns.get(ws);
    if (!conn) {
      conn = {
        transport: 'ws',
        send: (msg) => {
          try {
            ws.send(JSON.stringify(msg));
          } catch {
            // closed under us: its close event follows
          }
        },
        close: () => {
          // Whatever it held is no longer its own, even if the room sleeps before the close completes.
          ws.serializeAttachment(null);
          try {
            ws.close(1000);
          } catch {
            // already closed
          }
        },
      };
      this.conns.set(ws, conn);
    }
    return conn;
  }

  /**
   * Run after every event: saves the room if it changed, sets the next wake-up, and keeps a playing
   * room awake, where it also runs every `TICK_MS`. Storage writes are the scarce thing here, so neither a message that changes nothing
   * but the time the room was last used nor a wake-up moving later costs one.
   */
  private settle(onTick = false): void {
    const room = this.store.get(this.code);
    const json = room ? JSON.stringify({ ...room, lastActiveAt: 0 }) : null;
    if (json !== this.saved || (room && room.lastActiveAt - this.savedActiveAt > ACTIVE_SLACK_MS)) {
      this.saved = json;
      this.savedActiveAt = room?.lastActiveAt ?? 0;
      if (room) void this.ctx.storage.put(SAVED, room);
      else void this.ctx.storage.deleteAll();
    }
    // An alarm that comes early finds nothing to sweep and is set again; one that comes late would miss its moment.
    const at = this.store.nextSweepAt();
    if (at === null ? this.alarmAt !== null : this.alarmAt === null || at < this.alarmAt) {
      this.alarmAt = at;
      if (at === null) void this.ctx.storage.deleteAlarm();
      else void this.ctx.storage.setAlarm(at);
    }
    if (room?.phase === 'playing') this.tick ??= setInterval(() => this.settle(true), TICK_MS);
    else if (this.tick !== undefined) {
      clearInterval(this.tick);
      this.tick = undefined;
    }
    this.saveGame(onTick);
  }

  /** Written when the game begins, then once a tick at most, since it changes with every input; one that is over is removed at once. */
  private saveGame(onTick: boolean): void {
    const game = this.hub.gameOf(this.code);
    const saved = game?.save();
    if (!game || !saved) {
      if (this.savedSteps !== null) void this.ctx.storage.delete(SAVED_GAME);
      this.savedSteps = null;
    } else if ((onTick || this.savedSteps === null) && game.steps !== this.savedSteps) {
      this.savedSteps = game.steps;
      // A game whose state cannot be stored still plays; it is the one a restart ends.
      this.ctx.storage.put(SAVED_GAME, saved).catch((err: unknown) => console.log(`${saved.gameId}: not saved`, err));
    }
  }
}

/** The build of the page these files hand out; `undefined` when it cannot be read. */
export async function servedBuild(assets: Fetcher): Promise<string | undefined> {
  try {
    const page = await assets.fetch('https://tapup.tv/');
    return page.ok ? buildOf(await page.text()) : undefined;
  } catch {
    return undefined;
  }
}
