import { game, walk } from '@tapup/engine';

export const LANES = 7;
const READY_MS = 4_000;
const PLAY_MS = 45_000;
/** Lets the TV show the last catch before the results. */
const OUTRO_MS = 2_000;
const STEP_MS = 10;
const VIEW_MS = 50;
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
/** How fast a ship changes rows, a second. */
const CLIMB = 300;
/**
 * A steer may be dated this far back: the ship is put where it would be had the phone's touch arrived at once, so a
 * slow link moves nobody past where their thumb stopped.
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

export interface Ship {
  /** The middle of the ship. */
  x: number;
  /** Where it was after each of the last steps, oldest first, and how high: what a steer dated back starts again from. */
  trail: Array<[x: number, lift: number]>;
  /** What the phone last asked for: left (-1), right (1) or neither. */
  dir: number;
  /** Round ms when the server heard it. */
  heard: number;
  /** The row it flies in, 0 on the line, and how far above the line it is on its way there. */
  row: number;
  lift: number;
  score: number;
  /** What this ship touched in the last second, oldest first: which drop, `at` ms into the round, and what it did to the score. */
  takes: Take[];
}
interface Take {
  i: number;
  at: number;
  kind: Kind;
  points: number;
}

/** The whole round's drops, and what became of those a ship touched. */
interface Sky {
  drops: Drop[];
  /** Drops before this index have reached the ground. */
  passed: number;
  /** When each drop a ship touched was touched, by its index: it is gone from then on. */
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

/** How much faster than a ship flies its picture closes on where the ship is, after a steer that arrived late moved it. */
const CATCH_UP = 1.6;
/** The most time one frame of the TV is drawn as: after a frame that came late the picture makes the distance up over the next ones. */
const FRAME_MS = 50;
/** The furthest a picture may trail its ship, more than any late steer moves one: a TV too slow to keep up draws the rest at once. */
const BEHIND = 200;

/**
 * Where the TV draws a ship `ms` after it drew it at `from`, when the ship is at `to`: closing on it no faster than
 * `CATCH_UP` times a ship's speed, so neither a late steer nor a late frame shows as a jump.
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
    const climb = (CLIMB * STEP_MS) / 1000;
    ship.lift += clamp(ship.row * ROW_PX - ship.lift, -climb, climb);
  }
}

/** How long a ship remembers what it touched: longer than the TV shows it for. */
const TAKES_MS = 1_000;

/** Gives drop `i` to each of `ships` at `at`: it is gone, and they have its points. */
function take(map: Sky, ships: Ship[], i: number, at: number): void {
  const kind = KINDS[map.drops[i]![1]]!;
  map.caught[i] = at;
  for (const ship of ships) {
    const score = Math.max(0, ship.score + POINTS[kind]);
    ship.takes.push({ i, at, kind, points: score - ship.score });
    ship.score = score;
  }
}

/** The drops in the air at `at` that nobody has touched, by index. */
function* falling(map: Sky, at: number): Generator<[number, Drop]> {
  for (let i = map.passed, drop; (drop = map.drops[i]) && drop[2] - FALL_MS <= at; i++) if (!(i in map.caught)) yield [i, drop];
}

/** Moves the ships from `t` to `t + STEP_MS`, then gives every drop a ship now touches to the ships touching it. */
function step(map: Sky, ships: Ship[], t: number): void {
  if (t >= PLAY_MS) return;
  const now = t + STEP_MS;
  for (const ship of ships) {
    ship.x = steered(ship.x, going(ship, t), STEP_MS);
    while (ship.takes[0] && ship.takes[0].at < now - TAKES_MS) ship.takes.shift();
  }
  stack(ships);
  for (const ship of ships) {
    ship.trail.push([ship.x, ship.lift]);
    if (ship.trail.length > GRACE_STEPS + 1) ship.trail.shift();
  }
  while (map.drops[map.passed] && map.drops[map.passed]![2] + GROUND_MS <= now) delete map.caught[map.passed++];
  for (const [i, drop] of falling(map, now)) {
    const hit = ships.filter((ship) => touches(ship.x, ship.lift, drop, now));
    if (hit.length) take(map, hit, i, now);
  }
}

/**
 * Flies a ship's last `late` steps again, steering `to`: the touch was made that long before it got here. What the ship
 * touched on the way it did not go is taken back, and what it touches on the way it did go is its own. It flies them at the
 * height it had then: the rows are not sorted out again.
 */
function refly(map: Sky, ships: Ship[], ship: Ship, to: number, late: number, now: number): void {
  const from = now - late * STEP_MS;
  for (const { i, points } of ship.takes.filter((taken) => taken.at > from)) {
    ship.score -= points;
    if (!ships.some((other) => other !== ship && other.takes.some((taken) => taken.i === i))) delete map.caught[i];
  }
  ship.takes = ship.takes.filter((taken) => taken.at <= from);
  for (let k = ship.trail.length - late; k < ship.trail.length; k++) {
    const at = now - (ship.trail.length - 1 - k) * STEP_MS;
    const [, lift] = ship.trail[k]!;
    const x = steered(ship.trail[k - 1]![0], to, STEP_MS);
    ship.trail[k] = [x, lift];
    for (const [i, drop] of falling(map, at)) if (touches(x, lift, drop, at)) take(map, [ship], i, at);
  }
  ship.x = ship.trail.at(-1)![0];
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
    spawn: (i, count): Ship => ({ x: within(((i + 0.5) * FIELD) / count), trail: [], dir: 0, heard: 0, row: 0, lift: 0, score: 0, takes: [] }),
    physics: { stepMs: STEP_MS, viewMs: VIEW_MS, step: ({ map, bodies }, t) => step(map, Object.values(bodies), t) },
  })
  .round({ readyMs: READY_MS, playMs: PLAY_MS, outroMs: OUTRO_MS, score: (ship) => ship.score })
  .control('steer', walk('x', 'Hold a side to steer'), (ship, to, { map, bodies }, { t, madeAt }) => {
    const late = Math.min(Math.round(Math.max(0, t - madeAt) / STEP_MS), ship.trail.length - 1);
    if (late > 0) refly(map, Object.values(bodies), ship, to, late, Math.floor(t / STEP_MS) * STEP_MS);
    ship.dir = to;
    ship.heard = Math.max(0, t);
  })
  .build({
    tv: ({ map, bodies }, { startsAt, finishAt, t }) => ({
      startsAt,
      playUntil: finishAt,
      /** Round ms the ships are shown at; the TV flies them on from here until the next view. */
      t,
      drops: map.drops,
      caught: map.caught,
      ships: Object.fromEntries(
        Object.entries(bodies).map(([id, ship]) => [id, { x: round(ship.x), dir: going(ship, t), lift: round(ship.lift), score: ship.score, last: ship.takes.at(-1) ?? null }]),
      ),
    }),
    // The score and the clock are the TV's to show.
    phone({ takes }, _world, { t }) {
      const last = takes.at(-1);
      const crashed = last?.kind === 'rock' && t - last.at < CRASH_MS;
      return { note: crashed ? 'Crash!' : undefined, buzz: crashed };
    },
  });
