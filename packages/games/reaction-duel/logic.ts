import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';

export const ROUNDS = 5;
/** The light turns green a random time after the round starts, so nobody can count it in. */
const MIN_WAIT_MS = 2_500;
const MAX_WAIT_MS = 6_000;
/** A phone stops taking taps this long after green. */
export const WINDOW_MS = 2_000;
/** Extra time for a tap made in the window to arrive over a slow link. */
const GRACE_MS = 2_500;
const REVEAL_MS = 4_500;
/** Nobody reacts faster than this: it was a guess. */
const MIN_REACTION_MS = 80;
/** How far a phone's idea of the server clock may be off. */
const CLOCK_SLACK_MS = 400;

/** A tap is timed by the phone, from the moment its own screen turned green. */
export type Result = { ms: number } | { early: true };

interface State {
  round: number;
  phase: 'wait' | 'reveal';
  goAt: number;
  nextAt: number;
  players: string[];
  results: Record<string, Result>;
  /** Points won in the round being revealed. */
  points: Record<string, number>;
  totals: Record<string, number>;
  best: Record<string, number>;
}

const time = (r: Result | undefined): number | null => (r && 'ms' in r ? r.ms : null);

/** One point for every other player you beat. A false start or no tap beats nobody. */
export function roundPoints(players: string[], results: Record<string, Result>): Record<string, number> {
  return Object.fromEntries(
    players.map((id) => {
      const mine = time(results[id]);
      const beaten = mine === null ? 0 : players.filter((o) => o !== id && (time(results[o]) ?? Infinity) > mine).length;
      return [id, beaten];
    }),
  );
}

function startRound(s: State, ctx: Ctx): void {
  s.round++;
  s.phase = 'wait';
  s.results = {};
  s.points = {};
  const wait = MIN_WAIT_MS + Math.floor(ctx.rng() * (MAX_WAIT_MS - MIN_WAIT_MS));
  s.goAt = ctx.now() + wait;
  ctx.setTimer('close', wait + WINDOW_MS + GRACE_MS);
}

function closeRound(s: State, ctx: Ctx): void {
  ctx.clearTimer('close');
  s.phase = 'reveal';
  s.points = roundPoints(s.players, s.results);
  for (const id of s.players) {
    s.totals[id]! += s.points[id]!;
    const ms = time(s.results[id]);
    if (ms !== null) s.best[id] = Math.min(s.best[id] ?? Infinity, ms);
  }
  s.nextAt = ctx.setTimer('next', REVEAL_MS);
}

const closeIfAllIn = (s: State, ctx: Ctx): void => {
  if (s.phase === 'wait' && s.players.every((id) => id in s.results)) closeRound(s, ctx);
};

export const reactionDuel = defineGame({
  id: 'reaction-duel',
  name: 'Reaction Duel',
  blurb: 'Tap the moment it turns green. Fastest thumb wins.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.union([
    z.object({ round: z.number().int(), ms: z.number().int().min(0).max(WINDOW_MS) }),
    z.object({ round: z.number().int(), early: z.literal(true) }),
  ]),

  init(ctx, players): State {
    const ids = players.map((p) => p.id);
    const s: State = {
      round: 0,
      phase: 'wait',
      goAt: 0,
      nextAt: 0,
      players: ids,
      results: {},
      points: {},
      totals: Object.fromEntries(ids.map((id) => [id, 0])),
      best: {},
    };
    startRound(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    if (s.phase !== 'wait' || input.round !== s.round) return;
    if (!s.players.includes(playerId) || playerId in s.results) return;
    const jumped = 'early' in input || input.ms < MIN_REACTION_MS || ctx.now() < s.goAt - CLOCK_SLACK_MS;
    s.results[playerId] = jumped ? { early: true } : { ms: input.ms };
    closeIfAllIn(s, ctx);
  },

  onTimer(s, ctx, name) {
    if (name === 'close') closeRound(s, ctx);
    else if (name === 'next') {
      if (s.round >= ROUNDS) ctx.end(s.totals);
      else startRound(s, ctx);
    }
  },

  onLeave(s, ctx, playerId) {
    s.players = s.players.filter((id) => id !== playerId);
    delete s.results[playerId];
    delete s.points[playerId];
    delete s.totals[playerId];
    delete s.best[playerId];
    if (s.players.length === 0) ctx.end(s.totals);
    else closeIfAllIn(s, ctx);
  },

  tvView: (s) => ({
    round: s.round,
    rounds: ROUNDS,
    phase: s.phase,
    goAt: s.goAt,
    nextAt: s.nextAt,
    results: s.results,
    points: s.points,
    totals: s.totals,
  }),

  padView: (s, playerId) => ({
    round: s.round,
    rounds: ROUNDS,
    phase: s.phase,
    goAt: s.goAt,
    result: s.results[playerId] ?? null,
    points: s.points[playerId] ?? 0,
    total: s.totals[playerId] ?? 0,
    best: s.best[playerId] ?? null,
    /** 1 is fastest; null without a valid time. */
    place:
      s.phase === 'reveal' && time(s.results[playerId]) !== null
        ? 1 + s.players.filter((o) => (time(s.results[o]) ?? Infinity) < time(s.results[playerId])!).length
        : null,
  }),
});
