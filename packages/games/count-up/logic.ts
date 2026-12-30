import { z } from 'zod';
import { defineGame } from '@tapup/engine/game-sdk';

const READY_MS = 3_000;
const PLAY_MS = 15_000;
/** Phones send taps in small batches so a slow link costs nothing. */
const MAX_BATCH = 12;

interface State {
  startsAt: number;
  endsAt: number;
  taps: Record<string, number>;
}

export const countUp = defineGame({
  id: 'count-up',
  name: 'Count Up',
  blurb: 'Tap as fast as you can. Most taps wins.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.object({ taps: z.number().int().min(1).max(MAX_BATCH) }),

  init(ctx, players): State {
    const startsAt = ctx.now() + READY_MS;
    return {
      startsAt,
      endsAt: ctx.setTimer('end', READY_MS + PLAY_MS),
      taps: Object.fromEntries(players.map((p) => [p.id, 0])),
    };
  },

  onInput(s, ctx, playerId, input) {
    if (ctx.now() < s.startsAt || !(playerId in s.taps)) return;
    s.taps[playerId]! += input.taps;
  },

  onTimer(s, ctx, name) {
    if (name === 'end') ctx.end(s.taps);
  },

  onLeave(s, _ctx, playerId) {
    delete s.taps[playerId];
  },

  tvView: (s) => ({ startsAt: s.startsAt, endsAt: s.endsAt, taps: s.taps }),
  padView: (s, playerId) => ({ startsAt: s.startsAt, endsAt: s.endsAt, taps: s.taps[playerId] ?? 0 }),
});
