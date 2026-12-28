import { ClientMsg, RoomCode, type ErrorCode, type ServerMsg } from '../shared/protocol';
import { RoomStore, type Room } from './rooms';

/** One client connection, whatever transport carries it. */
export interface Conn {
  readonly transport: 'ws' | 'sse';
  send(msg: ServerMsg): void;
  close(): void;
}

type Binding = { role: 'tv'; code: string } | { role: 'pad'; code: string; seatId: string };

interface Links {
  tv: Conn | null;
  pads: Map<string, Conn>;
}

/** Routes messages between connections and rooms. */
export class Hub {
  private readonly bindings = new Map<Conn, Binding>();
  private readonly links = new Map<string, Links>();

  constructor(
    readonly store: RoomStore,
    private readonly log: (msg: string, extra?: unknown) => void = () => {},
  ) {}

  handle(conn: Conn, raw: unknown): void {
    const parsed = ClientMsg.safeParse(raw);
    if (!parsed.success) {
      this.log('dropped invalid message', parsed.error.issues[0]);
      return;
    }
    const msg = parsed.data;
    switch (msg.t) {
      case 'ping':
        conn.send({ t: 'pong', d: { c: msg.d.c, s: Date.now() } });
        return;
      case 'tv.hello':
        return this.tvHello(conn, msg.d.tvToken);
      case 'pad.hello':
        return this.padHello(conn, msg.d);
    }
  }

  private linksFor(code: string): Links {
    let links = this.links.get(code);
    if (!links) this.links.set(code, (links = { tv: null, pads: new Map() }));
    return links;
  }

  private tvHello(conn: Conn, tvToken?: string): void {
    this.unbind(conn);
    const room = this.store.openForTv(tvToken);
    const links = this.linksFor(room.code);
    if (links.tv && links.tv !== conn) this.drop(links.tv);
    links.tv = conn;
    this.bindings.set(conn, { role: 'tv', code: room.code });
    conn.send({ t: 'welcome', d: { role: 'tv', code: room.code, token: room.tvToken } });
    this.log(`tv attached to room ${room.code} over ${conn.transport}`);
    this.broadcast(room);
  }

  private padHello(conn: Conn, d: { code: string; name?: string; playerToken?: string }): void {
    const fail = (code: ErrorCode) => conn.send({ t: 'error', d: { code } });
    const code = RoomCode.safeParse(d.code);
    if (!code.success) return fail('room_not_found');
    this.unbind(conn);
    const result = this.store.join(code.data, d);
    if (!result.ok) return fail(result.error);

    const room = this.store.get(code.data)!;
    const links = this.linksFor(room.code);
    const previous = links.pads.get(result.seat.id);
    if (previous && previous !== conn) this.drop(previous);
    links.pads.set(result.seat.id, conn);
    this.bindings.set(conn, { role: 'pad', code: room.code, seatId: result.seat.id });
    conn.send({
      t: 'welcome',
      d: { role: 'pad', code: room.code, playerId: result.seat.id, token: result.seat.token },
    });
    this.log(`pad seated in room ${room.code} over ${conn.transport}`);
    this.broadcast(room);
  }

  /** Call when a transport loses its connection. */
  disconnected(conn: Conn): void {
    const room = this.unbind(conn);
    if (room) this.broadcast(room);
  }

  private unbind(conn: Conn): Room | undefined {
    const binding = this.bindings.get(conn);
    if (!binding) return undefined;
    this.bindings.delete(conn);
    const room = this.store.get(binding.code);
    const links = this.links.get(binding.code);
    if (!room || !links) return undefined;
    if (binding.role === 'tv') {
      links.tv = null;
      this.store.tvLeft(room);
    } else {
      links.pads.delete(binding.seatId);
      this.store.padLeft(room, binding.seatId);
    }
    return room;
  }

  /** Closes a connection that a newer one replaced, without marking its seat as gone. */
  private drop(conn: Conn): void {
    this.bindings.delete(conn);
    conn.close();
  }

  private broadcast(room: Room): void {
    const links = this.links.get(room.code);
    if (!links) return;
    const msg: ServerMsg = { t: 'room', d: this.store.snapshot(room) };
    links.tv?.send(msg);
    for (const pad of links.pads.values()) pad.send(msg);
  }

  sweep(): void {
    const { changed, closed } = this.store.sweep();
    for (const room of changed) this.broadcast(room);
    for (const room of closed) {
      const links = this.links.get(room.code);
      this.links.delete(room.code);
      if (!links) continue;
      for (const conn of [links.tv, ...links.pads.values()]) {
        if (!conn) continue;
        this.bindings.delete(conn);
        conn.send({ t: 'error', d: { code: 'room_closed' } });
        conn.close();
      }
      this.log(`room ${room.code} closed`);
    }
  }
}
