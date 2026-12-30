import { z } from 'zod';
import { defineGame } from '@tapup/engine/game-sdk';

const READY_MS = 3_000;
/** How long everyone shakes. */
export const SHAKE_MS = 25_000;
/** After the bell the server still takes what slow links were carrying, then counts the pops. */
const SETTLE_MS = 1_500;
/** Phones send their fizz in small batches, so a slow link costs nothing. */
export const MAX_BATCH = 60;
/** More than the hardest shake makes; anything beyond this rate is not counted. */
const MAX_FIZZ_PER_S = 34;
/** Fizz it takes to pop one bottle. */
export const BOTTLE_FIZZ = 40;

/** Bottles popped with this much fizz. */
export const popsOf = (fizz: number) => Math.floor(fizz / BOTTLE_FIZZ);
/** How close the bottle in hand is to popping, 0 to 1. */
export const pressureOf = (fizz: number) => (fizz % BOTTLE_FIZZ) / BOTTLE_FIZZ;

interface State {
  startsAt: number;
  endsAt: number;
  /** All the fizz each player has made, by player id. It only grows, so a late or repeated view never un-pops a bottle. */
  fizz: Record<string, number>;
}

export const fizzShake = defineGame({
  id: 'fizz-shake',
  name: 'Fizz Shake',
  blurb: 'Shake your phone until the soda pops. Most bottles popped wins.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.object({ fizz: z.number().int().min(1).max(MAX_BATCH) }),

  init(ctx, players): State {
    const startsAt = ctx.now() + READY_MS;
    ctx.setTimer('count', READY_MS + SHAKE_MS + SETTLE_MS);
    return {
      startsAt,
      endsAt: startsAt + SHAKE_MS,
      fizz: Object.fromEntries(players.map((p) => [p.id, 0])),
    };
  },

  onInput(s, ctx, playerId, input) {
    const had = s.fizz[playerId];
    // A batch that arrives after the bell was shaken before it: phones stop counting at `endsAt`.
    const elapsed = Math.min(ctx.now(), s.endsAt) - s.startsAt;
    if (elapsed < 0 || had === undefined) return;
    const hardestPossible = Math.floor((elapsed / 1000) * MAX_FIZZ_PER_S) + MAX_BATCH;
    s.fizz[playerId] = Math.max(had, Math.min(hardestPossible, had + input.fizz));
  },

  onTimer(s, ctx, name) {
    if (name === 'count') ctx.end(Object.fromEntries(Object.entries(s.fizz).map(([id, fizz]) => [id, popsOf(fizz)])));
  },

  onLeave(s, _ctx, playerId) {
    delete s.fizz[playerId];
  },

  tvView: (s) => ({ startsAt: s.startsAt, endsAt: s.endsAt, fizz: s.fizz }),
  padView: (s, playerId) => ({ startsAt: s.startsAt, endsAt: s.endsAt, fizz: s.fizz[playerId] ?? 0 }),
});
