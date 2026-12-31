import { game, hold } from '@tapup/engine';

/**
 * Updraft: everyone flies the same canyon at the same speed. Holding the phone climbs, letting go
 * sinks. Threading a gate or catching a star scores; clipping a gate only costs the streak, so a
 * late packet never ends anyone's run.
 *
 * Heights are 0 (floor) to 1 (ceiling). Time is ms since take-off, simulated in fixed steps so the
 * TV can run the same `stepFlyer` between views and draw every frame without waiting for the server.
 */

export const STEP_MS = 20;
const READY_MS = 4_000;
const FIRST_GATE_MS = 3_200;
/** How long a swaying gate takes to go up, down and back. */
const SWAY_MS = 3_000;

/** A course: how many gates, how close together, how wide the first and the last are, and how far they sway. */
export interface Course {
  gates: number;
  everyMs: number;
  wide: number;
  narrow: number;
  sway: number;
}

export const LEVELS = [
  { id: 'breeze', name: 'Breeze', is: { gates: 18, everyMs: 2_400, wide: 0.17, narrow: 0.12, sway: 0 } },
  { id: 'narrows', name: 'Narrows', is: { gates: 22, everyMs: 2_000, wide: 0.155, narrow: 0.105, sway: 0 } },
  { id: 'quake', name: 'Quake', is: { gates: 26, everyMs: 2_000, wide: 0.155, narrow: 0.11, sway: 0.06 } },
] satisfies Array<{ id: string; name: string; is: Course }>;

/** The finish line, a little after the last gate. */
export const runMs = ({ gates, everyMs }: Course) => FIRST_GATE_MS + (gates - 1) * everyMs + 2_000;
/** Lets the last plane cross the line on the TV before the results. */
const PHOTO_MS = 2_500;
/** Planes fly in a staggered line so they can be told apart; the front one meets the course at most this much before the last. */
const LINE_MS = 1_600;
const MAX_LEAD_MS = 400;
/** A plane is this long on the line, wing tip to wing tip; planes nearer than that start in rows this many heights apart. */
const WINGSPAN_MS = 400;
const ROW = 0.22;

const CLIMB = 2.4; // heights per s², while held
const SINK = 2.0;
const MAX_SPEED = 0.6; // heights per s
const FLOOR = 0.04;
const CEILING = 0.96;
/** How close a plane's centre must be to a star to catch it. */
const STAR_REACH = 0.085;

const GATE_POINTS = 10;
const STREAK_POINTS = 2;
const MAX_STREAK_BONUS = 5;
const STAR_POINTS = 5;

/** Something to fly at: a gate's opening or a star, reached `at` ms after take-off. */
export interface Mark {
  at: number;
  /** Centre height. */
  y: number;
  /** Half the opening of a gate; 0 for a star. */
  half: number;
  /** How far a gate's opening moves up and down from `y`; it stays put without it. */
  sway?: number;
}

/** Where the middle of a mark is at take-off time `t`. */
export const heightOf = ({ y, at, sway }: Mark, t: number) => (sway ? y + sway * Math.sin((2 * Math.PI * t) / SWAY_MS + at) : y);

export interface Flyer {
  y: number;
  /** Heights per second, up is positive. */
  v: number;
  hold: boolean;
  lead: number;
  score: number;
  /** Gates threaded in a row. */
  streak: number;
  /** Index of the next mark ahead in `course`. */
  next: number;
  bumps: number;
  /** Take-off time of the last bump, for the TV's tumble; -1 if none. */
  bumpedAt: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Gates narrow as the run goes on; between every two sits a star, a little off the straight line. */
export function buildCourse(rng: () => number, { gates, everyMs, wide, narrow, sway }: Course): Mark[] {
  const course: Mark[] = [];
  let y = 0.5;
  for (let i = 0; i < gates; i++) {
    const before = y;
    y = clamp(y + (rng() * 2 - 1) * 0.38, 0.24, 0.76);
    const at = FIRST_GATE_MS + i * everyMs;
    const starY = clamp((before + y) / 2 + (rng() * 2 - 1) * 0.14, 0.12, 0.88);
    // No star before the first gate: the front plane meets it too soon after take-off to reach it.
    if (i > 0) course.push({ at: at - everyMs / 2, y: starY, half: 0 });
    course.push({ at, y, half: wide - (wide - narrow) * (i / (gates - 1)), ...(sway && { sway }) });
  }
  return course;
}

/** Moves one plane from take-off time `t` to `t + STEP_MS`, scoring any mark it reaches on the way. */
export function stepFlyer(f: Flyer, course: readonly Mark[], t: number): void {
  const dt = STEP_MS / 1000;
  f.v = clamp(f.v + (f.hold ? CLIMB : -SINK) * dt, -MAX_SPEED, MAX_SPEED);
  f.y += f.v * dt;
  if (f.y <= FLOOR || f.y >= CEILING) {
    f.y = clamp(f.y, FLOOR, CEILING);
    f.v = 0;
  }
  for (let mark = course[f.next]; mark && mark.at - f.lead <= t + STEP_MS; mark = course[++f.next]) {
    const off = Math.abs(f.y - heightOf(mark, t + STEP_MS));
    if (mark.half === 0) {
      if (off <= STAR_REACH) f.score += STAR_POINTS;
    } else if (off <= mark.half) {
      f.score += GATE_POINTS + STREAK_POINTS * Math.min(f.streak, MAX_STREAK_BONUS);
      f.streak++;
    } else {
      f.streak = 0;
      f.bumps++;
      f.bumpedAt = t + STEP_MS;
    }
  }
}

export const updraft = game({
  id: 'updraft',
  name: 'Updraft',
  blurb: 'Hold to climb, let go to sink. Thread the gates and catch the stars.',
  players: [2, 8],
})
  .levels(LEVELS)
  .world((course) => ({
    map: (rng) => buildCourse(rng, course),
    spawn(i, count): Flyer {
      const gap = Math.min(MAX_LEAD_MS, LINE_MS / Math.max(1, count - 1));
      const lead = Math.round((count - 1 - i) * gap);
      // A full room zigzags, so no plane starts behind another.
      const rows = Math.ceil(WINGSPAN_MS / gap);
      const y = 0.5 + ROW * ((rows - 1) / 2 - (i % rows));
      return { y, v: 0, hold: false, lead, score: 0, streak: 0, next: 0, bumps: 0, bumpedAt: -1 };
    },
    physics: {
      stepMs: STEP_MS,
      step({ map, bodies }, t) {
        for (const flyer of Object.values(bodies)) stepFlyer(flyer, map, t);
      },
    },
  }))
  .round((course) => ({ readyMs: READY_MS, playMs: runMs(course), outroMs: PHOTO_MS, score: (flyer) => flyer.score }))
  .control('climb', hold('Hold to climb', 'Let go to sink'), (flyer, held) => {
    flyer.hold = held;
  })
  .build({
    tv: ({ map, bodies }, { startsAt, finishAt, endsAt, t }) => ({ startsAt, endsAt, runMs: finishAt - startsAt, t, course: map, flyers: bodies }),
  });
