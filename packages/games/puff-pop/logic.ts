import { z } from 'zod';
import { defineGame } from '@tapup/engine/game-sdk';

/** Long enough to answer the phone's microphone question before the first balloon. */
export const READY_MS = 5_000;
/** How long everyone blows. */
export const BLOW_MS = 25_000;
/** After the bell the server still takes what slow links were carrying, then counts the balloons. */
const COUNT_MS = 1_500;
/** Phones send their breath in small batches, so a slow link costs nothing. */
export const MAX_BATCH = 40;
/** More than the hardest blow makes; anything beyond this rate is not counted. */
const MAX_AIR_PER_S = 80;
/** Air the smallest and the largest balloon hold. A full breath gives about 60 a second. */
const SMALLEST = 90;
const LARGEST = 170;
/** More balloons than anyone can pop in a round. */
const BALLOONS = 48;

export interface Lungs {
  /** Balloons popped. */
  popped: number;
  /** Air in the balloon being blown now. */
  air: number;
}

/** Blows `air` into the balloon, popping it and starting the next one each time it is full. */
export function puff(lungs: Lungs, air: number, sizes: readonly number[]): Lungs {
  let { popped } = lungs;
  let inside = lungs.air + air;
  while (popped < sizes.length && inside >= sizes[popped]!) inside -= sizes[popped++]!;
  return { popped, air: inside };
}

interface State {
  startsAt: number;
  endsAt: number;
  /** How much air each balloon takes, in order. Everyone gets the same ones. */
  sizes: number[];
  lungs: Record<string, Lungs & { /** All the air this player's phone has sent. */ heard: number; /** All of it that counted. */ blown: number }>;
}

export const puffPop = defineGame({
  id: 'puff-pop',
  name: 'Puff Pop',
  blurb: 'Blow into your phone to pop balloons. Most pops wins.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.object({ air: z.number().int().min(1).max(MAX_BATCH) }),

  init(ctx, players): State {
    const startsAt = ctx.now() + READY_MS;
    ctx.setTimer('count', READY_MS + BLOW_MS + COUNT_MS);
    return {
      startsAt,
      endsAt: startsAt + BLOW_MS,
      // The first one is small, so everybody sees a pop early.
      sizes: Array.from({ length: BALLOONS }, (_, i) => (i === 0 ? SMALLEST : Math.round(SMALLEST + ctx.rng() * (LARGEST - SMALLEST)))),
      lungs: Object.fromEntries(players.map((p) => [p.id, { popped: 0, air: 0, heard: 0, blown: 0 }])),
    };
  },

  onInput(s, ctx, playerId, input) {
    const lungs = s.lungs[playerId];
    // A batch that arrives after the bell was blown before it: phones stop listening at `endsAt`.
    const elapsed = Math.min(ctx.now(), s.endsAt) - s.startsAt;
    if (elapsed < 0 || !lungs) return;
    lungs.heard += input.air;
    const hardestPossible = Math.floor((elapsed / 1000) * MAX_AIR_PER_S) + MAX_BATCH;
    const air = Math.max(0, Math.min(input.air, hardestPossible - lungs.blown));
    lungs.blown += air;
    Object.assign(lungs, puff(lungs, air, s.sizes));
  },

  onTimer(s, ctx, name) {
    if (name === 'count') ctx.end(Object.fromEntries(Object.entries(s.lungs).map(([id, lungs]) => [id, lungs.popped])));
  },

  onLeave(s, _ctx, playerId) {
    delete s.lungs[playerId];
  },

  tvView: (s) => ({
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    balloons: Object.fromEntries(
      Object.entries(s.lungs).map(([id, { popped, air }]) => [id, { popped, full: air / (s.sizes[popped] ?? LARGEST) }]),
    ),
  }),
  padView: (s, playerId) => {
    const lungs = s.lungs[playerId];
    return {
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      sizes: s.sizes,
      popped: lungs?.popped ?? 0,
      air: lungs?.air ?? 0,
      heard: lungs?.heard ?? 0,
    };
  },
});
