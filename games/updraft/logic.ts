import { z } from 'zod';
import { defineGame } from '../../shared/game-sdk';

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
const TICK_MS = 100;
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
  /** Phone clock of the newest hold change applied; older ones arriving late are dropped. */
  heldAt: number;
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

interface State {
  startsAt: number;
  endsAt: number;
  /** Take-off ms simulated so far; a multiple of STEP_MS. */
  t: number;
  /** Gates and stars in flying order. */
  course: Mark[];
  flyers: Record<string, Flyer>;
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

/** Brings every plane up to the server clock. */
function fly(s: State, now: number): void {
  const until = Math.min(now - s.startsAt, RUN_MS + PHOTO_MS);
  while (s.t + STEP_MS <= until) {
    for (const f of Object.values(s.flyers)) stepFlyer(f, s.course, s.t);
    s.t += STEP_MS;
  }
}

export const updraft = defineGame({
  id: 'updraft',
  name: 'Updraft',
  blurb: 'Hold to climb, let go to sink. Thread the gates and catch the stars.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.object({ hold: z.boolean(), at: z.number().int().nonnegative() }),

  init(ctx, players): State {
    const startsAt = ctx.now() + READY_MS;
    ctx.setTimer('tick', READY_MS + TICK_MS);
    const leadMs = Math.min(MAX_LEAD_MS, LINE_MS / Math.max(1, players.length - 1));
    return {
      startsAt,
      endsAt: ctx.setTimer('end', READY_MS + RUN_MS + PHOTO_MS),
      t: 0,
      course: buildCourse(ctx.rng),
      flyers: Object.fromEntries(
        players.map((p, i): [string, Flyer] => [
          p.id,
          { y: 0.5, v: 0, hold: false, heldAt: -1, lead: Math.round((players.length - 1 - i) * leadMs), score: 0, streak: 0, next: 0, bumps: 0, bumpedAt: -1 },
        ]),
      ),
    };
  },

  onInput(s, ctx, playerId, input) {
    const f = s.flyers[playerId];
    // The SSE fallback posts each input on its own request, so a press can overtake its release.
    if (!f || input.at <= f.heldAt) return;
    fly(s, ctx.now());
    f.heldAt = input.at;
    f.hold = input.hold;
  },

  onTimer(s, ctx, name) {
    fly(s, ctx.now());
    if (name === 'tick') ctx.setTimer('tick', TICK_MS);
    else if (name === 'end') ctx.end(Object.fromEntries(Object.entries(s.flyers).map(([id, f]) => [id, f.score])));
  },

  onConnection(s, ctx, playerId, connected) {
    const f = s.flyers[playerId];
    // A phone that is gone can never send the release.
    if (!f || connected) return;
    fly(s, ctx.now());
    f.hold = false;
  },

  onLeave(s, _ctx, playerId) {
    delete s.flyers[playerId];
  },

  tvView: (s) => ({ startsAt: s.startsAt, endsAt: s.endsAt, runMs: RUN_MS, t: s.t, course: s.course, flyers: s.flyers }),
  padView: (s, playerId) => {
    const f = s.flyers[playerId];
    return {
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      finishAt: s.startsAt + RUN_MS,
      hold: f?.hold ?? false,
      score: f?.score ?? 0,
      streak: f?.streak ?? 0,
      bumps: f?.bumps ?? 0,
    };
  },
});
