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
export const GATES = 18;
const FIRST_GATE_MS = 3_200;
const GATE_EVERY_MS = 2_400;
/** The finish line, this long after the last gate. */
export const RUN_MS = FIRST_GATE_MS + (GATES - 1) * GATE_EVERY_MS + 2_000;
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
}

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
export function buildCourse(rng: () => number): Mark[] {
  const course: Mark[] = [];
  let y = 0.5;
  for (let i = 0; i < GATES; i++) {
    const before = y;
    y = clamp(y + (rng() * 2 - 1) * 0.38, 0.24, 0.76);
    const at = FIRST_GATE_MS + i * GATE_EVERY_MS;
    const starY = clamp((before + y) / 2 + (rng() * 2 - 1) * 0.14, 0.12, 0.88);
    // No star before the first gate: the front plane meets it too soon after take-off to reach it.
    if (i > 0) course.push({ at: at - GATE_EVERY_MS / 2, y: starY, half: 0 });
    course.push({ at, y, half: 0.17 - 0.05 * (i / (GATES - 1)) });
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
    const off = Math.abs(f.y - mark.y);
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
  .world({
    map: buildCourse,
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
  })
  .round({ readyMs: READY_MS, playMs: RUN_MS, outroMs: PHOTO_MS, score: (flyer) => flyer.score })
  .control('climb', hold('Hold to climb', 'Let go to sink'), (flyer, held) => {
    flyer.hold = held;
  })
  .build({
    tv: ({ map, bodies }, { startsAt, endsAt, t }) => ({ startsAt, endsAt, runMs: RUN_MS, t, course: map, flyers: bodies }),
    phone: ({ score, streak }) => ({ big: String(score), note: streak > 1 ? `${streak} gates in a row!` : undefined }),
  });
