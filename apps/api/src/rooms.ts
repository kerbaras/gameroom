import { randomBytes, randomInt } from 'node:crypto';
import { avatarColor, avatarFor, colors } from '@tapup/engine/avatar';
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  MAX_PLAYERS,
  cleanName,
  nameKey,
  numberedName,
  type Avatar,
  type ErrorCode,
  type RoomPhase,
  type RoomState,
} from '@tapup/shared/protocol';

export const PLAYER_GLYPHS = ['★', '♥', '♦', '♣', '♠', '▲', '●', '■'];

/** How long a disconnected phone keeps its seat. */
export const SEAT_GRACE_MS = 60_000;
/** How long a disconnected host keeps the room before the next player who is here runs it. */
export const HOST_GRACE_MS = 5_000;
/** How long a room outlives its TV. */
export const TV_GONE_MS = 10 * 60_000;
/** How long a room nobody joined outlives its TV. */
export const EMPTY_ROOM_GONE_MS = 30_000;
/** Rooms one server holds; far below the number of codes, so a free code is always found fast. */
export const MAX_ROOMS = 2_000;

const BLOCKED_CODES = new Set([
  'ARSE', 'CRAP', 'CUNT', 'DAMN', 'DYKE', 'FAGS', 'FUCK', 'HELL', 'JERK',
  'KKKK', 'NAZY', 'PEDY', 'PUSS', 'RAPE', 'SHAT', 'SLUT', 'TWAT', 'WANK',
]);

export interface Seat {
  id: string;
  token: string;
  name: string;
  avatar: Avatar;
  color: string;
  glyph: string;
  connected: boolean;
  joinedAt: number;
  disconnectedAt: number | null;
}

export interface Room {
  code: string;
  tvToken: string;
  phase: RoomPhase;
  seats: Seat[];
  hostId: string | null;
  /** True once any player has joined, even if every seat has expired since. */
  everJoined: boolean;
  gameId: string | null;
  focus: string | null;
  /** By game id: the level the host last picked for it. */
  levels: Record<string, string>;
  /** False while the TV is a page loaded before games had levels: it takes no level pick. */
  tvLevels?: boolean;
  results: Record<string, number> | null;
  /** The seats lost by players of the running game or of the one in `results`. */
  leavers: Seat[];
  /** Ids of the players in `results` who left a game won by staying to the end. */
  quit: string[];
  /** The team of each player in `results`, for a game played in teams. */
  teams: Record<string, number> | null;
  tvConnected: boolean;
  tvDisconnectedAt: number | null;
  lastActiveAt: number;
}

export type JoinResult = { ok: true; seat: Seat } | { ok: false; error: ErrorCode };

export interface StoreOptions {
  now?: () => number;
  roomTtlMs?: number;
  seatGraceMs?: number;
  hostGraceMs?: number;
  randomCode?: () => string;
  maxRooms?: number;
}

export function randomCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

/** False for the few codes no room is ever given. */
export const codeAllowed = (code: string): boolean => !BLOCKED_CODES.has(code);

/** `name`, or `name` with the first free number when someone in the room already reads the same. */
function distinctName(name: string, seats: Seat[]): string {
  const taken = new Set(seats.map((s) => nameKey(s.name)));
  let distinct = name;
  for (let n = 2; taken.has(nameKey(distinct)); n++) distinct = numberedName(name, n);
  return distinct;
}

/** `avatar` in its own colour when no other seat has it, otherwise in the first colour that is free. */
function distinctLook(avatar: Avatar, others: Seat[]): Avatar {
  const taken = new Set(others.map((s) => s.avatar.color));
  if (!taken.has(avatar.color)) return avatar;
  const free = colors.findIndex((_, i) => !taken.has(i));
  return { ...avatar, color: free === -1 ? avatar.color : free };
}

const newToken = () => randomBytes(18).toString('base64url');

export class RoomStore {
  private readonly rooms = new Map<string, Room>();
  private readonly byTvToken = new Map<string, string>();
  private readonly now: () => number;
  private readonly roomTtlMs: number;
  private readonly seatGraceMs: number;
  readonly hostGraceMs: number;
  private readonly randomCode: () => string;
  private readonly maxRooms: number;

  constructor(opts: StoreOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.roomTtlMs = opts.roomTtlMs ?? 180 * 60_000;
    this.seatGraceMs = opts.seatGraceMs ?? SEAT_GRACE_MS;
    this.hostGraceMs = opts.hostGraceMs ?? HOST_GRACE_MS;
    this.randomCode = opts.randomCode ?? randomCode;
    this.maxRooms = opts.maxRooms ?? MAX_ROOMS;
  }

  get size(): number {
    return this.rooms.size;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  /** Reattaches a TV that still holds its token, otherwise opens a new room; null when the server is full. */
  openForTv(tvToken?: string): Room | null {
    const existing = tvToken ? this.rooms.get(this.byTvToken.get(tvToken) ?? '') : undefined;
    if (!existing && this.rooms.size >= this.maxRooms) return null;
    const room = existing ?? this.create();
    room.tvConnected = true;
    room.tvDisconnectedAt = null;
    room.lastActiveAt = this.now();
    return room;
  }

  private create(): Room {
    let code = this.randomCode();
    while (this.rooms.has(code) || !codeAllowed(code)) code = this.randomCode();
    const room: Room = {
      code,
      tvToken: newToken(),
      phase: 'lobby',
      seats: [],
      hostId: null,
      everJoined: false,
      gameId: null,
      focus: null,
      levels: {},
      results: null,
      leavers: [],
      quit: [],
      teams: null,
      tvConnected: false,
      tvDisconnectedAt: null,
      lastActiveAt: this.now(),
    };
    this.rooms.set(code, room);
    this.byTvToken.set(room.tvToken, code);
    return room;
  }

  /** Puts back a room that was saved outside this store, for a server that does not keep its memory. */
  adopt(room: Room): void {
    // A room saved before leavers were kept has none.
    room.leavers ??= [];
    room.quit ??= [];
    room.teams ??= null;
    this.rooms.set(room.code, room);
    this.byTvToken.set(room.tvToken, room.code);
  }

  tvLeft(room: Room): void {
    room.tvConnected = false;
    room.tvDisconnectedAt = this.now();
  }

  /** Restores a seat by token, or seats a new named player. */
  join(code: string, opts: { name?: string; avatar?: Avatar; playerToken?: string }): JoinResult {
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'room_not_found' };

    const seat = opts.playerToken ? room.seats.find((s) => s.token === opts.playerToken) : undefined;
    if (seat) {
      seat.connected = true;
      seat.disconnectedAt = null;
      this.settleHost(room);
      room.lastActiveAt = this.now();
      return { ok: true, seat };
    }

    if (opts.name === undefined) return { ok: false, error: 'need_name' };
    const name = cleanName(opts.name);
    if (!name) return { ok: false, error: 'bad_name' };
    if (room.seats.length >= MAX_PLAYERS) return { ok: false, error: 'room_full' };

    const glyphs = new Set(room.seats.map((s) => s.glyph));
    const avatar = distinctLook(opts.avatar ?? avatarFor(room.seats.length), room.seats);
    const created: Seat = {
      id: randomBytes(6).toString('base64url'),
      token: newToken(),
      name: distinctName(name, room.seats),
      avatar,
      color: avatarColor(avatar),
      glyph: PLAYER_GLYPHS.find((g) => !glyphs.has(g)) ?? PLAYER_GLYPHS[0]!,
      connected: true,
      joinedAt: this.now(),
      disconnectedAt: null,
    };
    room.seats.push(created);
    room.everJoined = true;
    this.settleHost(room);
    room.lastActiveAt = this.now();
    return { ok: true, seat: created };
  }

  /** Gives a seat a new look; its colour stays as it was when another player already has the new one. */
  restyle(room: Room, seatId: string, avatar: Avatar): void {
    const seat = room.seats.find((s) => s.id === seatId);
    if (!seat) return;
    const others = room.seats.filter((s) => s !== seat);
    const free = others.every((s) => s.avatar.color !== avatar.color);
    seat.avatar = free ? avatar : { ...avatar, color: seat.avatar.color };
    seat.color = avatarColor(seat.avatar);
    room.lastActiveAt = this.now();
  }

  padLeft(room: Room, seatId: string): void {
    const seat = room.seats.find((s) => s.id === seatId);
    if (!seat) return;
    seat.connected = false;
    seat.disconnectedAt = this.now();
  }

  /** Frees a seat at once, for a phone that moved to another room. */
  leave(room: Room, seatId: string): Seat | undefined {
    const seat = room.seats.find((s) => s.id === seatId);
    this.removeSeat(room, seatId);
    return seat;
  }

  private removeSeat(room: Room, seatId: string): void {
    room.seats = room.seats.filter((s) => s.id !== seatId);
    this.settleHost(room);
  }

  /** How much of the host grace a disconnected host has left; 0 for a host who is connected or past it. */
  hostGraceLeft(room: Room): number {
    const host = room.seats.find((s) => s.id === room.hostId);
    if (!host || host.disconnectedAt === null) return 0;
    return Math.max(0, host.disconnectedAt + this.hostGraceMs - this.now());
  }

  /**
   * Makes the longest-seated connected player the host, unless a host who dropped is seated before them and still
   * within the host grace. With nobody connected the host stays. Returns whether the host changed.
   */
  settleHost(room: Room): boolean {
    const keepHost = this.hostGraceLeft(room) > 0;
    const here = room.seats.find((s) => s.connected || (keepHost && s.id === room.hostId));
    const current = room.seats.find((s) => s.id === room.hostId);
    const hostId = (here ?? current ?? room.seats[0])?.id ?? null;
    if (hostId === room.hostId) return false;
    room.hostId = hostId;
    return true;
  }

  /** The earliest time `sweep` will have something to do; null when there are no rooms. */
  nextSweepAt(): number | null {
    let at = Infinity;
    for (const room of this.rooms.values()) {
      at = Math.min(at, room.lastActiveAt + this.roomTtlMs);
      if (room.tvDisconnectedAt !== null) {
        at = Math.min(at, room.tvDisconnectedAt + (room.everJoined ? TV_GONE_MS : EMPTY_ROOM_GONE_MS));
      }
      for (const seat of room.seats) {
        if (seat.disconnectedAt !== null) at = Math.min(at, seat.disconnectedAt + this.seatGraceMs);
      }
    }
    return at === Infinity ? null : at;
  }

  /** Frees expired seats and closes dead rooms. Returns what changed so callers can notify. */
  sweep(): { changed: Room[]; closed: Room[]; left: Array<{ room: Room; seat: Seat }> } {
    const now = this.now();
    const changed: Room[] = [];
    const left: Array<{ room: Room; seat: Seat }> = [];
    const closed: Room[] = [];
    for (const room of this.rooms.values()) {
      const tvGoneFor = room.tvDisconnectedAt === null ? 0 : now - room.tvDisconnectedAt;
      const tvGone = tvGoneFor >= (room.everJoined ? TV_GONE_MS : EMPTY_ROOM_GONE_MS);
      if (tvGone || now - room.lastActiveAt >= this.roomTtlMs) {
        this.rooms.delete(room.code);
        this.byTvToken.delete(room.tvToken);
        closed.push(room);
        continue;
      }
      const expired = room.seats.filter(
        (s) => s.disconnectedAt !== null && now - s.disconnectedAt >= this.seatGraceMs,
      );
      for (const seat of expired) {
        this.removeSeat(room, seat.id);
        left.push({ room, seat });
      }
      if (expired.length) changed.push(room);
    }
    return { changed, closed, left };
  }

  /** `inGame` tells who the running game holds; it is left out while none has begun, when every seat is dealt in. */
  snapshot(room: Room, inGame?: (seatId: string) => boolean): RoomState {
    const player = ({ id, name, avatar, color, glyph, connected }: Seat) => ({ id, name, avatar, color, glyph, connected });
    return {
      code: room.code,
      phase: room.phase,
      players: room.seats.map(player),
      hostId: room.hostId,
      tvConnected: room.tvConnected,
      gameId: room.gameId,
      sittingOut: inGame ? room.seats.filter((s) => !inGame(s.id)).map((s) => s.id) : [],
      focus: room.focus,
      levels: room.levels,
      results: room.results,
      leavers: room.leavers.filter((s) => room.results && s.id in room.results).map(player),
      quit: room.quit,
      teams: room.teams,
      maxPlayers: MAX_PLAYERS,
    };
  }
}
