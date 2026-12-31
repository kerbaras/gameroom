import { game, mash, type EngineCtx } from '@tapup/engine';

const READY_MS = 3_000;
/** Taps from the gate to the finish line of the Derby. */
export const GOAL = 100;
/** Lets the TV show the last horse crossing the line before the results. */
const PHOTO_MS = 2_000;
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

/** What a level sets: how far the race is, how often it is run, and what stands in the way. */
export interface Course {
  /** The scenery on the TV. */
  look: 'derby' | 'beach' | 'night';
  /** Taps from the gate to the finish line. */
  goal: number;
  /** Races in the match; the points of all of them add up. */
  heats: number;
  /** Once a horse is home the rest have this long to finish. */
  stragglerMs: number;
  /** The race is called here even if nobody finished. */
  maxMs: number;
  /** Where each fence's take-off line is, in taps from the gate. */
  fences: number[];
}

const DERBY: Course = { look: 'derby', goal: GOAL, heats: 1, stragglerMs: 8_000, maxMs: 45_000, fences: [] };

export const LEVELS: Array<{ id: string; name: string; is: Course }> = [
  { id: 'derby', name: 'Derby', is: DERBY },
  { id: 'sprint', name: 'Sprint', is: { ...DERBY, look: 'beach', goal: 40, heats: 3, stragglerMs: 4_000, maxMs: 20_000 } },
  { id: 'steeplechase', name: 'Steeplechase', is: { ...DERBY, look: 'night', goal: 130, fences: [18, 48, 72, 104] } },
];

/** A horse at a take-off line jumps by itself, and lands this many taps further on. */
export const LEAP = 16;
export const LEAP_MS = 1_500;
/** Taps made this soon after take-off are from a hand still coming to rest, and ones this close to the landing from a rider off again. */
export const LET_GO_MS = 650;
export const REMOUNT_MS = 200;
/** A phone sends its taps in batches, dated when they are sent: up to this long after they were made. */
export const BATCH_MS = 150;
/** How long a horse that hit the fence is down. */
export const DOWN_MS = 1_800;
/** How often the jumps are looked at. */
const STEP_MS = 50;

/** A jump under way, in ms since the start. */
export interface Leap {
  at: number;
  until: number;
  /** The rider would not let go, and the horse hit the fence. */
  down?: true;
}

export interface Horse {
  taps: number;
  /** 1-based finishing place, 0 while still running. */
  place: number;
  /** True while the rider's phone is gone; a tap from it clears this. */
  away?: boolean;
  leap?: Leap;
  /** When its last jump ended. */
  landed?: number;
}
type Field = Record<string, Horse>;
/** The course being run; a race saved before there were levels has none, and is the Derby. */
type Track = (Course & { heat: number }) | undefined;

const homeOf = (horses: Field) => Object.values(horses).filter(({ place }) => place > 0);

/** Ends the race once nobody who could still ride is short of the line: a rider whose phone is gone is not waited for. */
function closeIfAllHome(horses: Field, ctx: EngineCtx): void {
  const riding = Object.values(horses).filter(({ place, away }) => !place && !away);
  if (homeOf(horses).length > 0 && riding.length === 0) ctx.finishIn(PHOTO_MS);
}

/** A finisher's place, or for the rest their place by distance behind them; equal distances share a place. */
export function placeOf(horse: Horse, horses: Field): number {
  if (horse.place) return horse.place;
  const rest = Object.values(horses).filter(({ place }) => !place);
  return homeOf(horses).length + 1 + rest.filter(({ taps }) => taps > horse.taps).length;
}

/** A point for each horse a race's horse beat, and one for riding. A race nobody rode has no winner. */
const pointsOf = (horse: Horse, horses: Field) =>
  Object.values(horses).some(({ taps }) => taps > 0) ? Object.keys(horses).length + 1 - placeOf(horse, horses) : 0;

/** Lands every horse whose jump is over by `t`. */
function land(horses: Field, t: number): void {
  for (const horse of Object.values(horses)) {
    if (!horse.leap || t < horse.leap.until) continue;
    horse.taps += LEAP;
    horse.landed = horse.leap.until;
    delete horse.leap;
  }
}

/** A tap with the horse in the air: from a rider who has not let go, it takes the fence down and the horse with it. */
function meddle(leap: Leap, { t, madeAt }: EngineCtx): void {
  if (leap.down || madeAt < leap.at + LET_GO_MS + BATCH_MS || madeAt >= leap.until - REMOUNT_MS) return;
  leap.down = true;
  leap.until = t + DOWN_MS;
}

export const tapDerby = game({
  id: 'tap-derby',
  name: 'Tap Derby',
  blurb: 'Mash to gallop. First horse across the line wins.',
  players: [2, 8],
})
  .levels(LEVELS)
  .world<Track, Horse>((course) => ({
    map: (_rng, _players, heat) => ({ ...course, heat }),
    // A phone that is already gone when the race starts is not waited for either.
    spawn: (_index, _count, _track, before, { connected }) => ({
      taps: 0,
      place: 0,
      ...((before ? before.away : !connected) ? { away: true } : {}),
    }),
    away(horse) {
      horse.away = true;
    },
    leave({ bodies }, id, ctx) {
      // A horse that is home keeps its place on the podium.
      if (!bodies[id] || bodies[id].place) return;
      delete bodies[id];
      closeIfAllHome(bodies, ctx);
    },
    physics: course.fences.length ? { stepMs: STEP_MS, step: ({ bodies }, t) => land(bodies, t + STEP_MS) } : undefined,
  }))
  .round(({ heats, maxMs }) => ({
    count: heats,
    readyMs: READY_MS,
    playMs: maxMs,
    outroMs: 0,
    score: (horse, { bodies }) => pointsOf(horse, bodies),
    // A rider who leaves before the line did not place; a horse that is home stays in the race and keeps its place. It is
    // out of the dashes to come, so what it won in this one is kept now.
    kept: (horse, { bodies }) => (heats > 1 && horse.place ? pointsOf(horse, bodies) : 0),
    decided({ map, bodies }, scores) {
      const [best = 0, second = 0] = Object.values(scores).sort((a, b) => b - a);
      // The most a rider can make up in one race is to win it with the leader last.
      return best - second > (heats - map!.heat) * (Object.keys(bodies).length - 1);
    },
  }))
  .control('gallop', mash('Tap to gallop', { perSecond: 20, orShake: true }), (horse, taps, { map: track = { ...DERBY, heat: 1 }, bodies }, ctx) => {
    if (horse.place) return;
    delete horse.away;
    if (horse.leap) return meddle(horse.leap, ctx);
    // Made in the air and here only after the landing: a slow link carries nobody forward.
    if (horse.landed !== undefined && ctx.madeAt < horse.landed - REMOUNT_MS) return;
    const { goal, fences, stragglerMs } = track;
    const line = fences.find((at) => at > horse.taps) ?? goal;
    horse.taps = Math.min(line, horse.taps + taps);
    if (horse.taps < line) return;
    if (line < goal) {
      horse.leap = { at: ctx.t, until: ctx.t + LEAP_MS };
      return;
    }
    horse.place = homeOf(bodies).length + 1;
    if (horse.place === 1) ctx.finishIn(stragglerMs);
    closeIfAllHome(bodies, ctx);
  })
  .build({
    tv: ({ map: track = { ...DERBY, heat: 1 }, bodies }, { startsAt, finishAt }, scores) => ({
      startsAt,
      endsAt: finishAt,
      goal: track.goal,
      taps: Object.fromEntries(Object.entries(bodies).map(([id, { taps }]) => [id, taps])),
      finished: Object.entries(bodies)
        .filter(([, { place }]) => place > 0)
        .sort(([, a], [, b]) => a.place - b.place)
        .map(([id]) => id),
      look: track.look,
      fences: track.fences,
      leaps: Object.fromEntries(Object.entries(bodies).flatMap(([id, { leap }]) => (leap ? [[id, leap]] : []))),
      heat: track.heat,
      heats: track.heats,
      /** What each rider won in the races before this one. */
      points: Object.fromEntries(Object.entries(bodies).map(([id, horse]) => [id, scores[id]! - pointsOf(horse, bodies)])),
    }),
    phone: ({ place }) => (place ? { big: ORDINALS[place - 1], note: 'You made it home!', done: true } : {}),
  });
