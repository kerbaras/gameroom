import { game, tap, type EngineCtx } from '@tapup/engine';

export const LANES = 7;
const READY_MS = 4_000;
const PLAY_MS = 45_000;
/** Lets the TV show the last catch before the results. */
const OUTRO_MS = 2_000;
/** How long a drop is on screen before it reaches the ships. */
export const FALL_MS = 2_600;
/**
 * A wave is judged this long after it lands, and a move may be dated this far back. A press made
 * in time on the phone therefore counts even when the internet delivers it late.
 */
export const GRACE_MS = 350;
const STEP_MS = 10;
const VIEW_MS = 50;
/** How long a phone counts as crashed, to buzz once per rock. */
const CRASH_MS = 250;
const FIRST_GAP_MS = 1_000;
const LAST_GAP_MS = 520;

export type Kind = 'star' | 'gold' | 'rock';
export const POINTS: Record<Kind, number> = { star: 1, gold: 3, rock: -2 };
const KINDS: Kind[] = ['star', 'gold', 'rock'];

/** One falling thing: its lane, what it is, and when it reaches the ships (ms after `startsAt`). */
export type Drop = [lane: number, kind: number, at: number];

interface Ship {
  /** The lane it was in before `moves`. */
  from: number;
  /** One lane left (-1) or right (1) each, oldest first. */
  moves: Array<{ at: number; by: -1 | 1 }>;
  score: number;
  /** The latest thing that hit this ship, `at` ms into the round, and what it did to the score. */
  last: { at: number; kind: Kind; points: number } | null;
}

/** The whole round's drops, and what became of those that landed. */
interface Sky {
  drops: Drop[];
  /** Drops before this index have been judged. */
  judged: number;
  /** Indexes of judged drops that at least one ship caught or hit. */
  taken: number[];
  /**
   * Indexes of drops that have landed on a ship but are not judged yet, by the moves that have arrived so far.
   * The TV shows these as caught at once; only a press still on its way can change one.
   */
  landed: number[];
}

const pick = (rng: () => number, n: number) => Math.floor(rng() * n);

/**
 * The whole sky, decided up front so every screen can draw it ahead of time. Each wave has one
 * star within reach of the previous one; rocks appear more often as the round goes on and aim at
 * where the last star was, so standing still stops being safe.
 */
function sky(rng: () => number): Drop[] {
  const drops: Drop[] = [];
  let starLane = Math.floor(LANES / 2);
  for (let at = FIRST_GAP_MS; at <= PLAY_MS; ) {
    const progress = at / PLAY_MS;
    const reach = progress < 0.4 ? 2 : 3;
    const before = starLane;
    const lo = Math.max(0, before - reach);
    starLane = lo + pick(rng, Math.min(LANES - 1, before + reach) - lo + 1);
    drops.push([starLane, rng() < 0.14 ? 1 : 0, at]);

    const rocks = rng() < 0.2 + 0.6 * progress ? 1 + (rng() < progress ? 1 : 0) : 0;
    const free = Array.from({ length: LANES }, (_, lane) => lane).filter((lane) => lane !== starLane);
    for (let i = 0; i < rocks; i++) {
      const aimed = i === 0 && before !== starLane && rng() < 0.6;
      const lane = aimed ? before : free[pick(rng, free.length)]!;
      free.splice(free.indexOf(lane), 1);
      drops.push([lane, 2, at]);
    }
    at += Math.round(FIRST_GAP_MS + (LAST_GAP_MS - FIRST_GAP_MS) * progress);
  }
  return drops;
}

const beside = (lane: number, by: -1 | 1) => Math.min(LANES - 1, Math.max(0, lane + by));

/** The lane a ship was in at `at`. */
const laneAt = ({ from, moves }: Ship, at = Infinity): number =>
  moves.filter((move) => move.at <= at).reduce((lane, { by }) => beside(lane, by), from);

/** The ships that were in a drop's lane when it landed. */
const under = ([lane, , at]: Drop, ships: Ship[]) => ships.filter((ship) => laneAt(ship, at) === lane);

/** Judges every drop that landed at least `GRACE_MS` before `t`. */
function judge(map: Sky, ships: Ship[], t: number): void {
  for (let drop; (drop = map.drops[map.judged]) && drop[2] + GRACE_MS <= t; map.judged++) {
    const kind = KINDS[drop[1]]!;
    const hit = under(drop, ships);
    for (const ship of hit) {
      const score = Math.max(0, ship.score + POINTS[kind]);
      ship.last = { at: drop[2], kind, points: score - ship.score };
      ship.score = score;
    }
    if (hit.length) map.taken.push(map.judged);
  }
  map.landed = [];
  for (let i = map.judged, drop; (drop = map.drops[i]) && drop[2] <= t; i++) {
    if (under(drop, ships).length) map.landed.push(i);
  }
  // Only what is still on screen matters to the TV.
  map.taken = map.taken.filter((i) => map.drops[i]![2] > t - 3_000);
  for (const ship of ships) {
    // A move older than anything still to be judged is part of where the ship started.
    while (ship.moves[0] && ship.moves[0].at <= t - 2 * GRACE_MS) ship.from = beside(ship.from, ship.moves.shift()!.by);
  }
}

/** Dates a move to the touch itself. Moves can overtake each other on the way here, so each goes where its time puts it. */
function steer(ship: Ship, by: -1 | 1, { t, madeAt }: EngineCtx): void {
  ship.moves.push({ at: Math.max(madeAt, t - GRACE_MS), by });
  ship.moves.sort((a, b) => a.at - b.at);
}

export const starScoop = game({
  id: 'star-scoop',
  name: 'Star Scoop',
  blurb: 'Steer left and right. Scoop the stars, dodge the rocks.',
  players: [1, 8],
})
  .world({
    map: (rng): Sky => ({ drops: sky(rng), judged: 0, taken: [], landed: [] }),
    // Ships start spread out so everyone can find theirs.
    spawn: (i, count): Ship => ({ from: Math.floor(((i + 0.5) * LANES) / count), moves: [], score: 0, last: null }),
    physics: { stepMs: STEP_MS, viewMs: VIEW_MS, step: ({ map, bodies }, t) => judge(map, Object.values(bodies), t + STEP_MS) },
  })
  .round({ readyMs: READY_MS, playMs: PLAY_MS, outroMs: GRACE_MS + OUTRO_MS, score: (ship) => ship.score })
  .control('left', tap('Left'), (ship, _, _world, ctx) => steer(ship, -1, ctx))
  .control('right', tap('Right'), (ship, _, _world, ctx) => steer(ship, 1, ctx))
  .build({
    tv: ({ map, bodies }, { startsAt, finishAt }) => ({
      startsAt,
      playUntil: finishAt,
      ...map,
      ships: Object.fromEntries(Object.entries(bodies).map(([id, ship]) => [id, { lane: laneAt(ship), score: ship.score, last: ship.last }])),
    }),
    // The score and the clock are the TV's to show.
    phone({ last }, _world, { t }) {
      const crashed = last?.kind === 'rock' && t - last.at < GRACE_MS + CRASH_MS;
      return { note: crashed ? 'Crash!' : undefined, buzz: crashed };
    },
  });
