import { game, mash, type EngineCtx } from '@tapup/engine';

const READY_MS = 3_000;
/** Taps from the gate to the finish line. */
export const GOAL = 100;
/** Once a horse is home the rest have this long to finish. */
const STRAGGLER_MS = 8_000;
/** The race is called here even if nobody finished. */
const MAX_RACE_MS = 45_000;
/** Lets the TV show the last horse crossing the line before the results. */
const PHOTO_MS = 2_000;
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

export interface Horse {
  taps: number;
  /** 1-based finishing place, 0 while still running. */
  place: number;
  /** True while the rider's phone is gone; a tap from it clears this. */
  away?: boolean;
}
type Field = Record<string, Horse>;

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

export const tapDerby = game({
  id: 'tap-derby',
  name: 'Tap Derby',
  blurb: 'Mash to gallop. First horse across the line wins.',
  players: [2, 8],
})
  .world({
    // A phone that is already gone when the race starts is not waited for either.
    spawn: (_index, _count, _map, _before, { connected }): Horse => ({ taps: 0, place: 0, ...(connected ? {} : { away: true }) }),
    away(horse) {
      horse.away = true;
    },
    leave({ bodies }, id, ctx) {
      // A horse that is home keeps its place on the podium.
      if (!bodies[id] || bodies[id].place) return;
      delete bodies[id];
      closeIfAllHome(bodies, ctx);
    },
  })
  .round({
    readyMs: READY_MS,
    playMs: MAX_RACE_MS,
    outroMs: 0,
    // A race nobody rode has no winner.
    score: (horse, { bodies }) =>
      Object.values(bodies).some(({ taps }) => taps > 0) ? Object.keys(bodies).length + 1 - placeOf(horse, bodies) : 0,
    // A rider who leaves before the line did not place; a horse that is home stays in the race and keeps its place.
    kept: () => 0,
  })
  .control('gallop', mash('Tap to gallop', { perSecond: 20, orShake: true }), (horse, taps, { bodies }, ctx) => {
    if (horse.place) return;
    delete horse.away;
    horse.taps = Math.min(GOAL, horse.taps + taps);
    if (horse.taps < GOAL) return;
    horse.place = homeOf(bodies).length + 1;
    if (horse.place === 1) ctx.finishIn(STRAGGLER_MS);
    closeIfAllHome(bodies, ctx);
  })
  .build({
    tv: ({ bodies }, { startsAt, finishAt }) => ({
      startsAt,
      endsAt: finishAt,
      goal: GOAL,
      taps: Object.fromEntries(Object.entries(bodies).map(([id, { taps }]) => [id, taps])),
      finished: Object.entries(bodies)
        .filter(([, { place }]) => place > 0)
        .sort(([, a], [, b]) => a.place - b.place)
        .map(([id]) => id),
    }),
    phone: ({ place }) => (place ? { big: ORDINALS[place - 1], note: 'You made it home!', done: true } : {}),
  });
