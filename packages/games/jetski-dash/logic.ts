import { z } from 'zod';
import { placeOf } from '../../shared/results';
import { defineGame } from '../../engine/game-sdk';

/**
 * Jetski Dash: everyone rides the same bay at the same fixed speed and only steers, by tilting the
 * phone. Hitting a rock, a buoy, driftwood or a fish spins the jetski out for a moment, which is the only way to
 * fall behind, and only so far: the pack tows a straggler along. The first one over the line ends the race; the score is how far each rider got.
 *
 * Across the bay is 0 (left bank) to 1 (right bank). Along it is measured in ms of riding at full
 * speed. The race is simulated in fixed steps so the TV can run the same `stepRace` between views
 * and draw every frame without waiting for the server.
 */

export const STEP_MS = 20;
const READY_MS = 4_000;
const TICK_MS = 100;
/** Lets the pack reach the line on the TV before the results. */
const PHOTO_MS = 2_500;

export const ROWS = 56;
const FIRST_ROW_MS = 2_600;
/** Rows of obstacles come closer together as the race goes on. */
const ROW_GAP_FIRST_MS = 980;
const ROW_GAP_LAST_MS = 600;
const rowAt = (i: number) => {
  let at = FIRST_ROW_MS;
  for (let k = 0; k < i; k++) at += ROW_GAP_FIRST_MS + ((ROW_GAP_LAST_MS - ROW_GAP_FIRST_MS) * k) / (ROWS - 1);
  return Math.round(at);
};
/** The finish line, in ms of clean riding. */
export const RUN_MS = rowAt(ROWS - 1) + 2_200;
/** A race nobody finishes is called off here. */
const CAP_MS = RUN_MS * 2;
/** What the results count: 108 km/h. */
export const METRES_PER_MS = 0.03;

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
/** How much of the room they have made keeps two riders on the sides they are on: their lines must cross by this share of it to change sides. */
const HOLD = 0.25;
/** How fast a rider moves aside, and how fast a bunch may open out again after passing something, widths per s. */
const SLIDE = 0.5;
/** The water a rider moved aside keeps between their hull and an obstacle: a sprite pixel. */
const CLEAR = 1 / LANE_PX;
/** Steering nobody has confirmed for this long straightens out: the phone dropped off or fell asleep. */
export const STALE_MS = 1_500;

/** What floats in the way, by the name of its sprite in the kit. */
export const KINDS = ['boulder', 'buoy', 'stump', 'barrel', 'puffer', 'reefShark'] as const;
/** Half the width of each as the kit draws it, in sprite pixels (the buoy is its float, not the ripple round it). */
const RADIUS = [19, 11, 18, 15, 20, 20].map((px) => px / LANE_PX);

/** Something to steer around: reached `at` ms down the course, `x` across, `r` wide each side. */
export interface Mark {
  at: number;
  x: number;
  r: number;
  kind: number;
}

export interface Rider {
  /** The line the rider steers across the bay; `across` is where riders beside them leave them. */
  x: number;
  /** How far off that line the rider has moved to sit beside others, widths: it remembers which side of them they are on. */
  aside: number;
  /** Sideways speed, widths per s. */
  v: number;
  /** What the phone last asked for, -1 (hard left) to 1. */
  steer: number;
  /** When the phone asked, on its own clock; orders the asks. */
  steerAt: number;
  /** Race ms when the server heard it. */
  heard: number;
  /** Ms of course ridden. */
  d: number;
  /** The next mark in the course this rider has not reached. */
  next: number;
  /** Race ms until which the jetski is spinning, or -1. */
  spinUntil: number;
  hits: number;
}

interface State {
  startsAt: number;
  /** Race ms simulated so far; a multiple of STEP_MS. */
  t: number;
  seed: number;
  course: Mark[];
  riders: Record<string, Rider>;
  /** Metres by player id, fixed when the first rider crosses the line. */
  final: Record<string, number> | null;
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
export function buildCourse(seed: number): Mark[] {
  const rng = seeded(seed);
  const course: Mark[] = [];
  for (let row = 0; row < ROWS; row++) {
    const want = 1 + Math.floor((row / ROWS) * 2) + (rng() < 0.4 ? 1 : 0);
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
      const kind = Math.floor(rng() * KINDS.length);
      course.push({ at: rowAt(row), x: slotX(slot) + (rng() * 2 - 1) * JITTER, r: RADIUS[kind]!, kind });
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
function spread(riders: readonly Rider[]): number[] {
  // Riders on the same line sit in the order they joined, and two change sides once one line is clearly past the other, not at every wobble.
  const seat = riders.map((f) => f.x + f.aside * HOLD);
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
  const across = riders.map((f) => f.x);
  order.forEach((i, k) => (across[i] = (right[k]! + left[k]!) / 2));
  return across;
}

/** How nearly side by side two riders are along the course: 1 level, 0 from `ABREAST_MS` apart. */
const level = (a: Rider, b: Rider) => Math.max(0, 1 - Math.abs(a.d - b.d) / ABREAST_MS);

/**
 * How far a rider may sit from the line they steer: no further than that line is from the edge of anything in the way as they pass it,
 * and `SLIDE` more for every second they are from passing it. So whoever steers clear rides clear, however crowded the water.
 */
function berth(f: Rider, course: readonly Mark[]): number {
  let berth = Infinity;
  for (const { at, x, r } of course) {
    const away = Math.max(0, Math.abs(f.d - at) - STEP_MS) / 1000;
    for (const edge of [x - r - HULL, x + r + HULL]) {
      // An edge beyond a bank is no edge: nobody rides there.
      if (edge > LEFT_BANK && edge < RIGHT_BANK) berth = Math.min(berth, Math.abs(f.x - edge) - CLEAR + SLIDE * away);
    }
  }
  return Math.max(0, berth);
}

/** How far aside each rider is asked to sit: out to where `spread` puts them, the bunch drawn in again as far as its tightest `berth` asks. */
function room(riders: readonly Rider[], course: readonly Mark[]): number[] {
  const aside = spread(riders).map((x, i) => x - riders[i]!.x);
  return riders.map((f, i) => {
    // A bunch draws in together, keeping its order, so nobody in it is left behind another.
    const bunch = Math.max(...riders.map((o, k) => Math.abs(aside[k]!) * level(f, o) * Math.max(0, 1 - Math.abs(f.x - o.x) / APART)));
    return aside[i]! * Math.min(1, berth(f, course) / (bunch || 1));
  });
}

/** Where each rider is across the bay: aside of the line they steer, never across the edge of anything in the way. This is where a rider is drawn and where they are hit. */
export function across(riders: readonly Rider[], course: readonly Mark[]): number[] {
  return riders.map((f) => {
    const most = berth(f, course);
    return clamp(f.x + clamp(f.aside, -most, most), LEFT_BANK, RIGHT_BANK);
  });
}

/** Where each rider will be across the bay `ms` (under a step) after race time `t`: what the TV draws between steps. */
export function acrossIn(riders: readonly Rider[], course: readonly Mark[], t: number, ms: number): number[] {
  const ahead = riders.map((f) => ({ ...f }));
  for (const f of ahead) steerRider(f, t, ms);
  return across(ahead, course);
}

/** Spins out a rider who is `x` across the bay as they reach something in the way, at race time `t + STEP_MS`. */
function meet(f: Rider, x: number, course: readonly Mark[], t: number): void {
  let hit = false;
  for (let mark = course[f.next]; mark && mark.at <= f.d; mark = course[++f.next]) {
    if (Math.abs(x - mark.x) <= mark.r + HULL) hit = true;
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
  room(riders, course).forEach((to, i) => (riders[i]!.aside += clamp(to - riders[i]!.aside, -slide, slide)));
  const at = across(riders, course);
  riders.forEach((f, i) => riding[i] && meet(f, at[i]!, course, t));
}

/** A rider's score, to the tenth of a metre: one step of the race is 0.6 m, so only riders level on the water tie. */
const metres = (f: Rider) => Math.round(Math.min(f.d, RUN_MS) * METRES_PER_MS * 10) / 10;

function ride(s: State, now: number): boolean {
  let won = false;
  while (s.t + STEP_MS <= now - s.startsAt) {
    stepRace(Object.values(s.riders), s.course, s.t);
    s.t += STEP_MS;
    if (!s.final && Object.values(s.riders).some((f) => f.d >= RUN_MS)) {
      s.final = Object.fromEntries(Object.entries(s.riders).map(([id, f]) => [id, metres(f)]));
      won = true;
    }
  }
  return won;
}

export const jetskiDash = defineGame({
  id: 'jetski-dash',
  name: 'Jetski Dash',
  blurb: 'Tilt your phone to steer. Dodge the rocks and buoys at full speed.',
  minPlayers: 1,
  maxPlayers: 8,
  input: z.object({ steer: z.number().min(-1).max(1), at: z.number().int().nonnegative() }),

  init(ctx, players): State {
    const startsAt = ctx.now() + READY_MS;
    ctx.setTimer('tick', READY_MS + TICK_MS);
    ctx.setTimer('end', READY_MS + CAP_MS);
    const seed = Math.floor(ctx.rng() * 0x7fffffff);
    return {
      startsAt,
      t: 0,
      seed,
      course: buildCourse(seed),
      riders: Object.fromEntries(
        players.map((p, i): [string, Rider] => [
          p.id,
          { x: 0.5 + (i - (players.length - 1) / 2) * (0.7 / Math.max(players.length, 4)), aside: 0, v: 0, steer: 0, steerAt: -1, heard: 0, d: 0, next: 0, spinUntil: -1, hits: 0 },
        ]),
      ),
      final: null,
    };
  },

  onInput(s, ctx, playerId, input) {
    const f = s.riders[playerId];
    // The SSE fallback posts each input on its own request, so an older lean can arrive after a newer one.
    if (!f || input.at <= f.steerAt) return;
    if (ride(s, ctx.now())) ctx.setTimer('end', PHOTO_MS);
    f.steerAt = input.at;
    f.steer = input.steer;
    f.heard = Math.max(0, ctx.now() - s.startsAt);
  },

  onTimer(s, ctx, name) {
    if (ride(s, ctx.now())) ctx.setTimer('end', PHOTO_MS);
    if (name === 'tick') ctx.setTimer('tick', TICK_MS);
    else if (name === 'end') ctx.end(s.final ?? Object.fromEntries(Object.entries(s.riders).map(([id, f]) => [id, metres(f)])));
  },

  onLeave(s, _ctx, playerId) {
    delete s.riders[playerId];
  },

  tvView: (s) => ({ startsAt: s.startsAt, runMs: RUN_MS, t: s.t, seed: s.seed, riders: s.riders, final: s.final }),
  padView: (s, playerId) => {
    const f = s.riders[playerId];
    // Everyone rides on past the line for the photo, so once it is crossed the places are the ones the results will show.
    const place = s.final ? placeOf(s.final, playerId) : f ? Object.values(s.riders).filter((o) => o.d > f.d).length + 1 : 1;
    return {
      startsAt: s.startsAt,
      place,
      of: Object.keys(s.riders).length,
      hits: f?.hits ?? 0,
      spinning: f ? s.t < f.spinUntil : false,
      steer: f?.steer ?? 0,
      over: s.final !== null,
    };
  },
});
