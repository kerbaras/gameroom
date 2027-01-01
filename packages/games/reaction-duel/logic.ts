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

export const COLOURS = ['blue', 'purple', 'pink', 'yellow'] as const;
export type Colour = (typeof COLOURS)[number];

/** A light that is not green, for a moment. */
export interface Decoy {
  at: number;
  until: number;
  colour: Colour;
}

/** What a level changes. */
interface Rules {
  /** What comes before green: nothing, other colours that say which they are, or colours that call for a tap as green does. */
  trick: 'none' | 'colours' | 'lies';
  windowMs: number;
}

export const LEVELS: Array<{ id: string; name: string; is: Rules }> = [
  { id: 'green-light', name: 'Green Light', is: { trick: 'none', windowMs: WINDOW_MS } },
  { id: 'decoys', name: 'Decoys', is: { trick: 'colours', windowMs: WINDOW_MS } },
  { id: 'quick-draw', name: 'Quick Draw', is: { trick: 'lies', windowMs: 750 } },
];

/** Long enough that whoever falls for a decoy has tapped before anything else lights up. */
const DECOY_MS = [650, 1_000] as const;
/** A tap this soon after a decoy went out was still meant for it. */
const FOOLED_MS = 400;

/**
 * The colours before a green, the first at `from`, and when the green comes. One round in five has none, so nobody can
 * count on them; a lie is followed by the green at once every third time or so.
 */
export function trickFor(trick: 'colours' | 'lies', from: number, rng: () => number): { decoys: Decoy[]; goAt: number } {
  const between = (least: number, most: number) => Math.round(least + rng() * (most - least));
  const colours = [...COLOURS];
  const decoys: Decoy[] = [];
  let t = from + between(1_500, 2_800);
  for (let left = rng() < 0.2 ? 0 : between(1, 3); left > 0; left--) {
    const until = t + between(...DECOY_MS);
    decoys.push({ at: t, until, colour: colours.splice(Math.floor(rng() * colours.length), 1)[0]! });
    t = until + (left === 1 && trick === 'lies' && rng() < 0.35 ? 0 : between(500, 1_600));
  }
  return { decoys, goAt: decoys.length ? t : from + between(MIN_WAIT_MS, MAX_WAIT_MS) };
}

/**
 * A tap is timed by the phone, from the moment its own screen turned green, or on a level with decoys from the moment the
 * TV did. `fooled` is the decoy it fell for.
 */
export type Result = { ms: number } | { early: true; fooled?: Colour } | { late: true };

interface Table {
  round: number;
  goAt: number;
  players: string[];
  results: Record<string, Result>;
  /** Points won in the round being revealed. */
  points: Record<string, number>;
  totals: Record<string, number>;
  /** Of the level. A game saved before there were levels has neither of them, nor any decoys. */
  trick?: Rules['trick'];
  windowMs?: number;
  decoys?: Decoy[];
}

const windowOf = ({ windowMs = WINDOW_MS }: Table) => windowMs;
/** The phones know nothing of the light: red until green would tell a decoy from the real thing. */
const blind = ({ trick = 'none' }: Table) => trick !== 'none';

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
  .levels(LEVELS)
  .table((rules) => ({
    deal: (players): Table => ({
      round: 0,
      goAt: 0,
      players: players.map((p) => p.id),
      results: {},
      points: {},
      totals: Object.fromEntries(players.map((p) => [p.id, 0])),
      ...rules,
    }),
    score: ({ totals }, playerId) => totals[playerId] ?? 0,
    leave(table, playerId) {
      table.players = table.players.filter((id) => id !== playerId);
      delete table.results[playerId];
      delete table.points[playerId];
      delete table.totals[playerId];
    },
  }))
  .phases((rules) => ({
    wait: {
      ms: ({ goAt }, now) => goAt - now + rules.windowMs + GRACE_MS,
      lateMs: rules.windowMs + GRACE_MS,
      controls: ['tap'],
      acts: ({ results }, players, away) => players.filter((id) => !(id in results) && !away.includes(id)),
      start(table, { now, rng }) {
        table.round += 1;
        table.results = {};
        table.points = {};
        if (rules.trick === 'none') table.goAt = now() + MIN_WAIT_MS + Math.floor(rng() * (MAX_WAIT_MS - MIN_WAIT_MS));
        else Object.assign(table, trickFor(rules.trick, now(), rng));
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
  }))
  .control('tap', tap('Tap on green'), (table, playerId, _, { madeAt, now }) => {
    const { goAt, results, decoys = [] } = table;
    const ms = Math.round(madeAt - goAt);
    if (ms > windowOf(table)) {
      // A phone that knows when green was has said so and stopped taking taps; a blind one hears it from here.
      if (blind(table)) results[playerId] = { late: true };
      return;
    }
    if (ms >= MIN_REACTION_MS && now() >= goAt - CLOCK_SLACK_MS) results[playerId] = { ms };
    else {
      const fooled = decoys.find(({ at, until }) => madeAt >= at + MIN_REACTION_MS && madeAt <= until + FOOLED_MS)?.colour;
      results[playerId] = { early: true, ...(fooled && { fooled }) };
    }
  })
  .build({
    tv: (table, { phase, deadline }) => {
      const { round, goAt, results, points, totals, decoys = [], trick = 'none' } = table;
      return {
        round,
        rounds: ROUNDS,
        phase,
        goAt,
        nextAt: deadline,
        results,
        points,
        totals,
        windowMs: windowOf(table),
        trick,
        decoys,
      };
    },
    phone(table, playerId, { phase }) {
      const { goAt, players, results, points } = table;
      const mine = results[playerId];
      const ms = time(mine);
      if (phase === 'wait' && !mine) {
        if (blind(table)) return { note: 'Watch the TV' };
        return { note: 'Wait for green…', signal: { at: goAt, until: goAt + windowOf(table), note: 'Tap!', missed: 'Too slow' } };
      }
      if (ms === null) return { note: !mine || 'late' in mine ? 'Too slow' : 'fooled' in mine ? 'Fooled!' : 'Too soon!' };
      if (phase === 'wait') return { big: `${ms} ms`, note: 'Locked in' };
      const place = 1 + players.filter((id) => (time(results[id]) ?? Infinity) < ms).length;
      const gain = points[playerId] ?? 0;
      // A tie between everyone who ran beats nobody: it is not a win.
      return { big: `${ms} ms`, note: `${place > 1 ? '' : gain ? 'Fastest! ' : 'Tie! '}+${gain}` };
    },
  });
