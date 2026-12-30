import { GameRuntime } from './runtime';
import { avatarColor, avatarFor } from './avatar';
import type { GameDef, Player } from './game-sdk';

/** A game under test: a fake clock, and the latest view each screen received. */
export interface Played<In, TvV, PadV> {
  players: Player[];
  /** Sends input as the player at this index. */
  input(player: number, input: In): void;
  /** Sends something that may not match the input schema. */
  rawInput(player: number, input: unknown): void;
  /** Moves the clock forward, firing timers in order. */
  advance(ms: number): void;
  /** The player's phone drops (`false`) or comes back; they keep their seat. */
  connection(player: number, connected: boolean): void;
  leave(player: number): void;
  tv(): TvV;
  pad(player: number): PadV;
  now(): number;
  fx: Array<{ to: string; name: string; d: unknown }>;
  /** Scores by player id once the game called `ctx.end`, else null. */
  scores: Record<string, number> | null;
  /** Once the game has ended: the score each player who left had when they did. */
  left: Record<string, number> | null;
}

/**
 * Runs a game headlessly: no server, no browser, deterministic time and randomness.
 * `players` is a count or a list of names; `script` drives the game.
 */
export function playGame<S, In, TvV, PadV>(
  def: GameDef<S, In, TvV, PadV>,
  players: number | string[],
  script: (game: Played<In, TvV, PadV>) => void,
  opts: { seed?: number; startAt?: number; level?: string } = {},
): Played<In, TvV, PadV> {
  const names = typeof players === 'number' ? Array.from({ length: players }, (_, i) => `P${i + 1}`) : players;
  const roster: Player[] = names.map((name, i) => ({
    id: `p${i + 1}`,
    name,
    avatar: avatarFor(i),
    color: avatarColor(avatarFor(i)),
    glyph: '●',
    connected: true,
  }));

  let now = opts.startAt ?? 1_000_000;
  let nextId = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const views = new Map<string, unknown>();

  const game: Played<In, TvV, PadV> = {
    players: roster,
    input: (i, input) => runtime.input(roster[i]!.id, input),
    rawInput: (i, input) => runtime.input(roster[i]!.id, input),
    advance(ms) {
      const until = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = until;
    },
    connection: (i, connected) => runtime.connection(roster[i]!.id, connected),
    leave: (i) => runtime.leave(roster[i]!.id),
    tv: () => views.get('tv') as TvV,
    pad: (i) => views.get(roster[i]!.id) as PadV,
    now: () => now,
    fx: [],
    scores: null,
    left: null,
  };

  const runtime = new GameRuntime<S, In>(
    def as unknown as GameDef<S, In>,
    roster,
    {
      now: () => now,
      setTimeout: (fn, ms) => {
        timers.set(++nextId, { at: now + ms, fn });
        return nextId;
      },
      clearTimeout: (handle) => void timers.delete(handle as number),
      sendTv: (view) => void views.set('tv', view),
      sendPad: (id, view) => void views.set(id, view),
      fx: (to, name, d) => void game.fx.push({ to, name, d }),
      ended: (scores, left) => void Object.assign(game, { scores, left }),
    },
    BigInt(opts.seed ?? 1),
    opts.level,
  );

  script(game);
  return game;
}
