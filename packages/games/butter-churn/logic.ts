import { game, shake } from '@tapup/engine';

const READY_MS = 3_000;
/** How long everyone churns. */
export const CHURN_MS = 20_000;
/** After the bell the server still takes what slow links were carrying, then weighs the butter. */
const WEIGH_MS = 1_500;
/** Then no more butter counts, and the winner cheers. */
const CHEER_MS = 1_500;

/** Nobody left to beat: the round is over, and the butter as it was. */
const alone = ({ bodies }: { bodies: Record<string, unknown> }) => Object.keys(bodies).length < 2;

export const butterChurn = game({
  id: 'butter-churn',
  name: 'Butter Churn',
  blurb: 'Shake your phone as hard as you can. Most butter wins.',
  players: [2, 8],
})
  .world({ spawn: () => ({ grams: 0 }) })
  .round({
    readyMs: READY_MS,
    playMs: CHURN_MS,
    outroMs: WEIGH_MS + CHEER_MS,
    score: ({ grams }) => grams,
    over: alone,
  })
  .control('churn', shake('Shake!', { swipe: 'Swipe fast!', perSecond: 34, shows: { unit: 'g' } }), (churn, grams, world, { t }) => {
    if (t < CHURN_MS + WEIGH_MS && !alone(world)) churn.grams += grams;
  })
  .build({
    tv: ({ bodies }, { startsAt, finishAt }) => ({
      startsAt,
      endsAt: finishAt,
      weighedAt: finishAt + WEIGH_MS,
      butter: Object.fromEntries(Object.entries(bodies).map(([id, { grams }]) => [id, grams])),
    }),
  });
