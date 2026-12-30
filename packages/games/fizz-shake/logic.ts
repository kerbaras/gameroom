import { game, shake } from '@tapup/engine';

const READY_MS = 3_000;
/** How long everyone shakes. */
export const SHAKE_MS = 25_000;
/** After the bell the server still takes what slow links were carrying, then counts the pops. */
const SETTLE_MS = 1_500;
/** Fizz it takes to pop one bottle. */
export const BOTTLE_FIZZ = 40;

/** Bottles popped with this much fizz. */
export const popsOf = (fizz: number) => Math.floor(fizz / BOTTLE_FIZZ);
/** How close the bottle in hand is to popping, 0 to 1. */
export const pressureOf = (fizz: number) => (fizz % BOTTLE_FIZZ) / BOTTLE_FIZZ;

export const fizzShake = game({
  id: 'fizz-shake',
  name: 'Fizz Shake',
  blurb: 'Shake your phone until the soda pops. Most bottles popped wins.',
  players: [2, 8],
})
  // All the fizz each player has made. It only grows, so a late or repeated view never un-pops a bottle.
  .world({ spawn: () => ({ fizz: 0 }) })
  .round({ readyMs: READY_MS, playMs: SHAKE_MS, outroMs: SETTLE_MS, score: ({ fizz }) => popsOf(fizz) })
  .control('shake', shake('Shake!', { swipe: 'Swipe fast!', perSecond: 34, shows: { full: BOTTLE_FIZZ } }), (soda, fizz) => {
    soda.fizz += fizz;
  })
  .build({
    tv: ({ bodies }, { startsAt, finishAt }) => ({
      startsAt,
      endsAt: finishAt,
      fizz: Object.fromEntries(Object.entries(bodies).map(([id, { fizz }]) => [id, fizz])),
    }),
  });
