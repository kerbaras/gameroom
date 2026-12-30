import { blow, game } from '@tapup/engine';

/** Long enough to answer the phone's microphone question before the first balloon. */
export const READY_MS = 5_000;
/** How long everyone blows. */
export const BLOW_MS = 25_000;
/** After the bell the server still takes what slow links were carrying, then counts the balloons. */
const COUNT_MS = 1_500;
/** Air the smallest and the largest balloon hold. A full breath gives about 60 a second. */
export const SMALLEST = 90;
const LARGEST = 170;
/** More balloons than anyone can pop in a round. */
const BALLOONS = 48;

export interface Lungs {
  /** Balloons popped. */
  popped: number;
  /** Air in the balloon being blown now. */
  air: number;
  /** How full that balloon is, 0 to 1. */
  full: number;
}

/** Blows `air` into the balloon, popping it and starting the next one each time it is full. */
export function puff(lungs: Lungs, air: number, sizes: readonly number[]): void {
  lungs.air += air;
  while (lungs.popped < sizes.length && lungs.air >= sizes[lungs.popped]!) lungs.air -= sizes[lungs.popped++]!;
  lungs.full = lungs.air / (sizes[lungs.popped] ?? LARGEST);
}

export const puffPop = game({
  id: 'puff-pop',
  name: 'Puff Pop',
  blurb: 'Blow into your phone to pop balloons. Most pops wins.',
  players: [2, 8],
})
  .world({
    // How much air each balloon takes, in order, the same for everyone. The first is small, so everybody sees a pop early.
    map: (rng) => Array.from({ length: BALLOONS }, (_, i) => (i === 0 ? SMALLEST : Math.round(SMALLEST + rng() * (LARGEST - SMALLEST)))),
    spawn: (): Lungs => ({ popped: 0, air: 0, full: 0 }),
  })
  .round({ readyMs: READY_MS, playMs: BLOW_MS, outroMs: COUNT_MS, score: ({ popped }) => popped })
  .control(
    'blow',
    blow('Blow into your phone!', { tap: 'Tap fast to pump it up!', full: 60, perTap: 5, perSecond: 80 }),
    (lungs, air, { map }) => puff(lungs, air, map),
  )
  .build({
    tv: ({ bodies }, { startsAt, finishAt }) => ({
      startsAt,
      endsAt: finishAt,
      balloons: Object.fromEntries(Object.entries(bodies).map(([id, { popped, full }]) => [id, { popped, full }])),
    }),
    // The pops are counted on the TV; the phone only shows how full the balloon in hand is.
    phone: ({ full }) => ({ fill: full }),
  });
