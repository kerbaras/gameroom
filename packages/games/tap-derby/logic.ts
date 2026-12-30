import { z } from 'zod';
import { defineGame } from '@tapup/engine/game-sdk';

const READY_MS = 3_000;
/** Taps from the gate to the finish line. */
export const GOAL = 100;
/** Once a horse is home the rest have this long to finish. */
const STRAGGLER_MS = 8_000;
/** The race is called here even if nobody finished. */
const MAX_RACE_MS = 45_000;
/** Lets the TV show the last horse crossing the line before the results. */
const PHOTO_MS = 2_000;
/** Phones send taps in small batches so a slow link costs nothing. */
const MAX_BATCH = 12;
/** Faster than any thumb; taps beyond this rate are not counted. */
const MAX_TAPS_PER_S = 20;

interface State {
  startsAt: number;
  endsAt: number;
  taps: Record<string, number>;
  /** Player ids in the order they crossed the line. */
  finished: string[];
}

function closeIfAllHome(s: State, ctx: { setTimer(name: string, ms: number): number }): void {
  if (s.finished.length > 0 && s.finished.length === Object.keys(s.taps).length) {
    s.endsAt = ctx.setTimer('end', PHOTO_MS);
  }
}

/** Finishers by crossing order, then the rest by distance; equal distances share a place. */
export function placings(taps: Record<string, number>, finished: string[]): Record<string, number> {
  const place: Record<string, number> = {};
  finished.forEach((id, i) => (place[id] = i + 1));
  const rest = Object.keys(taps).filter((id) => !(id in place));
  for (const id of rest) {
    place[id] = finished.length + 1 + rest.filter((other) => taps[other]! > taps[id]!).length;
  }
  return place;
}

export const tapDerby = defineGame({
  id: 'tap-derby',
  name: 'Tap Derby',
  blurb: 'Mash to gallop. First horse across the line wins.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.object({ taps: z.number().int().min(1).max(MAX_BATCH) }),

  init(ctx, players): State {
    const startsAt = ctx.now() + READY_MS;
    return {
      startsAt,
      endsAt: ctx.setTimer('end', READY_MS + MAX_RACE_MS),
      taps: Object.fromEntries(players.map((p) => [p.id, 0])),
      finished: [],
    };
  },

  onInput(s, ctx, playerId, input) {
    const elapsed = ctx.now() - s.startsAt;
    const had = s.taps[playerId];
    if (elapsed < 0 || had === undefined || had >= GOAL) return;
    const humanLimit = Math.floor((elapsed / 1000) * MAX_TAPS_PER_S) + MAX_BATCH;
    const now = Math.min(GOAL, humanLimit, had + input.taps);
    if (now <= had) return;
    s.taps[playerId] = now;
    if (now < GOAL) return;
    s.finished.push(playerId);
    if (s.finished.length === 1) s.endsAt = ctx.setTimer('end', STRAGGLER_MS);
    closeIfAllHome(s, ctx);
  },

  onTimer(s, ctx, name) {
    if (name !== 'end') return;
    const place = placings(s.taps, s.finished);
    const racers = Object.keys(s.taps).length;
    ctx.end(Object.fromEntries(Object.entries(place).map(([id, p]) => [id, racers + 1 - p])));
  },

  onLeave(s, ctx, playerId) {
    if (s.finished.includes(playerId)) return;
    delete s.taps[playerId];
    closeIfAllHome(s, ctx);
  },

  tvView: (s) => ({ startsAt: s.startsAt, endsAt: s.endsAt, goal: GOAL, taps: s.taps, finished: s.finished }),
  padView: (s, playerId) => ({
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    goal: GOAL,
    taps: s.taps[playerId] ?? 0,
    place: s.finished.indexOf(playerId) + 1,
    leader: Math.max(0, ...Object.values(s.taps)),
  }),
});
