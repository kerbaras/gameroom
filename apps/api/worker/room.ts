import { DurableObject } from 'cloudflare:workers';
import type { SavedGame } from '@tapup/engine/runtime';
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

/** What a socket carries through hibernation: the room it reached and what it holds there. */
interface Attachment {
  code: string;
  binding?: Binding;
  /** Set on a TV's socket that was given this code to open a room with and has not said hello yet. */
  opening?: boolean;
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

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new RoomStore({
      roomTtlMs: Number(env.ROOM_TTL_MIN ?? 180) * 60_000,
      seatGraceMs: Number(env.SEAT_GRACE_SEC ?? 60) * 1000,
      randomCode: () => this.code,
      maxRooms: 1,
    });
    this.hub = new Hub(this.store, (msg, extra) => (extra === undefined ? console.log(msg) : console.log(msg, extra)));
    void ctx.blockConcurrencyWhile(async () => {
      const [room, game, alarmAt] = await Promise.all([
        ctx.storage.get<Room>(SAVED),
        ctx.storage.get<SavedGame>(SAVED_GAME),
        ctx.storage.getAlarm(),
      ]);
      this.alarmAt = alarmAt;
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
      const binding = (ws.deserializeAttachment() as Attachment | null)?.binding;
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
    const held = () => this.ctx.getWebSockets().some((ws) => (ws.deserializeAttachment() as Attachment | null)?.opening);
    if (opening && (this.store.size > 0 || held())) return new Response(null, { status: 409 });
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ code: this.code, ...(opening && { opening }) } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  override webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): void {
    if (typeof data !== 'string' || data.length > MAX_MESSAGE) return;
    let raw: unknown;
    try {
      raw = JSON.parse(data);
    } catch {
      return;
    }
    this.code ||= (ws.deserializeAttachment() as Attachment | null)?.code ?? '';
    const conn = this.connFor(ws);
    if (this.fromAnotherTv(conn, raw)) {
      // Its own room is gone and the code now belongs to someone else: it starts over with a new one.
      conn.send({ t: 'error', d: { code: 'room_closed' } });
      conn.close();
      return;
    }
    const before = this.hub.bindingOf(conn);
    this.hub.handle(conn, raw);
    const binding = this.hub.bindingOf(conn);
    if (binding !== before) ws.serializeAttachment({ code: this.code, binding } satisfies Attachment);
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

  /** A game changes with every input, so it is written once a tick at most; one that is over is removed at once. */
  private saveGame(onTick: boolean): void {
    const game = this.hub.gameOf(this.code);
    const saved = game?.save();
    if (!game || !saved) {
      if (this.savedSteps !== null) void this.ctx.storage.delete(SAVED_GAME);
      this.savedSteps = null;
    } else if (onTick && game.steps !== this.savedSteps) {
      this.savedSteps = game.steps;
      // A game whose state cannot be stored still plays; it is the one a restart ends.
      this.ctx.storage.put(SAVED_GAME, saved).catch((err: unknown) => console.log(`${saved.gameId}: not saved`, err));
    }
  }
}
