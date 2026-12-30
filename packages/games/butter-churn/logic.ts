import { z } from 'zod';
import { defineGame } from '@tapup/engine/game-sdk';

const READY_MS = 3_000;
/** How long everyone churns. */
export const CHURN_MS = 20_000;
/** After the bell the server still takes what slow links were carrying, then weighs the butter. */
const WEIGH_MS = 1_500;
/** Phones send their churning in small batches, so a slow link costs nothing. */
export const MAX_BATCH = 60;
/** More than the hardest shake makes; anything beyond this rate is not counted. */
const MAX_GRAMS_PER_S = 34;

interface State {
  startsAt: number;
  endsAt: number;
  /** Grams of butter by player id. */
  butter: Record<string, number>;
}

export const butterChurn = defineGame({
  id: 'butter-churn',
  name: 'Butter Churn',
  blurb: 'Shake your phone as hard as you can. Most butter wins.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.object({ grams: z.number().int().min(1).max(MAX_BATCH) }),

  init(ctx, players): State {
    const startsAt = ctx.now() + READY_MS;
    ctx.setTimer('weigh', READY_MS + CHURN_MS + WEIGH_MS);
    return {
      startsAt,
      endsAt: startsAt + CHURN_MS,
      butter: Object.fromEntries(players.map((p) => [p.id, 0])),
    };
  },

  onInput(s, ctx, playerId, input) {
    const had = s.butter[playerId];
    // A batch that arrives after the bell was churned before it: phones stop counting at `endsAt`.
    const elapsed = Math.min(ctx.now(), s.endsAt) - s.startsAt;
    if (elapsed < 0 || had === undefined) return;
    const hardestPossible = Math.floor((elapsed / 1000) * MAX_GRAMS_PER_S) + MAX_BATCH;
    s.butter[playerId] = Math.max(had, Math.min(hardestPossible, had + input.grams));
  },

  onTimer(s, ctx, name) {
    if (name === 'weigh') ctx.end(s.butter);
  },

  onLeave(s, _ctx, playerId) {
    delete s.butter[playerId];
  },

  tvView: (s) => ({ startsAt: s.startsAt, endsAt: s.endsAt, butter: s.butter }),
  padView: (s, playerId) => ({
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    grams: s.butter[playerId] ?? 0,
    best: Math.max(0, ...Object.values(s.butter)),
  }),
});
