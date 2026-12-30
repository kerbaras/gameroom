import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';
import { INSTRUMENTS, SONGS, buildChart, type Chart } from './song';

/** From the game starting to the first beat: the launch card, then a bar counted in. */
export const LEAD_IN_MS = 5_000;
/** How far from its cue a tap may land, by grade. A TV and a phone are never exactly in step, so these are roomy. */
export const PERFECT_MS = 70;
export const GOOD_MS = 140;
export const OK_MS = 230;
/** Extra time for a tap made in time to arrive over a slow link. */
export const GRACE_MS = 2_500;
/** How far a phone's idea of the server clock may be off. */
const CLOCK_SLACK_MS = 400;
const SWEEP_MS = 500;
/** How long after a cue a tap on it can still arrive and count. */
const CLOSE_MS = OK_MS + GRACE_MS + CLOCK_SLACK_MS;
const ENCORE_MS = 6_000;
/** A tap on no cue costs this much of a cue, so mashing does not pay. */
const STRAY_COST = 0.25;
export const MAX_SCORE = 1_000;

/** One letter per cue: perfect, good, ok, missed, or `.` while it is still open. */
export type Grade = 'p' | 'g' | 'o' | 'm';
const WORTH: Record<Grade, number> = { p: 1, g: 0.7, o: 0.4, m: 0 };

export const gradeOf = (offMs: number): Grade | null => {
  const off = Math.abs(offMs);
  return off <= PERFECT_MS ? 'p' : off <= GOOD_MS ? 'g' : off <= OK_MS ? 'o' : null;
};

interface Seat {
  id: string;
  /** Index into `INSTRUMENTS`. */
  instrument: number;
  gone: boolean;
}

interface State {
  song: number;
  /** Server time of the first beat. */
  startsAt: number;
  phase: 'play' | 'encore';
  /** When the results take over, once the song is done. */
  endsAt: number;
  /** Fixed at the start: the chart is written for this line-up, so a player who leaves keeps their slot. */
  lineup: Seat[];
  grades: Record<string, string>;
  /** Each stray tap, as the index of the player's next cue when it landed. */
  strays: Record<string, number[]>;
}

/** The chart is a pure function of the song and the line-up; one copy per game in play. */
const charts = new WeakMap<State, Chart>();
const chartOf = (s: State): Chart => {
  let chart = charts.get(s);
  if (!chart) charts.set(s, (chart = buildChart(s.song, s.lineup.map((seat) => seat.instrument))));
  return chart;
};

const setGrade = (s: State, id: string, i: number, grade: Grade): void => {
  const grades = s.grades[id]!;
  s.grades[id] = grades.slice(0, i) + grade + grades.slice(i + 1);
};

/**
 * Hits in a row, now and at best, read off the grades in cue order: taps arrive late and out of order, and a miss
 * is only known seconds after its cue, so a running count would join or drop the wrong hits.
 */
export function streaksOf(grades: string, strays: number[]): { streak: number; bestStreak: number } {
  let streak = 0;
  let bestStreak = 0;
  for (let i = 0; i <= grades.length; i++) {
    if (strays.includes(i)) streak = 0;
    const grade = grades[i];
    if (grade === 'm') streak = 0;
    else if (grade && grade !== '.') bestStreak = Math.max(bestStreak, ++streak);
  }
  return { streak, bestStreak };
}

/** 0 to 1000: the share of a player's own cues they hit, weighted by how cleanly, less their stray taps. */
export function scoreOf(grades: string, strays: number): number {
  let earned = -strays * STRAY_COST;
  for (const grade of grades) if (grade !== '.') earned += WORTH[grade as Grade];
  return grades.length ? Math.max(0, Math.round((MAX_SCORE * earned) / grades.length)) : 0;
}

const scores = (s: State): Record<string, number> =>
  Object.fromEntries(s.lineup.filter((seat) => !seat.gone).map((seat) => [seat.id, scoreOf(s.grades[seat.id]!, s.strays[seat.id]!.length)]));

/** Cues nobody can answer any more become misses. */
function sweep(s: State, ctx: Ctx, all = false): void {
  const chart = chartOf(s);
  const closed = ctx.now() - s.startsAt - CLOSE_MS;
  s.lineup.forEach((seat, slot) => {
    if (seat.gone) return;
    chart.parts[slot]!.forEach((cue, i) => {
      if (s.grades[seat.id]![i] === '.' && (all || cue.t < closed)) setGrade(s, seat.id, i, 'm');
    });
  });
}

/** How well the band as a whole is doing right now, 0 to 1: the share of everybody's last few cues that were hit. */
function hype(s: State): number {
  let hit = 0;
  let judged = 0;
  for (const seat of s.lineup) {
    if (seat.gone) continue;
    const recent = s.grades[seat.id]!.replace(/\./g, '').slice(-6);
    judged += recent.length;
    for (const grade of recent) hit += WORTH[grade as Grade];
  }
  return judged ? Math.round((hit / judged) * 100) / 100 : 0;
}

export const conductor = defineGame({
  id: 'conductor',
  name: 'Conductor',
  blurb: 'Every phone is an instrument. Tap on your cue and play as one band.',
  minPlayers: 1,
  maxPlayers: 8,
  input: z.union([
    /** A tap on cue `i` of the player's own part, `off` ms after it (negative is early), timed by the phone. */
    z.object({ i: z.number().int().min(0).max(999), off: z.number().int().min(-OK_MS).max(OK_MS) }),
    /** A tap with no cue near it. */
    z.object({ stray: z.literal(true) }),
  ]),

  init(ctx, players): State {
    // Deal the instruments at random so a small band is not always keys and guitar.
    const deck = INSTRUMENTS.map((_, i) => i);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(ctx.rng() * (i + 1));
      [deck[i], deck[j]] = [deck[j]!, deck[i]!];
    }
    const lineup = players.map((p, slot) => ({ id: p.id, instrument: deck[slot % deck.length]!, gone: false }));
    const song = Math.floor(ctx.rng() * SONGS.length);
    const ids = players.map((p) => p.id);
    const s: State = {
      song,
      startsAt: ctx.now() + LEAD_IN_MS,
      phase: 'play',
      endsAt: 0,
      lineup,
      grades: {},
      strays: Object.fromEntries(ids.map((id) => [id, []])),
    };
    const chart = chartOf(s);
    lineup.forEach((seat, slot) => (s.grades[seat.id] = '.'.repeat(chart.parts[slot]!.length)));
    ctx.setTimer('sweep', SWEEP_MS);
    ctx.setTimer('encore', LEAD_IN_MS + chart.lengthMs + CLOSE_MS + 1);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    const slot = s.lineup.findIndex((seat) => seat.id === playerId && !seat.gone);
    if (slot < 0 || s.phase !== 'play') return;
    const t = ctx.now() - s.startsAt;
    if ('stray' in input) {
      // Only while there is music to be out of step with.
      const chart = chartOf(s);
      if (t >= 0 && t <= chart.lengthMs) s.strays[playerId]!.push(chart.parts[slot]!.filter((cue) => cue.t <= t).length);
      return;
    }
    const cue = chartOf(s).parts[slot]![input.i];
    const grade = gradeOf(input.off);
    if (!cue || !grade || s.grades[playerId]![input.i] !== '.') return;
    // The phone timed the tap; the server only checks that the claim could be true: not before the tap can have
    // happened, and not after a slow link would have delivered it.
    const tappedAt = cue.t + input.off;
    if (t < tappedAt - CLOCK_SLACK_MS || t > tappedAt + GRACE_MS + CLOCK_SLACK_MS) return;
    setGrade(s, playerId, input.i, grade);
  },

  onTimer(s, ctx, name) {
    if (name === 'sweep') {
      sweep(s, ctx);
      if (s.phase === 'play') ctx.setTimer('sweep', SWEEP_MS);
    } else if (name === 'encore') {
      sweep(s, ctx, true);
      s.phase = 'encore';
      s.endsAt = ctx.setTimer('end', ENCORE_MS);
    } else if (name === 'end') {
      ctx.end(scores(s));
    }
  },

  onLeave(s, ctx, playerId) {
    const seat = s.lineup.find((seat) => seat.id === playerId);
    if (seat) seat.gone = true;
    if (s.lineup.every((seat) => seat.gone)) ctx.end({});
  },

  tvView: (s) => ({
    song: s.song,
    startsAt: s.startsAt,
    phase: s.phase,
    endsAt: s.endsAt,
    lineup: s.lineup,
    grades: s.grades,
    streak: Object.fromEntries(s.lineup.map((seat) => [seat.id, streaksOf(s.grades[seat.id]!, s.strays[seat.id]!).streak])),
    scores: scores(s),
    hype: hype(s),
  }),

  padView: (s, playerId) => ({
    song: s.song,
    startsAt: s.startsAt,
    phase: s.phase,
    /** Every slot's instrument: the phone builds the same chart from it and reads its own part. */
    instruments: s.lineup.map((seat) => seat.instrument),
    slot: s.lineup.findIndex((seat) => seat.id === playerId),
    grades: s.grades[playerId] ?? '',
    ...streaksOf(s.grades[playerId] ?? '', s.strays[playerId] ?? []),
    score: scoreOf(s.grades[playerId] ?? '', s.strays[playerId]?.length ?? 0),
  }),
});

export type TvView = ReturnType<typeof conductor.tvView>;
export type PadView = ReturnType<typeof conductor.padView>;
export type Input = z.infer<typeof conductor.input>;
