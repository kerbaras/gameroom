import { game, steer } from '@tapup/engine';

/**
 * Jetski Dash: everyone rides the same bay at the same fixed speed and only steers, by tilting the
 * phone. Hitting a rock, a buoy, driftwood or a fish spins the jetski out for a moment, which is the only way to
 * fall behind, and only so far: the pack tows a straggler along. The first one over the line ends the race; the score is how far each rider got.
 *
 * A level is a bay: the Lagoon, the Reef with more in every row and coral among it, and the Rapids, ridden faster,
 * where the buoys drift across the water.
 *
 * Across the bay is 0 (left bank) to 1 (right bank). Along it is measured in ms of riding at full
 * speed. The race is simulated in fixed steps so the TV can run the same `stepRace` between views
 * and draw every frame without waiting for the server.
 */

export const STEP_MS = 20;
const READY_MS = 4_000;
/** Lets the pack reach the line on the TV before the results. */
const PHOTO_MS = 2_500;

/** What floats in the way, by the name of its sprite in the kit. */
export const KINDS = ['boulder', 'buoy', 'stump', 'barrel', 'puffer', 'reefShark', 'coral'] as const;
export type Kind = (typeof KINDS)[number];

/** A bay to race down: how many rows of obstacles, how close together and how full, what they are, and how fast it is ridden. */
export interface Bay {
  rows: number;
  /** Rows come closer together as the race goes on: the ms of riding between the first two, and between the last two. */
  gapMs: readonly [first: number, last: number];
  /** How many obstacles every row has before any are added. */
  busy: number;
  kinds: readonly Kind[];
  /** How far a buoy drifts each way across the bay, in bay widths; they are moored without it. */
  drift: number;
  /** How fast it is ridden, against the Lagoon: what the TV scrolls by and the metres count. */
  pace: number;
}

export const BAYS = {
  lagoon: { rows: 56, gapMs: [980, 600], busy: 1, kinds: ['boulder', 'buoy', 'stump', 'barrel', 'puffer', 'reefShark'], drift: 0, pace: 1 },
  reef: { rows: 56, gapMs: [980, 640], busy: 2, kinds: ['coral', 'boulder', 'coral', 'puffer', 'reefShark'], drift: 0, pace: 1 },
  rapids: { rows: 64, gapMs: [800, 500], busy: 1, kinds: ['buoy', 'stump', 'buoy', 'barrel', 'boulder'], drift: 0.06, pace: 1.2 },
} satisfies Record<string, Bay>;
export type BayId = keyof typeof BAYS;

export const LEVELS: Array<{ id: BayId; name: string; is: BayId }> = [
  { id: 'lagoon', name: 'Lagoon', is: 'lagoon' },
  { id: 'reef', name: 'Reef', is: 'reef' },
  { id: 'rapids', name: 'Rapids', is: 'rapids' },
];
/** The bay a race is on. One saved before there were bays names none: it is on the Lagoon. */
export const bayOf = (id?: BayId): Bay => BAYS[id ?? 'lagoon'];

const FIRST_ROW_MS = 2_600;
const rowAt = ({ rows, gapMs: [first, last] }: Bay, i: number) => {
  let at = FIRST_ROW_MS;
  for (let k = 0; k < i; k++) at += first + ((last - first) * k) / (rows - 1);
  return Math.round(at);
};
/** The finish line, in ms of clean riding. */
export const runMs = (bay: Bay) => rowAt(bay, bay.rows - 1) + 2_200;
/** What the results count on the Lagoon: 108 km/h. */
export const METRES_PER_MS = 0.03;
/** How long a drifting buoy takes to cross its water and come back. */
const DRIFT_MS = 2_600;

/** The lane riders steer across, in the sprite pixels the TV draws it in: what turns the art's widths into bay widths. */
export const LANE_PX = 384;
/** Half a jetski's width: the kit's hull is 61 px across at the deck and 46 at the keel. */
export const HULL = 27 / LANE_PX;

/** Each row has this many places an obstacle can sit: far enough apart that one left empty lets a hull through. */
export const SLOTS = 6;
export const slotX = (slot: number) => 0.08 + slot * 0.168;
const JITTER = 0.012;

const MAX_SPEED = 0.55; // bay widths per s, at full tilt
const ACCEL = 3.2; // widths per s²
const LEFT_BANK = 0.045;
export const RIGHT_BANK = 0.955;
/** How long a hit jetski spins before it rides on. */
export const SPIN_MS = 400;
/** The pack tows a straggler along: nobody drops further behind the leader than this, so everyone stays on the TV and in the race. */
export const MAX_BEHIND_MS = 1_080;
/** The water riders side by side keep between them where there is room, in bay widths: enough of each jetski shows that nobody is hidden. */
export const APART = 0.085;
/** Riders closer than this along the course are side by side: at this distance one is drawn clear of the other. */
export const ABREAST_MS = 500;
/** How much of how far aside they sit keeps two riders on the sides they are on: their lines must cross by this share of it to change sides. */
const HOLD = 0.25;
/** How fast a rider moves aside, and how fast a bunch may open out again after passing something, widths per s. */
const SLIDE = 0.5;
/** The water a rider moved aside keeps between their hull and an obstacle: a sprite pixel. */
const CLEAR = 1 / LANE_PX;
/** Steering nobody has confirmed for this long straightens out: the phone dropped off or fell asleep. */
export const STALE_MS = 1_500;

/** Half the width of each as the kit draws it, in sprite pixels (the buoy is its float, not the ripple round it). */
const RADIUS = [19, 11, 18, 15, 20, 20, 14].map((px) => px / LANE_PX);

/** Something to steer around: reached `at` ms down the course, `x` across, `r` wide each side. */
export interface Mark {
  at: number;
  x: number;
  r: number;
  kind: number;
  /** How far it drifts each way from `x`; it stays put without it. */
  drift?: number;
}

/** Where a mark is across the bay at race time `t`. Everything in a row drifts together, so the water between two of them stays open. */
export const markX = ({ x, at, drift }: Mark, t: number) => (drift ? x + drift * Math.sin((2 * Math.PI * t) / DRIFT_MS + at) : x);

export interface Rider {
  /** The line the rider steers across the bay; `across` is where riders beside them leave them. */
  x: number;
  /** How far off that line the rider has moved to sit beside others, widths: it remembers which side of them they are on. */
  aside: number;
  /** Sideways speed, widths per s. */
  v: number;
  /** What the phone last asked for, -1 (hard left) to 1. */
  steer: number;
  /** Race ms when the server heard it. */
  heard: number;
  /** Ms of course ridden. */
  d: number;
  /** The next mark in the course this rider has not reached. */
  next: number;
  /** Race ms until which the jetski is spinning, or -1. */
  spinUntil: number;
  hits: number;
  /** Metres ridden when the first rider crossed the line, which is what counts; everyone rides on for the photo. */
  final?: number;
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
 * Rows of obstacles, more in each as the race goes on. Never three in a row side by side, so
 * open water is always one slot away.
 */
export function buildCourse(seed: number, bay: Bay = BAYS.lagoon): Mark[] {
  const rng = seeded(seed);
  const course: Mark[] = [];
  for (let row = 0; row < bay.rows; row++) {
    const want = bay.busy + Math.floor((row / bay.rows) * 2) + (rng() < 0.4 ? 1 : 0);
    const taken = new Array<boolean>(SLOTS).fill(false);
    for (let placed = 0, tries = 0; placed < want && tries < 40; tries++) {
      const slot = Math.floor(rng() * SLOTS);
      if (taken[slot]) continue;
      const left = (taken[slot - 1] ? 1 : 0) + (taken[slot - 1] && taken[slot - 2] ? 1 : 0);
      const right = (taken[slot + 1] ? 1 : 0) + (taken[slot + 1] && taken[slot + 2] ? 1 : 0);
      if (left + right >= 2) continue;
      taken[slot] = true;
      placed++;
    }
    for (let slot = 0; slot < SLOTS; slot++) {
      if (!taken[slot]) continue;
      const kind = KINDS.indexOf(bay.kinds[Math.floor(rng() * bay.kinds.length)]!);
      const adrift = bay.drift > 0 && KINDS[kind] === 'buoy';
      course.push({ at: rowAt(bay, row), x: slotX(slot) + (rng() * 2 - 1) * JITTER, r: RADIUS[kind]!, kind, ...(adrift && { drift: bay.drift }) });
    }
  }
  return course;
}

/** Steers one rider across the bay for `ms` from race time `t`. */
function steerRider(f: Rider, t: number, ms: number): void {
  const dt = ms / 1000;
  const want = (t - f.heard > STALE_MS ? 0 : f.steer) * MAX_SPEED;
  f.v += clamp(want - f.v, -ACCEL * dt, ACCEL * dt);
  f.x += f.v * dt;
  if (f.x <= LEFT_BANK || f.x >= RIGHT_BANK) {
    f.x = clamp(f.x, LEFT_BANK, RIGHT_BANK);
    f.v = 0;
  }
}

/**
 * Where riders bunched on the same water sit side by side, up to `APART` apart, so no jetski hides another: two give way equally,
 * one against a bank holds its water, and the further apart two are along the course the closer they may be across it.
 */
function spread(riders: readonly Rider[], course: readonly Mark[], t: number): number[] {
  // Riders on the same line sit in the order they joined, and two change sides once one line is clearly past the other, not at every wobble.
  const seat = across(riders, course, t).map((at, i) => riders[i]!.x + (at - riders[i]!.x) * HOLD);
  const order = riders.map((_, i) => i).sort((a, b) => seat[a]! - seat[b]! || a - b);
  /** Everyone moved as little as it takes, making room towards `to` (1 is right) and then back off the bank there. */
  const makingRoom = (to: 1 | -1) => {
    const at = order.map((i) => riders[i]!.x);
    const last = at.length - 1;
    for (const dir of [to, -to]) {
      for (let k = 0; k <= last; k++) {
        const i = dir === 1 ? k : last - k;
        for (let j = i - dir; j >= 0 && j <= last; j -= dir) {
          const [a, b] = [order[i]!, order[j]!];
          const room = APART * level(riders[a]!, riders[b]!);
          if (room > 0) at[i] = dir === 1 ? Math.max(at[i]!, at[j]! + room) : Math.min(at[i]!, at[j]! - room);
        }
        at[i] = clamp(at[i]!, LEFT_BANK, RIGHT_BANK);
      }
    }
    return at;
  };
  const [right, left] = [makingRoom(1), makingRoom(-1)];
  const sat = riders.map((f) => f.x);
  order.forEach((i, k) => (sat[i] = (right[k]! + left[k]!) / 2));
  return sat;
}

/** How nearly side by side two riders are along the course: 1 level, 0 from `ABREAST_MS` apart. */
const level = (a: Rider, b: Rider) => Math.max(0, 1 - Math.abs(a.d - b.d) / ABREAST_MS);

/**
 * How far a rider may sit from the line they steer: no further than that line is from the edge of anything in the way as they pass it,
 * and `SLIDE` more for every second they are from passing it. So whoever steers clear rides clear, however crowded the water.
 */
function berth(f: Rider, course: readonly Mark[], t: number): number {
  let berth = Infinity;
  for (const mark of course) {
    const { at, r } = mark;
    const x = markX(mark, t);
    const away = Math.max(0, Math.abs(f.d - at) - STEP_MS) / 1000;
    for (const edge of [x - r - HULL, x + r + HULL]) {
      // An edge beyond a bank is no edge: nobody rides there.
      if (edge > LEFT_BANK && edge < RIGHT_BANK) berth = Math.min(berth, Math.abs(f.x - edge) - CLEAR + SLIDE * away);
    }
  }
  return Math.max(0, berth);
}

/**
 * Where each rider is across the bay: aside of the line they steer, a bunch drawn in as far as its tightest `berth` asks, so nobody
 * is moved across the edge of anything in the way, where that is at race time `t`. This is where a rider is drawn and where they are hit.
 */
export function across(riders: readonly Rider[], course: readonly Mark[], t = 0): number[] {
  return riders.map((f) => {
    // A bunch draws in together, keeping its order, so nobody in it is left behind another.
    const bunch = Math.max(...riders.map((o) => Math.abs(o.aside) * level(f, o) * Math.max(0, 1 - Math.abs(f.x - o.x) / APART)));
    return clamp(f.x + f.aside * Math.min(1, berth(f, course, t) / (bunch || 1)), LEFT_BANK, RIGHT_BANK);
  });
}

/** Where each rider will be across the bay `ms` (under a step) after race time `t`: what the TV draws between steps. */
export function acrossIn(riders: readonly Rider[], course: readonly Mark[], t: number, ms: number): number[] {
  const ahead = riders.map((f) => ({ ...f }));
  for (const f of ahead) steerRider(f, t, ms);
  return across(ahead, course, t + ms);
}

/** Spins out a rider who is `x` across the bay as they reach something in the way, at race time `t + STEP_MS`. */
function meet(f: Rider, x: number, course: readonly Mark[], t: number): void {
  let hit = false;
  for (let mark = course[f.next]; mark && mark.at <= f.d; mark = course[++f.next]) {
    if (Math.abs(x - markX(mark, t + STEP_MS)) <= mark.r + HULL) hit = true;
  }
  if (hit) {
    f.hits++;
    f.spinUntil = t + STEP_MS + SPIN_MS;
  }
}

/**
 * Moves every rider one step: across the bay, then down the course (pulling up anyone the leader has left too far behind), aside for each other,
 * and then into whatever is in the way of where that leaves them.
 */
export function stepRace(riders: readonly Rider[], course: readonly Mark[], t: number): void {
  const riding = riders.map((f) => t >= f.spinUntil);
  for (const f of riders) steerRider(f, t, STEP_MS);
  riders.forEach((f, i) => riding[i] && (f.d += STEP_MS));
  const lead = Math.max(...riders.map((f) => f.d));
  for (const f of riders) f.d = Math.max(f.d, lead - MAX_BEHIND_MS);
  const slide = (SLIDE * STEP_MS) / 1000;
  spread(riders, course, t + STEP_MS).forEach((to, i) => (riders[i]!.aside += clamp(to - riders[i]!.x - riders[i]!.aside, -slide, slide)));
  const at = across(riders, course, t + STEP_MS);
  riders.forEach((f, i) => riding[i] && meet(f, at[i]!, course, t));
}

/**
 * How far `d` ms of a bay is, in the whole metres the TV counts as it is ridden: riders it shows level share a place.
 * Only a rider over the line has the whole run, so one a step short of it never shares the win.
 */
export function metres(d: number, bay: Bay): number {
  const whole = (ms: number) => Math.round(ms * METRES_PER_MS * bay.pace);
  return d >= runMs(bay) ? whole(runMs(bay)) : Math.min(whole(d), whole(runMs(bay)) - 1);
}

const called = (riders: Record<string, Rider>) => Object.values(riders).some((f) => f.final !== undefined);

interface Race {
  /** What the TV lays the same course out from, with the bay. */
  seed: number;
  bay: BayId;
  course: Mark[];
}

export const jetskiDash = game({
  id: 'jetski-dash',
  name: 'Jetski Dash',
  blurb: 'Tilt your phone or hold a side to steer. Dodge the rocks and buoys at full speed.',
  players: [1, 8],
})
  .levels(LEVELS)
  .world((id) => ({
    map(rng): Race {
      const seed = Math.floor(rng() * 0x7fffffff);
      return { seed, bay: id, course: buildCourse(seed, BAYS[id]) };
    },
    spawn: (i, count): Rider => ({
      x: 0.5 + (i - (count - 1) / 2) * (0.7 / Math.max(count, 4)), aside: 0, v: 0, steer: 0, heard: 0, d: 0, next: 0, spinUntil: -1, hits: 0,
    }),
    physics: {
      stepMs: STEP_MS,
      step({ map, bodies }, t) {
        const riders = Object.values(bodies);
        stepRace(riders, map.course, t);
        if (!called(bodies) && riders.some((f) => f.d >= runMs(BAYS[id]))) for (const f of riders) f.final = metres(f.d, BAYS[id]);
      },
    },
  }))
  .round((id) => ({
    readyMs: READY_MS,
    // A race nobody finishes is called off here.
    playMs: runMs(BAYS[id]) * 2,
    outroMs: PHOTO_MS,
    score: (f) => f.final ?? metres(f.d, BAYS[id]),
    over: ({ bodies }) => called(bodies),
  }))
  .control('steer', steer('x', 'Tilt to steer', 'Hold a side to steer'), (f, to, _world, { t }) => {
    f.steer = to;
    f.heard = Math.max(0, t);
  })
  .build({
    tv: ({ map, bodies }, { startsAt, t }) => ({
      startsAt,
      runMs: runMs(bayOf(map.bay)),
      t,
      seed: map.seed,
      bay: map.bay,
      riders: bodies,
      final: called(bodies) ? Object.fromEntries(Object.entries(bodies).map(([id, f]) => [id, f.final!])) : null,
    }),
    // A wordless controller: the place and the splash are on the TV, and a hit is felt as a buzz.
    phone: (f, _race, { t }) => ({ buzz: t < f.spinUntil }),
  });
