import { createCipheriv, randomBytes } from 'node:crypto';
import type { Ctx, GameDef, Player } from './game-sdk';

/** What a running game needs from its host. Tests swap in a fake clock and collectors. */
export interface RuntimeHost {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  sendTv(view: unknown, rev: number): void;
  sendPad(playerId: string, view: unknown, rev: number): void;
  fx(to: 'tv' | 'all' | string, name: string, d: unknown): void;
  /** `left` is the score each player who left during the game had when they did; `teams` the team of every player, for a game played in teams. */
  ended(scores: Record<string, number>, left: Record<string, number>, teams?: Record<string, number>): void;
  log?(msg: string): void;
}

/** A fresh 128-bit seed: too many to try them all against the numbers a game has shown. */
export const randomSeed = (): bigint => BigInt(`0x${randomBytes(16).toString('hex')}`);

const hex128 = (n: bigint) => BigInt.asUintN(128, n).toString(16).padStart(32, '0');

/**
 * AES-CTR keystream: reproducible from one 128-bit seed, and seeing numbers does not give away the next ones.
 * `drawn` skips the numbers a game already took, for one that goes on where it was saved.
 */
export function seededRng(seed: bigint, drawn = 0): () => number {
  // Four bytes a number, sixteen a block: the counter starts at the block the next number is in.
  const stream = createCipheriv('aes-128-ctr', Buffer.from(hex128(seed), 'hex'), Buffer.from(hex128(BigInt(drawn >> 2)), 'hex'));
  stream.update(Buffer.alloc((drawn & 3) * 4));
  const zeros = Buffer.alloc(4);
  return () => stream.update(zeros).readUInt32BE() / 4294967296;
}

/**
 * A running game as it can be stored and run again by a server that lost its memory. `state` is the game's own and
 * is stored as a structured clone, so it may hold a Set or a Map but nothing that runs.
 */
export interface SavedGame<S = unknown> {
  gameId: string;
  state: S;
  /** The seed in hex, and how many numbers the game has drawn from it. */
  seed: string;
  drawn: number;
  /** When each running timer is due, in server epoch ms. */
  timers: Record<string, number>;
  players: string[];
  away: string[];
  taken: string[];
  left: Record<string, number>;
  /** The team each player who left was on. A game saved before teams were kept has none. */
  leftTeams?: Record<string, number>;
  rev: number;
}

/** How many numbered inputs a game remembers, to keep a player from growing it without end. */
const TAKEN_MAX = 10_000;

/** Runs one game: owns its state and timers, and sends each recipient its own view when it changes. */
export class GameRuntime<S = unknown, In = unknown> {
  private readonly state: S;
  private readonly ctx: Ctx;
  private readonly seed: bigint;
  private drawn: number;
  private readonly timers = new Map<string, { handle: unknown; at: number }>();
  private readonly sent = new Map<string, string>();
  private readonly players = new Set<string>();
  /** Players whose phone is away; they are still in the game. */
  private readonly away = new Set<string>();
  /** The numbered inputs already taken, as `player:n`. */
  private readonly taken = new Set<string>();
  /** The score each player who left had when they did. */
  private readonly left: Record<string, number> = {};
  /** The team each player who left was on, in a game played in teams. */
  private readonly leftTeams: Record<string, number> = {};
  private rev = 0;
  private over = false;
  /** Counts what the game has been through, so a server that stores it can tell when there is something new to store. */
  steps = 0;

  /** Starts a game for `from`, or goes on with a saved one: its timers run from where they were, and one that came due meanwhile fires at once. */
  constructor(
    readonly def: GameDef<S, In>,
    from: Player[] | SavedGame<S>,
    private readonly host: RuntimeHost,
    /** Unpredictable by default; tests pass a fixed seed. */
    seed: bigint = randomSeed(),
    /** The level the host picked, for a game that has them. */
    level?: string,
  ) {
    const saved = Array.isArray(from) ? undefined : from;
    this.seed = saved ? BigInt(`0x${saved.seed}`) : seed;
    this.drawn = saved?.drawn ?? 0;
    const rng = seededRng(this.seed, this.drawn);
    const setTimer = (name: string, at: number) => {
      const handle = host.setTimeout(() => {
        this.timers.delete(name);
        this.step(() => def.onTimer?.(this.state, this.ctx, name));
      }, Math.max(0, at - host.now()));
      this.timers.set(name, { handle, at });
    };
    this.ctx = {
      now: () => host.now(),
      rng: () => {
        this.drawn++;
        return rng();
      },
      setTimer: (name, ms) => {
        this.clearTimer(name);
        setTimer(name, host.now() + ms);
        return host.now() + ms;
      },
      clearTimer: (name) => this.clearTimer(name),
      connected: (playerId) => this.players.has(playerId) && !this.away.has(playerId),
      fx: (to, name, d) => {
        if (!this.over) host.fx(to, name, d);
      },
      end: (scores) => this.finish(scores),
    };
    if (!saved) {
      for (const p of from as Player[]) {
        this.players.add(p.id);
        // Dealt in while offline inside its seat grace: the game hears of it only when it is back.
        if (!p.connected) this.away.add(p.id);
      }
      this.state = def.init(this.ctx, from as Player[], level);
      this.flush();
      return;
    }
    this.state = saved.state;
    for (const id of saved.players) this.players.add(id);
    for (const id of saved.away) this.away.add(id);
    for (const key of saved.taken) this.taken.add(key);
    Object.assign(this.left, saved.left);
    Object.assign(this.leftTeams, saved.leftTeams);
    this.rev = saved.rev;
    // In the order they are due, so those that are late fire in that order.
    for (const [name, at] of Object.entries(saved.timers).sort((a, b) => a[1] - b[1])) setTimer(name, at);
  }

  /** The game as it stands, or null once it is over. `state` is the game's own, not a copy: store it before the game moves on. */
  save(): SavedGame<S> | null {
    if (this.over) return null;
    return {
      gameId: this.def.id,
      state: this.state,
      seed: hex128(this.seed),
      drawn: this.drawn,
      timers: Object.fromEntries([...this.timers].map(([name, { at }]) => [name, at])),
      players: [...this.players],
      away: [...this.away],
      taken: [...this.taken],
      left: { ...this.left },
      leftTeams: { ...this.leftTeams },
      rev: this.rev,
    };
  }

  has(playerId: string): boolean {
    return this.players.has(playerId);
  }

  /** Drops input from non-players, input that fails the game's schema and a numbered input it already took. */
  input(playerId: string, raw: unknown, n?: number): void {
    if (this.over || !this.players.has(playerId)) return;
    const parsed = this.def.input.safeParse(raw);
    if (!parsed.success) {
      this.host.log?.(`${this.def.id}: dropped invalid input`);
      return;
    }
    if (n !== undefined) {
      const key = `${playerId}:${n}`;
      if (this.taken.has(key)) return;
      this.taken.add(key);
      // A phone sends again only what it sent in the last minute, so the oldest can go.
      if (this.taken.size > TAKEN_MAX) this.taken.delete(this.taken.values().next().value!);
    }
    this.step(() => this.def.onInput(this.state, this.ctx, playerId, parsed.data));
  }

  /** A player's phone dropped, came back, or another page took over from it; the seat is still theirs. */
  connection(playerId: string, connected: boolean): void {
    if (this.over || !this.players.has(playerId) || (!connected && this.away.has(playerId))) return;
    if (connected) this.away.delete(playerId);
    else this.away.add(playerId);
    this.step(() => this.def.onConnection?.(this.state, this.ctx, playerId, connected));
  }

  leave(playerId: string): void {
    if (this.over || !this.players.delete(playerId)) return;
    this.away.delete(playerId);
    this.sent.delete(playerId);
    const score = this.def.scores?.(this.state, this.ctx)[playerId];
    if (score !== undefined) this.left[playerId] = score;
    const team = this.def.teams?.(this.state)[playerId];
    if (team !== undefined) this.leftTeams[playerId] = team;
    this.step(() => this.def.onLeave?.(this.state, this.ctx, playerId));
  }

  /** Sends the current view again, for a TV or phone that just (re)connected. */
  resendTv(): void {
    if (!this.over) this.host.sendTv(this.def.tvView(this.state), this.rev);
  }

  resendPad(playerId: string): void {
    if (!this.over && this.players.has(playerId)) {
      this.host.sendPad(playerId, this.def.padView(this.state, playerId), this.rev);
    }
  }

  /** Stops the game without results. */
  stop(): void {
    this.over = true;
    for (const name of [...this.timers.keys()]) this.clearTimer(name);
  }

  private clearTimer(name: string): void {
    const timer = this.timers.get(name);
    if (timer === undefined) return;
    this.host.clearTimeout(timer.handle);
    this.timers.delete(name);
  }

  private step(fn: () => void): void {
    if (this.over) return;
    this.steps++;
    fn();
    this.flush();
  }

  private finish(scores: Record<string, number>): void {
    if (this.over) return;
    this.stop();
    this.host.ended(scores, this.left, this.def.teams && { ...this.leftTeams, ...this.def.teams(this.state) });
  }

  private flush(): void {
    if (this.over) return;
    const views: Array<[string, unknown]> = [['tv', this.def.tvView(this.state)]];
    for (const id of this.players) views.push([id, this.def.padView(this.state, id)]);
    const changed = views.filter(([to, view]) => {
      const json = JSON.stringify(view);
      if (this.sent.get(to) === json) return false;
      this.sent.set(to, json);
      return true;
    });
    if (!changed.length) return;
    this.rev++;
    for (const [to, view] of changed) {
      if (to === 'tv') this.host.sendTv(view, this.rev);
      else this.host.sendPad(to, view, this.rev);
    }
  }
}
