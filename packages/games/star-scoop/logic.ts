import { game, walk } from '@tapup/engine';

export const LANES = 7;
const READY_MS = 4_000;
const PLAY_MS = 45_000;
/** Lets the TV show the last catch before the results. */
const OUTRO_MS = 2_000;
const STEP_MS = 10;
export const VIEW_MS = 50;
/** How long a phone counts as crashed, to buzz once per rock. */
const CRASH_MS = 250;
const FIRST_GAP_MS = 1_000;
const LAST_GAP_MS = 520;

/*
 * Everything is measured in pixels of the game's art, as the TV draws it: across from the left edge of the field,
 * and up and down from the line the ships fly on (down is positive).
 */
/** One lane: drops fall down the middle of one. */
export const LANE = 100;
export const FIELD = LANES * LANE;
/** A drop falls this far, in this long, to reach the line; it keeps falling at that speed to the ground. */
export const FALL_PX = 340;
export const FALL_MS = 2_600;
/** The ground under the line: a drop is gone once its middle reaches it. */
export const GROUND_PX = 60;
const GROUND_MS = (GROUND_PX * FALL_MS) / FALL_PX;
/** A ship crosses the field in about a second and a quarter. */
export const SPEED = 480;
/** Half a ship, out to its wing tips: as near as its middle comes to an edge of the field. */
const WING = 50;
/** A ship's boxes: the hull, the wing tips beside it, and the pilot standing in it. Each is half its width, its top and its bottom. */
const SHIP: ReadonlyArray<readonly [half: number, top: number, bottom: number]> = [
  [44, -34, -7],
  [WING, -22, -13],
  [13, -58, -34],
];
/** A ship's middle within this of another's flies a row higher, so no pilot hides behind another. */
const NEAR = 40;
export const ROW_PX = 30;
/** The highest a ship flies above the line: a taller stack is packed closer, so it stays under the scores and the clock. */
export const TOP_PX = 140;
/** How fast a ship changes rows, a second. */
const CLIMB = 300;
/**
 * A steer may be dated this far back: the ship makes for where it would be had the phone's touch arrived at once, so a
 * slow link costs nobody the distance their thumb asked for.
 */
export const GRACE_MS = 350;
const GRACE_STEPS = GRACE_MS / STEP_MS;
/** Steering nobody has confirmed for this long stops: the phone dropped off or fell asleep. */
export const STALE_MS = 1_500;

export type Kind = 'star' | 'gold' | 'rock';
export const POINTS: Record<Kind, number> = { star: 1, gold: 3, rock: -2 };
const KINDS: Kind[] = ['star', 'gold', 'rock'];

/** Half the width and half the height of each kind's box. The rock is round, so its box is the one inside it: its corners are rock too. */
const SIZE: Record<Kind, readonly [number, number]> = { star: [18, 18], gold: [20, 17], rock: [28, 22] };

/** One falling thing: its lane, what it is, and when its middle reaches the line (ms after `startsAt`). */
export type Drop = [lane: number, kind: number, at: number];

/** What a touch did: `at` ms into the round, to which kind, and what it did to the score. */
interface Hit {
  at: number;
  kind: Kind;
  points: number;
}

export interface Ship {
  /** The middle of the ship: where it is drawn, and what touches the drops. It never jumps. */
  x: number;
  /** Where the thumb has steered it to. The ship makes for it, faster than it is steered while it is behind. */
  aim: number;
  /** `aim` after each of the last steps, oldest first: what a steer dated back starts again from. */
  trail: number[];
  /** What the phone last asked for: left (-1), right (1) or neither. */
  dir: number;
  /** Round ms when the server heard it. */
  heard: number;
  /** The row it flies in, 0 on the line, and how far above the line it is on its way there. */
  row: number;
  lift: number;
  score: number;
  /** The last thing it touched. */
  last: Hit | null;
}

/** The whole round's drops, and what became of those a ship touched. */
interface Sky {
  drops: Drop[];
  /** Drops before this index have reached the ground. */
  passed: number;
  /** When each drop a ship touched was touched, by its index: it is gone from then on. Kept while the TV shows the touch. */
  caught: Record<number, number>;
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

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const within = (x: number) => clamp(x, WING, FIELD - WING);

export const dropX = ([lane]: Drop) => (lane + 0.5) * LANE;
/** How far under the line the middle of a drop is at `t`. */
export const dropY = ([, , at]: Drop, t: number) => ((t - at) * FALL_PX) / FALL_MS;

/** Whether a ship with its middle at `x`, `lift` above the line, touches `drop` at `t`: one of its boxes overlaps the drop's. */
export function touches(x: number, lift: number, drop: Drop, t: number): boolean {
  const [half, tall] = SIZE[KINDS[drop[1]]!];
  const across = Math.abs(dropX(drop) - x);
  const down = dropY(drop, t) + lift;
  return SHIP.some(([wide, top, bottom]) => across < wide + half && down + tall > top && down - tall < bottom);
}

/** The way a ship is going at `t`. */
const going = ({ dir, heard }: Ship, t: number) => (t - heard > STALE_MS ? 0 : dir);

/** Where a ship that was at `x` is after steering `dir` for `ms`. */
export const steered = (x: number, dir: number, ms: number) => within(x + (dir * SPEED * ms) / 1000);

/** How much faster than it is steered a ship flies while it is behind where the thumb has steered it to. */
const CATCH_UP = 1.6;
/** The most time one frame of the TV is drawn as: after a frame that came late the picture makes the distance up over the next ones. */
const FRAME_MS = 50;
/** The furthest a picture may trail its ship: a TV too slow to keep up draws the rest at once. */
const BEHIND = 200;

/**
 * Where the TV draws a ship `ms` after it drew it at `from`, when the ship is at `to`: closing on it no faster than
 * a ship ever flies, so a late frame does not show as a jump.
 */
export function drawnX(from: number, to: number, ms: number): number {
  const gap = Math.abs(to - from);
  const most = (CATCH_UP * SPEED * Math.min(Math.max(0, ms), FRAME_MS)) / 1000;
  return from + Math.sign(to - from) * Math.max(Math.min(gap, most), gap - BEHIND);
}

/** Gives each ship the lowest row no ship near it has, those already in a row first, and moves it towards its row. */
function stack(ships: Ship[]): void {
  const placed: Ship[] = [];
  for (const ship of ships.map((ship, i) => [ship, i] as const).sort((a, b) => a[0].row - b[0].row || a[1] - b[1]).map(([ship]) => ship)) {
    const rows = placed.filter((other) => Math.abs(other.x - ship.x) < NEAR).map((other) => other.row);
    ship.row = 0;
    while (rows.includes(ship.row)) ship.row++;
    placed.push(ship);
  }
  const rows = Math.max(...ships.map((ship) => ship.row));
  const pitch = Math.min(ROW_PX, TOP_PX / rows);
  const climb = (CLIMB * STEP_MS) / 1000;
  for (const ship of ships) ship.lift += clamp(ship.row * pitch - ship.lift, -climb, climb);
}

/** How long a touched drop is remembered, after the touch and after it would have landed: longer than the TV shows either for. */
const TOUCHED_MS = 1_000;

/** Flies each ship from `t` to `t + STEP_MS`, then gives every drop a ship now touches to the ships touching it. */
function step(map: Sky, ships: Ship[], t: number): void {
  if (t >= PLAY_MS) return;
  const now = t + STEP_MS;
  for (const ship of ships) {
    ship.aim = steered(ship.aim, going(ship, t), STEP_MS);
    ship.trail.push(ship.aim);
    if (ship.trail.length > GRACE_STEPS + 1) ship.trail.shift();
    const most = (CATCH_UP * SPEED * STEP_MS) / 1000;
    ship.x += clamp(ship.aim - ship.x, -most, most);
  }
  stack(ships);
  while (map.drops[map.passed] && map.drops[map.passed]![2] + GROUND_MS <= now) map.passed++;
  for (const i in map.caught) if (Math.max(map.caught[i]!, map.drops[i]![2] + GROUND_MS) <= now - TOUCHED_MS) delete map.caught[i];
  for (let i = map.passed, drop; (drop = map.drops[i]) && drop[2] - FALL_MS <= now; i++) {
    if (i in map.caught) continue;
    const hit = ships.filter((ship) => touches(ship.x, ship.lift, drop, now));
    if (!hit.length) continue;
    const kind = KINDS[drop[1]]!;
    map.caught[i] = now;
    for (const ship of hit) {
      const score = Math.max(0, ship.score + POINTS[kind]);
      ship.last = { at: now, kind, points: score - ship.score };
      ship.score = score;
    }
  }
}

/**
 * Steers a ship `to`, from `late` steps ago: the touch was made that long before it got here. Only where the ship is
 * making for changes. The ship itself is where the TV has shown it, and what it touched there stays touched.
 */
function steer(ship: Ship, to: number, late: number): void {
  for (let k = ship.trail.length - late; k < ship.trail.length; k++) ship.trail[k] = steered(ship.trail[k - 1]!, to, STEP_MS);
  if (late > 0) ship.aim = ship.trail.at(-1)!;
  // A ship let go of coasts on to where the thumb lifted, or stops if it is already past there: it never backs up.
  if (to !== 0 || (ship.aim - ship.x) * ship.dir > 0) return;
  ship.aim = ship.x;
  // It has been stopped there since the thumb lifted, so a later press dated back to then steers it from there.
  ship.trail.fill(ship.x, Math.max(0, ship.trail.length - late - 1));
}

const round = (v: number) => Math.round(v * 10) / 10;

export const starScoop = game({
  id: 'star-scoop',
  name: 'Star Scoop',
  blurb: 'Hold a side to fly that way. Scoop the stars, dodge the rocks.',
  players: [1, 8],
})
  .world({
    map: (rng): Sky => ({ drops: sky(rng), passed: 0, caught: {} }),
    // Ships start spread out so everyone can find theirs.
    spawn: (i, count): Ship => {
      const x = within(((i + 0.5) * FIELD) / count);
      return { x, aim: x, trail: [], dir: 0, heard: 0, row: 0, lift: 0, score: 0, last: null };
    },
    physics: { stepMs: STEP_MS, viewMs: VIEW_MS, step: ({ map, bodies }, t) => step(map, Object.values(bodies), t) },
  })
  .round({ readyMs: READY_MS, playMs: PLAY_MS, outroMs: OUTRO_MS, score: (ship) => ship.score })
  .control('steer', walk('x', 'Hold a side to steer'), (ship, to, _world, { t, madeAt }) => {
    steer(ship, to, Math.min(Math.round(Math.max(0, t - madeAt) / STEP_MS), ship.trail.length - 1));
    ship.dir = to;
    ship.heard = Math.max(0, t);
  })
  .build({
    tv: ({ map, bodies }, { startsAt, finishAt, t }) => ({
      startsAt,
      playUntil: finishAt,
      /** Round ms the ships are shown at. */
      t,
      drops: map.drops,
      caught: map.caught,
      ships: Object.fromEntries(
        Object.entries(bodies).map(([id, ship]) => [id, { x: round(ship.x), lift: round(ship.lift), score: ship.score, last: ship.last }]),
      ),
    }),
    // The score and the clock are the TV's to show.
    phone({ last }, _world, { t }) {
      const crashed = last?.kind === 'rock' && t - last.at < CRASH_MS;
      return { note: crashed ? 'Crash!' : undefined, buzz: crashed };
    },
  });
