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
  /** `left` is the score each player who left during the game had when they did. */
  ended(scores: Record<string, number>, left: Record<string, number>): void;
  log?(msg: string): void;
}

/** A fresh 128-bit seed: too many to try them all against the numbers a game has shown. */
export const randomSeed = (): bigint => BigInt(`0x${randomBytes(16).toString('hex')}`);

/** AES-CTR keystream: reproducible from one 128-bit seed, and seeing numbers does not give away the next ones. */
export function seededRng(seed: bigint): () => number {
  const key = Buffer.from(BigInt.asUintN(128, seed).toString(16).padStart(32, '0'), 'hex');
  const stream = createCipheriv('aes-128-ctr', key, Buffer.alloc(16));
  const zeros = Buffer.alloc(4);
  return () => stream.update(zeros).readUInt32BE() / 4294967296;
}

/** How many numbered inputs a game remembers, to keep a player from growing it without end. */
const TAKEN_MAX = 10_000;

/** Runs one game: owns its state and timers, and sends each recipient its own view when it changes. */
export class GameRuntime<S = unknown, In = unknown> {
  private readonly state: S;
  private readonly ctx: Ctx;
  private readonly timers = new Map<string, unknown>();
  private readonly sent = new Map<string, string>();
  private readonly players = new Set<string>();
  /** Players whose phone is away; they are still in the game. */
  private readonly away = new Set<string>();
  /** The numbered inputs already taken, as `player:n`. */
  private readonly taken = new Set<string>();
  /** The score each player who left had when they did. */
  private readonly left: Record<string, number> = {};
  private rev = 0;
  private over = false;

  constructor(
    readonly def: GameDef<S, In>,
    players: Player[],
    private readonly host: RuntimeHost,
    /** Unpredictable by default; tests pass a fixed seed. */
    seed: bigint = randomSeed(),
    /** The level the host picked, for a game that has them. */
    level?: string,
  ) {
    const rng = seededRng(seed);
    this.ctx = {
      now: () => host.now(),
      rng,
      setTimer: (name, ms) => {
        this.clearTimer(name);
        this.timers.set(
          name,
          host.setTimeout(() => {
            this.timers.delete(name);
            this.step(() => def.onTimer?.(this.state, this.ctx, name));
          }, ms),
        );
        return host.now() + ms;
      },
      clearTimer: (name) => this.clearTimer(name),
      connected: (playerId) => this.players.has(playerId) && !this.away.has(playerId),
      fx: (to, name, d) => {
        if (!this.over) host.fx(to, name, d);
      },
      end: (scores) => this.finish(scores),
    };
    for (const p of players) this.players.add(p.id);
    this.state = def.init(this.ctx, players, level);
    this.flush();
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
    const handle = this.timers.get(name);
    if (handle === undefined) return;
    this.host.clearTimeout(handle);
    this.timers.delete(name);
  }

  private step(fn: () => void): void {
    if (this.over) return;
    fn();
    this.flush();
  }

  private finish(scores: Record<string, number>): void {
    if (this.over) return;
    this.stop();
    this.host.ended(scores, this.left);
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
