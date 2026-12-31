import { game, tap, type World } from '@tapup/engine';
import { AS_WRITTEN, INSTRUMENTS, SONGS, buildChart, type Arrangement, type Chart, type Cue } from './song';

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
const LATE_MS = GRACE_MS + CLOCK_SLACK_MS;
const SWEEP_MS = 500;
/** How long after a cue a tap on it can still arrive and count. */
const CLOSE_MS = OK_MS + LATE_MS;
export const ENCORE_MS = 6_000;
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

/** The open cue a tap at `at` ms into the song is for: the nearest one it can still be graded on. */
export function cueFor(cues: Cue[], grades: string, at: number): number | undefined {
  let best: number | undefined;
  cues.forEach((cue, i) => {
    if (grades[i] === '.' && gradeOf(at - cue.t) && (best === undefined || Math.abs(at - cue.t) < Math.abs(at - cues[best]!.t))) best = i;
  });
  return best;
}

/** The stage the TV draws. On the dark one the cues go out halfway down, and the band plays on by ear. */
export type Stage = 'dusk' | 'headline' | 'dark';

interface Night {
  stage: Stage;
  arrangement: Arrangement;
}

export const LEVELS: { id: string; name: string; is: Night }[] = [
  { id: 'open-mic', name: 'Open Mic', is: { stage: 'dusk', arrangement: AS_WRITTEN } },
  { id: 'headliner', name: 'Headliner', is: { stage: 'headline', arrangement: { tempo: 1.15, busier: true } } },
  { id: 'lights-out', name: 'Lights Out', is: { stage: 'dark', arrangement: AS_WRITTEN } },
];

/**
 * What the band plays. The chart is written for this line-up, so a player who leaves keeps their slot in it.
 * A gig saved before there were levels has no `stage` or `arrangement`: it is on the first.
 */
interface Gig extends Partial<Night> {
  song: number;
  /** By slot, each an index into `INSTRUMENTS`. */
  instruments: number[];
}

interface Musician {
  slot: number;
  grades: string;
  /** Each stray tap, as the index of the player's next cue when it landed. */
  strays: number[];
}

/** The chart is a pure function of the song and the line-up; one copy per game in play. */
const charts = new WeakMap<Gig, Chart>();
const chartOf = (gig: Gig): Chart => {
  let chart = charts.get(gig);
  if (!chart) charts.set(gig, (chart = buildChart(gig.song, gig.instruments, gig.arrangement)));
  return chart;
};

const setGrade = (musician: Musician, i: number, grade: Grade): void => {
  musician.grades = musician.grades.slice(0, i) + grade + musician.grades.slice(i + 1);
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

const scoreFor = ({ grades, strays }: Musician) => scoreOf(grades, strays.length);

/** How well the band as a whole is doing right now, 0 to 1: the share of everybody's last few cues that were hit. */
function hype({ bodies }: World<Gig, Musician>): number {
  const recent = Object.values(bodies).flatMap(({ grades }) => [...grades.replace(/\./g, '').slice(-6)]);
  const hit = recent.reduce((sum, grade) => sum + WORTH[grade as Grade], 0);
  return recent.length ? Math.round((hit / recent.length) * 100) / 100 : 0;
}

export const conductor = game({
  id: 'conductor',
  name: 'Conductor',
  blurb: 'Every phone is an instrument. Tap on your cue and play as one band.',
  players: [1, 8],
})
  .levels(LEVELS)
  .world<Gig, Musician>((night) => ({
    map(rng, players) {
      // Deal the instruments at random so a small band is not always keys and guitar.
      const deck = INSTRUMENTS.map((_, i) => i);
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [deck[i], deck[j]] = [deck[j]!, deck[i]!];
      }
      return { song: Math.floor(rng() * SONGS.length), instruments: deck.slice(0, players), ...night };
    },
    spawn: (slot, _count, gig) => ({ slot, grades: '.'.repeat(chartOf(gig).parts[slot]!.length), strays: [] }),
    physics: {
      stepMs: SWEEP_MS,
      viewMs: SWEEP_MS,
      /** Cues nobody can answer any more become misses. */
      step({ map, bodies }, t) {
        for (const musician of Object.values(bodies)) {
          chartOf(map).parts[musician.slot]!.forEach((cue, i) => {
            if (musician.grades[i] === '.' && cue.t < t + SWEEP_MS - CLOSE_MS) setGrade(musician, i, 'm');
          });
        }
      },
    },
  }))
  .round({
    readyMs: LEAD_IN_MS,
    playMs: (gig) => chartOf(gig).lengthMs + CLOSE_MS,
    outroMs: ENCORE_MS,
    lateMs: LATE_MS,
    score: scoreFor,
    over: ({ bodies }) => !Object.keys(bodies).length,
  })
  .control('play', tap('Tap on your cue'), (musician, _tapped, { map }, { t, madeAt }) => {
    // One this late has lost the time it was made.
    if (madeAt <= t - LATE_MS) return;
    const chart = chartOf(map);
    const cues = chart.parts[musician.slot]!;
    const i = cueFor(cues, musician.grades, madeAt);
    if (i !== undefined) setGrade(musician, i, gradeOf(madeAt - cues[i]!.t)!);
    // Only while there is music to be out of step with.
    else if (madeAt >= 0 && madeAt <= chart.lengthMs) musician.strays.push(cues.filter((cue) => cue.t <= madeAt).length);
  })
  .build({
    tv(world, { startsAt, finishAt, endsAt }, scores) {
      const { map, bodies } = world;
      const ids = Object.fromEntries(Object.entries(bodies).map(([id, { slot }]) => [slot, id]));
      return {
        song: map.song,
        arrangement: map.arrangement ?? AS_WRITTEN,
        stage: map.stage ?? 'dusk',
        startsAt,
        finishAt,
        endsAt,
        /** By slot. One whose player left has no `id`. */
        lineup: map.instruments.map((instrument, slot): { instrument: number; id?: string } => ({ instrument, id: ids[slot] })),
        grades: Object.fromEntries(Object.entries(bodies).map(([id, { grades }]) => [id, grades])),
        streak: Object.fromEntries(Object.entries(bodies).map(([id, { grades, strays }]) => [id, streaksOf(grades, strays).streak])),
        scores,
        hype: hype(world),
      };
    },
    /** Enough for the phone to build the same chart and judge its own taps at once. */
    scene: ({ slot, grades }, { map }, { startsAt }) => ({ ...map, slot, grades, startsAt }),
  });

export type TvView = ReturnType<typeof conductor.tvView>;
export type Part = Gig & Pick<Musician, 'slot' | 'grades'> & { startsAt: number };
