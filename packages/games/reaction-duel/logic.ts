import { game, tap } from '@tapup/engine';

export const ROUNDS = 5;
/** The light turns green a random time after the round starts, so nobody can count it in. */
const MIN_WAIT_MS = 2_500;
const MAX_WAIT_MS = 6_000;
/** A phone stops taking taps this long after green. */
export const WINDOW_MS = 2_000;
/** Extra time for a tap made in the window to arrive over a slow link. */
const GRACE_MS = 2_500;
export const REVEAL_MS = 4_500;
/** Nobody reacts faster than this: it was a guess. */
const MIN_REACTION_MS = 80;
/** How far a phone's idea of the server clock may be off. */
const CLOCK_SLACK_MS = 400;

/** A tap is timed by the phone, from the moment its own screen turned green. */
export type Result = { ms: number } | { early: true };

interface Table {
  round: number;
  goAt: number;
  players: string[];
  results: Record<string, Result>;
  /** Points won in the round being revealed. */
  points: Record<string, number>;
  totals: Record<string, number>;
}

const time = (r: Result | undefined): number | null => (r && 'ms' in r ? r.ms : null);

/** One point for every other player you beat. A false start or no tap beats nobody. */
export function roundPoints(players: string[], results: Record<string, Result>): Record<string, number> {
  return Object.fromEntries(
    players.map((id) => {
      const mine = time(results[id]);
      const beaten = mine === null ? 0 : players.filter((o) => o !== id && (time(results[o]) ?? Infinity) > mine).length;
      return [id, beaten];
    }),
  );
}

export const reactionDuel = game({
  id: 'reaction-duel',
  name: 'Reaction Duel',
  blurb: 'Tap the moment it turns green. Fastest thumb wins.',
  players: [2, 8],
})
  .table({
    deal: (players): Table => ({
      round: 0,
      goAt: 0,
      players: players.map((p) => p.id),
      results: {},
      points: {},
      totals: Object.fromEntries(players.map((p) => [p.id, 0])),
    }),
    score: ({ totals }, playerId) => totals[playerId] ?? 0,
    leave(table, playerId) {
      table.players = table.players.filter((id) => id !== playerId);
      delete table.results[playerId];
      delete table.points[playerId];
      delete table.totals[playerId];
    },
  })
  .phases({
    wait: {
      ms: ({ goAt }, now) => goAt - now + WINDOW_MS + GRACE_MS,
      lateMs: WINDOW_MS + GRACE_MS,
      controls: ['tap'],
      acts: ({ results }, players) => players.filter((id) => !(id in results)),
      start(table, { now, rng }) {
        table.round += 1;
        table.results = {};
        table.points = {};
        table.goAt = now() + MIN_WAIT_MS + Math.floor(rng() * (MAX_WAIT_MS - MIN_WAIT_MS));
      },
      next: () => 'reveal',
    },
    reveal: {
      ms: REVEAL_MS,
      start(table) {
        table.points = roundPoints(table.players, table.results);
        for (const id of table.players) table.totals[id]! += table.points[id]!;
      },
      next: ({ round }) => (round < ROUNDS ? 'wait' : 'results'),
    },
  })
  .control('tap', tap('Tap on green'), ({ goAt, results }, playerId, _, { madeAt, now }) => {
    const ms = Math.round(madeAt - goAt);
    if (ms > WINDOW_MS) return;
    results[playerId] = ms < MIN_REACTION_MS || now() < goAt - CLOCK_SLACK_MS ? { early: true } : { ms };
  })
  .build({
    tv: ({ round, goAt, results, points, totals }, { phase, deadline }) => ({
      round,
      rounds: ROUNDS,
      phase,
      goAt,
      nextAt: deadline,
      results,
      points,
      totals,
    }),
    phone({ goAt, players, results, points }, playerId, { phase }) {
      const mine = results[playerId];
      const ms = time(mine);
      if (phase === 'wait' && !mine) {
        return { note: 'Wait for green…', signal: { at: goAt, until: goAt + WINDOW_MS, note: 'Tap!', missed: 'Too slow' } };
      }
      if (ms === null) return { note: mine ? 'Too soon!' : 'Too slow' };
      if (phase === 'wait') return { big: `${ms} ms`, note: 'Locked in' };
      const place = 1 + players.filter((id) => (time(results[id]) ?? Infinity) < ms).length;
      const gain = points[playerId] ?? 0;
      // A tie between everyone who ran beats nobody: it is not a win.
      return { big: `${ms} ms`, note: `${place > 1 ? '' : gain ? 'Fastest! ' : 'Tie! '}+${gain}` };
    },
  });
