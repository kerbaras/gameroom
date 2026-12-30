import { game, mash } from '@tapup/engine';

/** More taps than a hand of fingers makes in a second: a phone that sends more is not counting touches. */
export const TAPS_A_SECOND = 30;
const READY_MS = 3_000;
const PLAY_MS = 15_000;
/** Time for the taps made just before the finish to arrive: a phone sends them in batches, over a link that can be slow. */
const LAST_TAPS_MS = 1_000;

export const countUp = game({
  id: 'count-up',
  name: 'Count Up',
  blurb: 'Tap as fast as you can. Most taps wins.',
  players: [2, 8],
})
  .world({ spawn: () => ({ taps: 0 }) })
  .round({ readyMs: READY_MS, playMs: PLAY_MS, outroMs: LAST_TAPS_MS, score: ({ taps }) => taps })
  .control('tap', mash('Tap anywhere, fast', { perSecond: TAPS_A_SECOND }), (runner, taps) => {
    runner.taps += taps;
  })
  .build({
    tv: ({ bodies }, { startsAt, finishAt }) => ({
      startsAt,
      endsAt: finishAt,
      taps: Object.fromEntries(Object.entries(bodies).map(([id, { taps }]) => [id, taps])),
    }),
  });
