import { game, steer } from '@tapup/engine';
import { ordinal } from '@tapup/shared/results';

/**
 * Paper Planes: everyone is thrown off the same hilltop at the same moment and gets one glide.
 * A plane only ever trades height for speed: nose up climbs and slows, nose down dives and
 * speeds up, and too slow a plane stalls and drops. Rings along the way give a push, storm
 * clouds take one away. A plane that touches the lake is down for good; the score is how far it flew.
 *
 * A level is a sky: the Lakeside, the Storm Front with a cloud before nearly every ring and the rings further
 * apart, and the Canyon, flown under a rock roof that takes the speed of a plane that scrapes along it.
 *
 * Distances and heights are metres, speeds metres per second. The flight is simulated in fixed
 * steps so the TV can run the same `stepPlane` between views and draw every frame without waiting
 * for the server.
 */

export const STEP_MS = 20;
const READY_MS = 4_000;
/** Lets the last splash play on the TV before the results. */
const PHOTO_MS = 2_500;
/** A flight nobody has ended by now is called off. */
const CAP_MS = 120_000;

export const CEILING = 100;

/** A sky to fly: how low its roof is, how often a storm cloud sits before a ring, and how far apart the rings are. */
export interface Sky {
  /** As high as a plane can go, in metres. Under `CEILING` it is rock. */
  roof: number;
  /** The chance of a cloud between two rings. */
  storms: number;
  /** How many times the Lakeside's distance lies between two rings. */
  stretch: number;
  /** How far over the lake the line of rings levels out. */
  low: number;
  /** How far a ring may sit above or below that line. */
  wander: number;
  /** Whether the weather has closed in: the TV dims the dusk and rains. Nothing flies differently for it. */
  rain?: boolean;
}

export const SKIES = {
  lakeside: { roof: CEILING, storms: 0.45, stretch: 1, low: 26, wander: 9 },
  'storm-front': { roof: CEILING, storms: 0.85, stretch: 1.06, low: 26, wander: 9, rain: true },
  canyon: { roof: 66, storms: 0.45, stretch: 1, low: 40, wander: 11 },
} satisfies Record<string, Sky>;
export type SkyId = keyof typeof SKIES;

export const LEVELS: Array<{ id: SkyId; name: string; is: SkyId }> = [
  { id: 'lakeside', name: 'Lakeside', is: 'lakeside' },
  { id: 'storm-front', name: 'Storm Front', is: 'storm-front' },
  { id: 'canyon', name: 'Canyon', is: 'canyon' },
];

/** A flight from before there were skies was over the Lakeside. */
export const skyOf = (id?: SkyId): Sky => SKIES[id ?? 'lakeside'];
const START_HEIGHT = 62;
const START_SPEED = 22;
const MIN_SPEED = 8;
export const MAX_SPEED = 34;
/** Below this the wings stop lifting: the nose will not come up and the plane sinks faster. */
export const STALL_SPEED = 13;
/** What a level plane loses in height each second. */
const SINK = 3.5;
/** Height gained per metre flown with the nose all the way up. */
const CLIMB = 0.45;
/** Speed lost per second of full climb, and won per second of full dive. */
const TRADE = 3.5;
/** How fast the nose follows the phone, in full swings per second. */
const PITCH_RATE = 3.5;

export const RINGS = 60;
/** Half the height of a ring's opening. */
export const RING_R = 7.5;
const RING_PUSH = 4.5;
/** How near its middle a plane must pass a cloud to be caught. */
export const STORM_R = 6.5;
const STORM_DRAG = 7;
/** Speed lost per second of scraping along a rock roof. */
const SCRAPE = 9;
/** A roof is rock when it is under the open sky's ceiling. */
export const isRock = (sky: Sky) => sky.roof < CEILING;
const FIRST_RING = 70;
/** The most one ring sits above the last. */
export const MAX_RISE = 3;
/** Steering nobody has confirmed for this long levels out: the phone dropped off or fell asleep. */
export const STALE_MS = 1_500;

/** Something on the course: a ring to fly through or a storm cloud to miss, `x` metres out and `y` up. */
export interface Mark {
  x: number;
  y: number;
  storm: boolean;
}

export interface Plane {
  x: number;
  y: number;
  /** Speed along the course. */
  v: number;
  /** Where the nose points, -1 (full dive) to 1 (full climb). */
  pitch: number;
  /** What the phone last asked for, -1 to 1. */
  steer: number;
  /** Flight ms when the server heard it. */
  heard: number;
  /** The next mark this plane has not reached. */
  next: number;
  rings: number;
  storms: number;
  /** Steps spent scraping along a rock roof; absent on a plane that never has. */
  scrapes?: number;
  /** Flight ms at which it touched the lake, or -1 while it flies. */
  downAt: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A small seeded generator, so the TV can lay out the same course from the seed alone. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let n = Math.imul(a ^ (a >>> 15), 1 | a);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A wandering line of rings that drifts down toward the lake as a glide does, with a storm cloud
 * between some of them, always off the straight line from one ring to the next.
 */
export function buildCourse(seed: number, sky: Sky = SKIES.lakeside): Mark[] {
  const rng = seeded(seed);
  const course: Mark[] = [];
  let x = FIRST_RING;
  let y = START_HEIGHT - 11;
  for (let i = 0; i < RINGS; i++) {
    // The line of rings sinks from the hilltop to just over the water, then stays there.
    const middle = Math.max(sky.low, START_HEIGHT - 11 - i * 4);
    const last = { x, y };
    // Rings come further apart the longer the flight lasts.
    if (i) x += (46 + i * 1.5 + rng() * 20) * sky.stretch;
    // The first ring is where a level plane arrives anyway: it shows what a ring does. No ring is far above the one before it: climbing is dear.
    if (i) y = Math.min(y + MAX_RISE, sky.roof - RING_R - 1, middle + (rng() * 2 - 1) * sky.wander);
    if (i > 1 && rng() < sky.storms) {
      const line = (last.y + y) / 2;
      const off = (rng() < 0.5 ? -1 : 1) * (STORM_R + 3 + rng() * 5);
      // A cloud that would leave the sky goes to the other side of the line.
      const at = line + off > sky.roof - STORM_R - 1 || line + off < STORM_R + 1 ? line - off : line + off;
      course.push({ x: (last.x + x) / 2, y: at, storm: true });
    }
    course.push({ x, y, storm: false });
  }
  return course;
}

/** How much of their lift the wings still have: 1 at flying speed, 0 at a crawl. */
const liftOf = (p: Plane) => clamp((p.v - MIN_SPEED) / (STALL_SPEED - MIN_SPEED), 0, 1);
/** Where the nose really points: a stalling plane cannot hold it up. */
const noseOf = (p: Plane) => (p.pitch > 0 ? p.pitch * liftOf(p) : p.pitch);
/** How fast the plane is gaining height, in metres per second. */
export const climbOf = (p: Plane) => noseOf(p) * p.v * CLIMB - SINK * (2 - liftOf(p));

/** Moves one plane from flight time `t` to `t + STEP_MS`. A plane that is down stays where it is. */
export function stepPlane(p: Plane, course: readonly Mark[], t: number, sky: Sky = SKIES.lakeside): void {
  if (p.downAt >= 0) return;
  const dt = STEP_MS / 1000;
  const want = t - p.heard > STALE_MS ? 0 : p.steer;
  p.pitch += clamp(want - p.pitch, -PITCH_RATE * dt, PITCH_RATE * dt);
  const nose = noseOf(p);
  const rise = climbOf(p) * dt;
  // The faster it goes the more the air holds it back.
  p.v = clamp(p.v - (0.3 + 0.0012 * p.v * p.v + nose * TRADE) * dt, MIN_SPEED, MAX_SPEED);
  const run = p.v * dt;
  p.x += run;
  p.y = Math.min(sky.roof, p.y + rise);
  if (p.y === sky.roof && isRock(sky)) {
    p.scrapes = (p.scrapes ?? 0) + 1;
    p.v = Math.max(MIN_SPEED, p.v - SCRAPE * dt);
  }
  for (let mark = course[p.next]; mark && mark.x <= p.x; mark = course[++p.next]) {
    // Where the plane was as it passed the mark, not where the step ended.
    const y = p.y - ((p.x - mark.x) / run) * rise;
    if (Math.abs(y - mark.y) > (mark.storm ? STORM_R : RING_R)) continue;
    if (mark.storm) {
      p.storms++;
      p.v = Math.max(MIN_SPEED, p.v - STORM_DRAG);
    } else {
      p.rings++;
      p.v = Math.min(MAX_SPEED, p.v + RING_PUSH);
    }
  }
  if (p.y <= 0) {
    // The flight ends where it met the water, not where the step would have carried it.
    if (rise < 0) p.x -= run * (p.y / rise);
    p.y = 0;
    p.downAt = t + STEP_MS;
  }
}

/** A plane's score: the whole metres the TV counted as it flew, so flights it showed level share a place. */
export const metres = (p: Plane) => Math.round(p.x);

const isDown = (p: Plane) => p.downAt >= 0;
const allDown = (planes: Record<string, Plane>) => Object.values(planes).every(isDown);

interface Flight {
  /** What the TV lays the same course out from. */
  seed: number;
  /** Absent on a flight from before there were skies. */
  sky?: SkyId;
  course: Mark[];
}

export const paperPlanes = game({
  id: 'paper-planes',
  name: 'Paper Planes',
  blurb: 'Tilt, or hold the top or bottom, to steer one long glide through the rings. The furthest flight wins.',
  players: [1, 8],
})
  .levels(LEVELS)
  .world((id) => ({
    map(rng): Flight {
      const seed = Math.floor(rng() * 0x7fffffff);
      return { seed, sky: id, course: buildCourse(seed, SKIES[id]) };
    },
    spawn: (): Plane => ({ x: 0, y: START_HEIGHT, v: START_SPEED, pitch: 0, steer: 0, heard: 0, next: 0, rings: 0, storms: 0, downAt: -1 }),
    physics: {
      stepMs: STEP_MS,
      step({ map, bodies }, t) {
        for (const plane of Object.values(bodies)) stepPlane(plane, map.course, t, SKIES[id]);
      },
    },
  }))
  .round({ readyMs: READY_MS, playMs: CAP_MS, outroMs: PHOTO_MS, score: metres, over: ({ bodies }) => allDown(bodies) })
  .control('nose', steer('y', 'Tilt back to climb, forward to dive', 'Hold the top to climb, the bottom to dive'), (plane, to, _world, { t }) => {
    plane.steer = to;
    plane.heard = Math.max(0, t);
  })
  .build({
    tv: ({ map, bodies }, { startsAt, t }) => ({ startsAt, t, seed: map.seed, sky: map.sky, planes: bodies, over: allDown(bodies) }),
    // Nothing here ticks: the distance and the rings are the TV's to show.
    phone(plane, { bodies }) {
      if (!isDown(plane)) {
        const stalling = plane.v < STALL_SPEED;
        return { note: stalling ? 'Stalling! Nose down' : undefined, buzz: stalling };
      }
      const place = 1 + Object.values(bodies).filter((other) => metres(other) > metres(plane)).length;
      return { big: ordinal(place), note: 'Splashdown!', done: true };
    },
  });
