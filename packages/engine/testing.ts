import { GameRuntime, type SavedGame } from './runtime';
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
  /** The game as a server stores it, to pass to `playGame` in place of the players. */
  save(): SavedGame | null;
  tv(): TvV;
  pad(player: number): PadV;
  now(): number;
  fx: Array<{ to: string; name: string; d: unknown }>;
  /** Scores by player id once the game called `ctx.end`, else null. */
  scores: Record<string, number> | null;
  /** Once the game has ended: the score each player who left had when they did. */
  left: Record<string, number> | null;
  /** Once a game played in teams has ended: the team of every player, those who left included. */
  teams?: Record<string, number>;
}

/**
 * Runs a game headlessly: no server, no browser, deterministic time and randomness.
 * `players` is a count, a list of names, or a saved game to go on with (its players are p1, p2, … again);
 * `script` drives the game.
 */
export function playGame<S, In, TvV, PadV>(
  def: GameDef<S, In, TvV, PadV>,
  players: number | string[] | SavedGame,
  script: (game: Played<In, TvV, PadV>) => void,
  opts: { seed?: number; startAt?: number; level?: string; offline?: number[] } = {},
): Played<In, TvV, PadV> {
  const saved = typeof players === 'object' && !Array.isArray(players) ? players : undefined;
  const count = saved ? saved.players.length + Object.keys(saved.left).length : players;
  const names = typeof count === 'number' ? Array.from({ length: count }, (_, i) => `P${i + 1}`) : (count as string[]);
  const roster: Player[] = names.map((name, i) => ({
    id: `p${i + 1}`,
    name,
    avatar: avatarFor(i),
    color: avatarColor(avatarFor(i)),
    glyph: '●',
    connected: !opts.offline?.includes(i),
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
    save: () => runtime.save(),
    tv: () => views.get('tv') as TvV,
    pad: (i) => views.get(roster[i]!.id) as PadV,
    now: () => now,
    fx: [],
    scores: null,
    left: null,
  };

  const runtime = new GameRuntime<S, In>(
    def as unknown as GameDef<S, In>,
    (saved as SavedGame<S> | undefined) ?? roster,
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
      ended: (scores, left, teams) => void Object.assign(game, { scores, left, teams }),
    },
    BigInt(opts.seed ?? 1),
    opts.level,
  );

  script(game);
  return game;
}
