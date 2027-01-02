import { ClientMsg, LAUNCH_MS, LOAD_CAP_MS, RoomCode, type Avatar, type ErrorCode, type ServerMsg } from '@tapup/shared/protocol';
import { gameById } from '@tapup/games';
import type { GameDef, Player } from '@tapup/engine/game-sdk';
import { GameRuntime, type SavedGame } from '@tapup/engine/runtime';
import { RoomStore, type Room, type Seat } from './rooms';

/** One client connection, whatever transport carries it. */
export interface Conn {
  readonly transport: 'ws' | 'sse';
  send(msg: ServerMsg): void;
  close(): void;
}

export type Binding = { role: 'tv'; code: string } | { role: 'pad'; code: string; seatId: string };

/** A game the TV is naming: it begins once it has been named and every connected screen has its code. */
interface Launch {
  def: GameDef;
  named: boolean;
  loaded: Set<Conn>;
  timer: ReturnType<typeof setTimeout>;
}

/** How long the phones of a game that was taken back have to reconnect before the game is told they are away. */
export const RESUME_GRACE_MS = 5_000;

/** Whether this version of the game can show what a server before it saved. */
function fits(def: GameDef, { state, players }: SavedGame): boolean {
  try {
    def.tvView(state);
    for (const id of players) def.padView(state, id);
    return true;
  } catch {
    return false;
  }
}

interface Links {
  tv: Conn | null;
  pads: Map<string, Conn>;
}

/** Routes messages between connections and rooms. */
export class Hub {
  private readonly bindings = new Map<Conn, Binding>();
  private readonly links = new Map<string, Links>();
  private readonly games = new Map<string, GameRuntime>();
  /** Rooms whose TV is naming the game about to begin. */
  private readonly launches = new Map<string, Launch>();
  /** By room code: the game a start is waiting to begin, see `setStarting`. */
  private readonly starting = new Map<string, string>();
  /** A connection is a TV or a phone for its whole life, so it cannot trade one room for another. */
  private readonly roles = new WeakMap<Conn, Binding['role']>();

  constructor(
    readonly store: RoomStore,
    private readonly log: (msg: string, extra?: unknown) => void = () => {},
    /** Called when a game begins, for a server that stores it. */
    private readonly began: () => void = () => {},
  ) {}

  /** What a connection holds: nothing until its hello is accepted. */
  bindingOf(conn: Conn): Binding | undefined {
    return this.bindings.get(conn);
  }

  /** Takes back a connection that outlived this hub's memory, as the TV or the seat it was. */
  adopt(conn: Conn, binding: Binding): void {
    this.roles.set(conn, binding.role);
    this.bindings.set(conn, binding);
    const links = this.linksFor(binding.code);
    if (binding.role === 'tv') links.tv = conn;
    else links.pads.set(binding.seatId, conn);
  }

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
        return this.tvHello(conn, msg.d);
      case 'pad.hello':
        return this.padHello(conn, msg.d);
      case 'pad.look':
        return this.padLook(conn, msg.d.avatar);
      case 'menu':
        return this.menu(conn, msg.d);
      case 'loaded': {
        const code = this.bindings.get(conn)?.code;
        const launch = code === undefined ? undefined : this.launches.get(code);
        if (launch?.def.id !== msg.d.gameId) return;
        launch.loaded.add(conn);
        this.beginIfLoaded(code!);
        return;
      }
      case 'input': {
        const binding = this.bindings.get(conn);
        if (binding?.role === 'pad') this.games.get(binding.code)?.input(binding.seatId, msg.d, msg.n);
        return;
      }
    }
  }

  private menu(conn: Conn, d: Extract<ClientMsg, { t: 'menu' }>['d']): void {
    const binding = this.bindings.get(conn);
    const room = binding && this.store.get(binding.code);
    if (!room || binding.role !== 'pad' || binding.seatId !== room.hostId) return;
    if (d.action === 'focus') {
      const def = gameById(d.gameId);
      if (room.phase === 'playing' || !def) return;
      const level = room.levels[def.id];
      this.pickLevel(room, def, d.level);
      if (room.focus === def.id && room.levels[def.id] === level) return;
      room.focus = def.id;
      this.broadcast(room);
      return;
    }
    if (d.action === 'start') {
      if (!this.start(room, d.gameId, d.level)) conn.send({ t: 'error', d: { code: 'cannot_start' } });
      return;
    }
    if (d.action === 'end' && room.phase !== 'playing') return;
    if (d.action === 'lobby' && room.phase !== 'results') return;
    this.toLobby(room);
  }

  /** Tells the room's screens that its host's start of `gameId` waits to begin, or with null (or no such game) that it waits no more. */
  setStarting(code: string, gameId: string | null): void {
    if (gameId !== null && !gameById(gameId)) gameId = null;
    if ((this.starting.get(code) ?? null) === gameId) return;
    if (gameId === null) this.starting.delete(code);
    else this.starting.set(code, gameId);
    const room = this.store.get(code);
    if (room) this.broadcast(room);
  }

  /** True when the room would take this start from its host now: it rests, and enough of its players are here for the game. */
  canStart(code: string, raw: unknown): boolean {
    const room = this.store.get(code);
    const def = gameById((raw as { d?: { gameId?: string } } | null)?.d?.gameId ?? '');
    return !!room && !!def && room.phase !== 'playing' && !!this.dealtIn(room, def);
  }

  /** Remembers the level the host picked for a game; one the game does not have, or the TV cannot draw, changes nothing. */
  private pickLevel(room: Room, def: GameDef, level?: string): void {
    if (room.tvLevels && def.levels?.some(({ id }) => id === level)) room.levels[def.id] = level!;
  }

  /**
   * A TV page loaded before games had levels draws every game as its first, so the room forgets its picks while it is the TV,
   * and a game it finds running on another level ends: it would score gates the TV shows somewhere else.
   */
  private tvKnowsLevels(room: Room, knows: boolean): void {
    room.tvLevels = knows;
    if (knows) return;
    const def = room.phase === 'playing' ? gameById(room.gameId ?? '') : undefined;
    const level = def && room.levels[def.id];
    room.levels = {};
    if (level && level !== def.levels?.[0]?.id) this.toLobby(room);
  }

  /**
   * For a room at rest whose TV is a page from before this server's build: a level added since is one it has nothing to draw
   * with, so the room's games are played as their first until a TV page says hello again.
   */
  firstLevels(code: string): void {
    const room = this.store.get(code);
    if (room && room.phase !== 'playing') this.tvKnowsLevels(room, false);
  }

  private start(room: Room, gameId: string, level?: string): boolean {
    const def = gameById(gameId);
    if (!def || room.phase === 'playing' || !this.dealtIn(room, def)) return false;
    this.pickLevel(room, def, level);

    room.phase = 'playing';
    room.gameId = def.id;
    room.focus = def.id;
    room.results = null;
    room.leavers = [];
    room.quit = [];
    room.teams = null;
    this.broadcast(room);
    this.launch(room, def);
    return true;
  }

  /** The game begins once the TV has named it, so the console's card hides none of it. */
  private launch(room: Room, def: GameDef): void {
    const launch: Launch = {
      def,
      named: false,
      loaded: new Set(),
      timer: setTimeout(() => {
        launch.named = true;
        launch.timer = setTimeout(() => this.begin(room, def), LOAD_CAP_MS - LAUNCH_MS);
        this.beginIfLoaded(room.code);
      }, LAUNCH_MS),
    };
    this.launches.set(room.code, launch);
  }

  /** The game running in a room, for a server that stores it. */
  gameOf(code: string): GameRuntime | undefined {
    return this.games.get(code);
  }

  /**
   * Goes on from `saved` with the game of a room that outlived this hub's memory mid-game, or takes the room to the
   * lobby when it cannot. Call it once the room's connections are adopted.
   */
  resume(room: Room, saved?: SavedGame): void {
    const def = gameById(room.gameId ?? '');
    // A game this server no longer has cannot go on.
    if (room.phase !== 'playing' || !def) return this.toLobby(room);
    // Cut short before it was first saved, or saved by a version whose state this one cannot show. The screens may be on
    // that version's page, which is loaded again only while the room rests: starting over here could leave the phones blank.
    if (saved?.gameId !== def.id || !fits(def, saved)) return this.toLobby(room);
    const game = this.run(room, def, saved);
    // A seat that ran out after the game was last saved.
    for (const id of saved.players) {
      if (!room.seats.some((seat) => seat.id === id)) game.leave(id);
    }
    this.log(`${def.id} resumed in room ${room.code}`);
    // Every phone lost its connection with the server's memory and is on its way back: the game hears only of those that stay away.
    setTimeout(() => {
      if (this.games.get(room.code) !== game) return;
      for (const seat of room.seats) if (!seat.connected) game.connection(seat.id, false);
    }, RESUME_GRACE_MS).unref();
  }

  /** Begins a named game once no connected screen is still fetching it; a screen that is away is not waited for. */
  private beginIfLoaded(code: string): void {
    const launch = this.launches.get(code);
    const room = this.store.get(code);
    const links = this.links.get(code);
    if (!launch?.named || !room || !links) return;
    const screens = [links.tv, ...links.pads.values()];
    if (!screens.every((screen) => !screen || launch.loaded.has(screen))) return;
    clearTimeout(launch.timer);
    this.begin(room, launch.def);
  }

  /**
   * Who plays: everyone holding a seat, also a phone that is offline inside its seat grace, which catches up
   * when it is back. Null when too few are present to play or too many are seated.
   */
  private dealtIn(room: Room, def: GameDef): Player[] | null {
    const { players } = this.store.snapshot(room);
    const present = players.filter((p) => p.connected).length;
    return present >= def.minPlayers && players.length <= def.maxPlayers ? players : null;
  }

  private begin(room: Room, def: GameDef): void {
    const code = room.code;
    this.launches.delete(code);
    const players = this.dealtIn(room, def);
    // Someone left or joined while the game was being named.
    if (!players) return this.toLobby(room);
    this.run(room, def, players);
    this.log(`${def.id} started in room ${code} with ${players.length} players`);
    this.began();
  }

  private run(room: Room, def: GameDef, from: Player[] | SavedGame): GameRuntime {
    const code = room.code;
    const game = new GameRuntime(def, from, {
        now: Date.now,
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
        sendTv: (v, rev) => this.links.get(code)?.tv?.send({ t: 'view', d: { v, rev, s: Date.now() } }),
        sendPad: (id, v, rev) => this.links.get(code)?.pads.get(id)?.send({ t: 'view', d: { v, rev, s: Date.now() } }),
        fx: (to, name, fx) => {
          const links = this.links.get(code);
          if (!links) return;
          const targets = to === 'tv' ? [links.tv] : to === 'all' ? [links.tv, ...links.pads.values()] : [links.pads.get(to)];
          for (const target of targets) target?.send({ t: 'fx', d: { name, d: fx } });
        },
        ended: (scores, left, teams) => {
          this.games.delete(code);
          room.phase = 'results';
          room.results = { ...left, ...scores };
          room.quit = def.outlast ? Object.keys(left) : [];
          room.teams = teams ?? null;
          this.log(`${def.id} ended in room ${code}`);
          this.broadcast(room);
        },
        log: this.log,
    }, undefined, room.levels[def.id]);
    this.games.set(code, game);
    return game;
  }

  private stopGame(code: string): void {
    clearTimeout(this.launches.get(code)?.timer);
    this.launches.delete(code);
    this.games.get(code)?.stop();
    this.games.delete(code);
  }

  private toLobby(room: Room): void {
    this.stopGame(room.code);
    room.phase = 'lobby';
    room.gameId = null;
    room.results = null;
    room.leavers = [];
    room.quit = [];
    room.teams = null;
    this.broadcast(room);
  }

  /** A seat is gone: its player stays in the results of the game they were in, and the running game goes on without them. */
  private seatLost(room: Room, seat: Seat): void {
    const game = this.games.get(room.code);
    if (game?.has(seat.id) || (room.results && seat.id in room.results)) room.leavers.push({ ...seat, connected: false });
    if (room.seats.length) game?.leave(seat.id);
  }

  private linksFor(code: string): Links {
    let links = this.links.get(code);
    if (!links) this.links.set(code, (links = { tv: null, pads: new Map() }));
    return links;
  }

  /** Fixes the connection's role on its first hello; false when it later asks for the other one. */
  private claimRole(conn: Conn, role: Binding['role']): boolean {
    const held = this.roles.get(conn) ?? role;
    this.roles.set(conn, held);
    if (held !== role) conn.send({ t: 'error', d: { code: 'bad_message' } });
    return held === role;
  }

  private tvHello(conn: Conn, { tvToken, levels }: Extract<ClientMsg, { t: 'tv.hello' }>['d']): void {
    if (!this.claimRole(conn, 'tv')) return;
    const bound = this.bindings.get(conn);
    const current = bound?.role === 'tv' ? this.store.get(bound.code) : undefined;
    if (current) {
      conn.send({ t: 'welcome', d: { role: 'tv', code: current.code, token: current.tvToken } });
      return;
    }
    const room = this.store.openForTv(tvToken);
    if (!room) {
      conn.send({ t: 'error', d: { code: 'server_busy' } });
      return;
    }
    this.tvKnowsLevels(room, levels === true);
    const links = this.linksFor(room.code);
    if (links.tv && links.tv !== conn) this.drop(links.tv);
    links.tv = conn;
    this.bindings.set(conn, { role: 'tv', code: room.code });
    conn.send({ t: 'welcome', d: { role: 'tv', code: room.code, token: room.tvToken } });
    this.log(`tv attached to room ${room.code} over ${conn.transport}`);
    this.broadcast(room);
    this.games.get(room.code)?.resendTv();
  }

  private padHello(conn: Conn, d: { code: string; name?: string; avatar?: Avatar; playerToken?: string }): void {
    const fail = (code: ErrorCode) => conn.send({ t: 'error', d: { code } });
    const code = RoomCode.safeParse(d.code);
    if (!code.success) return fail('room_not_found');
    if (!this.claimRole(conn, 'pad')) return;
    const bound = this.bindings.get(conn);
    const seated =
      bound?.role === 'pad' && bound.code === code.data
        ? this.store.get(bound.code)?.seats.find((s) => s.id === bound.seatId)
        : undefined;
    if (seated) {
      conn.send({ t: 'welcome', d: { role: 'pad', code: code.data, playerId: seated.id, token: seated.token } });
      return;
    }
    this.leaveRoom(conn);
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
    const game = this.games.get(room.code);
    game?.connection(result.seat.id, true);
    game?.resendPad(result.seat.id);
  }

  private padLook(conn: Conn, avatar: Avatar): void {
    const binding = this.bindings.get(conn);
    const room = binding && this.store.get(binding.code);
    if (!room || binding.role !== 'pad' || room.phase === 'playing') return;
    this.store.restyle(room, binding.seatId, avatar);
    this.broadcast(room);
  }

  /** Call when a transport loses its connection. */
  disconnected(conn: Conn): void {
    const binding = this.bindings.get(conn);
    const room = this.unbind(conn);
    if (!room) return;
    const wait = this.store.hostGraceLeft(room);
    if (wait > 0) this.passHostLater(room.code, wait);
    else this.store.settleHost(room);
    this.broadcast(room);
    if (binding?.role === 'pad') this.games.get(room.code)?.connection(binding.seatId, false);
    this.beginIfLoaded(room.code);
  }

  /** A host who stays away past the host grace hands the room to a player who is connected. */
  private passHostLater(code: string, delayMs: number): void {
    setTimeout(() => {
      const room = this.store.get(code);
      if (!room) return;
      const wait = this.store.hostGraceLeft(room);
      if (wait > 0) this.passHostLater(code, wait);
      else if (this.store.settleHost(room)) this.broadcast(room);
    }, delayMs).unref();
  }

  /** A connection that says hello again gives up what it held: a phone frees its seat at once. */
  private leaveRoom(conn: Conn): void {
    const binding = this.bindings.get(conn);
    const room = this.unbind(conn);
    if (!room) return;
    if (binding?.role === 'pad') {
      const seat = this.store.leave(room, binding.seatId);
      if (seat) this.seatLost(room, seat);
    }
    this.seatsChanged(room);
    this.beginIfLoaded(room.code);
  }

  /** Tells a room its seats changed. With nobody seated there is no one to play or to pick what is next, so it waits in the lobby. */
  private seatsChanged(room: Room): void {
    if (!room.seats.length && room.phase !== 'lobby') this.toLobby(room);
    else this.broadcast(room);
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

  /** Closes a connection that a newer one replaced, without marking its seat as gone, and tells it why so it stays away. */
  private drop(conn: Conn): void {
    this.bindings.delete(conn);
    conn.send({ t: 'error', d: { code: 'replaced' } });
    conn.close();
  }

  private broadcast(room: Room): void {
    const links = this.links.get(room.code);
    if (!links) return;
    const game = this.games.get(room.code);
    const starting = this.starting.get(room.code) ?? null;
    const msg: ServerMsg = { t: 'room', d: { ...this.store.snapshot(room, game && ((id) => game.has(id))), starting } };
    links.tv?.send(msg);
    for (const pad of links.pads.values()) pad.send(msg);
  }

  sweep(): void {
    const { changed, closed, left } = this.store.sweep();
    for (const { room, seat } of left) this.seatLost(room, seat);
    for (const room of changed) this.seatsChanged(room);
    for (const room of closed) {
      this.stopGame(room.code);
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
