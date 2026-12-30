import { z } from 'zod';
import { defineGame } from '@tapup/engine/game-sdk';

/** Rounds in a match; the team that takes more of them wins. */
export const ROUNDS = 3;
/** The beat of each round: it quickens as the match goes on. */
export const BEAT_MS = [720, 620, 540] as const;
/** Beats rung before the pulling starts, so everyone hears the tempo. */
export const COUNT_IN = 4;
/** A round nobody has won by now goes to whoever holds more rope. */
export const ROUND_MS = 30_000;
/** How long after time is up the round waits for taps still on their way from the phones. */
export const SETTLE_MS = 400;
/** How long the TV shows who took the round. */
const SHOW_MS = 3_500;
/** A tap this close to a beat is a perfect pull, this close a good one; anything else slips. */
export const PERFECT_MS = 70;
export const GOOD_MS = 150;
/** Rope a whole team in step gains with one good pull; the rope runs from -1 (left wins) to 1 (right wins). */
const STEP = 0.06;
const PULL = { perfect: 2, good: 1, slip: -1 } as const;
/** A tap may be this old when it arrives and still count: phones judge their own timing, so lag costs nothing. */
const LAG_MS = 3_000;
/** How far a phone's clock may run ahead of the server's. */
const SKEW_MS = 250;

export type Pull = keyof typeof PULL;
export type Team = 0 | 1;

/** How a tap `off` ms away from its beat pulls. */
export const judge = (off: number): Pull =>
  Math.abs(off) <= PERFECT_MS ? 'perfect' : Math.abs(off) <= GOOD_MS ? 'good' : 'slip';

/** The beat nearest to server time `t`, and how far from it `t` is. */
export function beatAt(t: number, startsAt: number, beatMs: number): { beat: number; off: number } {
  const beat = Math.round((t - startsAt) / beatMs);
  return { beat, off: Math.round(t - startsAt - beat * beatMs) };
}

interface State {
  /** Team by player id: 0 pulls left, 1 pulls right. */
  teams: Record<string, Team>;
  round: number;
  phase: 'ready' | 'pull' | 'won';
  /** When beat 0 lands and the pulling starts. */
  startsAt: number;
  beatMs: number;
  endsAt: number;
  rope: number;
  wins: [number, number];
  /** Who took the round on show; null when it was level. */
  roundWinner: Team | null;
  /** Each player's latest pull, for the screens to react to. */
  last: Record<string, { beat: number; pull: Pull }>;
}

const sizeOf = (s: State, team: Team) => Object.values(s.teams).filter((t) => t === team).length;

function startRound(s: State, ctx: Parameters<typeof tugOfWar.init>[0]): void {
  s.round += 1;
  s.phase = 'ready';
  s.beatMs = BEAT_MS[Math.min(s.round, BEAT_MS.length) - 1]!;
  s.startsAt = ctx.setTimer('go', COUNT_IN * s.beatMs);
  s.endsAt = s.startsAt + ROUND_MS;
  s.rope = 0;
  s.roundWinner = null;
  s.last = {};
}

function endRound(s: State, ctx: Parameters<typeof tugOfWar.init>[0]): void {
  ctx.clearTimer('time');
  s.phase = 'won';
  s.roundWinner = s.rope === 0 ? null : s.rope < 0 ? 0 : 1;
  if (s.roundWinner !== null) s.wins[s.roundWinner] += 1;
  ctx.setTimer('next', SHOW_MS);
}

const decided = (s: State) => Math.max(...s.wins) > ROUNDS / 2 || s.round >= ROUNDS;

function endMatch(s: State, ctx: Parameters<typeof tugOfWar.init>[0]): void {
  // Teammates win or lose together: everyone scores the rounds their team took.
  ctx.end(Object.fromEntries(Object.entries(s.teams).map(([id, team]) => [id, s.wins[team]])));
}

export const tugOfWar = defineGame({
  id: 'tug-of-war',
  name: 'Tug of War',
  blurb: 'Two teams, one rope. Tap on the beat to pull; off the beat you slip.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.object({
    beat: z.number().int().min(0).max(1_000),
    off: z.number().int().min(-500).max(500),
  }),

  init(ctx, players): State {
    const s: State = {
      teams: Object.fromEntries(players.map((p, i) => [p.id, (i % 2) as Team])),
      round: 0,
      phase: 'ready',
      startsAt: 0,
      beatMs: BEAT_MS[0],
      endsAt: 0,
      rope: 0,
      wins: [0, 0],
      roundWinner: null,
      last: {},
    };
    startRound(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    const team = s.teams[playerId];
    if (s.phase === 'won' || team === undefined) return;
    // The count-in takes only a clean pull on the opening beat, tapped a touch early.
    if (s.phase === 'ready' && (input.beat !== 0 || judge(input.off) === 'slip')) return;
    const tappedAt = s.startsAt + input.beat * s.beatMs + input.off;
    if (tappedAt > ctx.now() + SKEW_MS || tappedAt < ctx.now() - LAG_MS || tappedAt >= s.endsAt) return;
    const before = s.last[playerId]?.beat ?? -1;
    if (input.beat < before) return;
    // One pull a beat: a second tap on the same beat is mashing, and slips.
    const pull = input.beat === before ? 'slip' : judge(input.off);
    s.last[playerId] = { beat: input.beat, pull };
    // A team's pull is shared out over its members, so two against one is a fair fight.
    const gain = (PULL[pull] * STEP) / sizeOf(s, team);
    // Kept to whole millionths, so equal pulls from teams of different sizes cancel exactly.
    s.rope = Math.round(Math.max(-1, Math.min(1, s.rope + (team === 0 ? -gain : gain))) * 1e6) / 1e6;
    if (Math.abs(s.rope) === 1) endRound(s, ctx);
  },

  onTimer(s, ctx, name) {
    if (name === 'go') {
      s.phase = 'pull';
      ctx.setTimer('time', ROUND_MS + SETTLE_MS);
    } else if (name === 'time') {
      endRound(s, ctx);
    } else if (name === 'next') {
      if (decided(s)) endMatch(s, ctx);
      else startRound(s, ctx);
    }
  },

  onLeave(s, ctx, playerId) {
    delete s.teams[playerId];
    delete s.last[playerId];
    // A team with nobody left on the rope has let go.
    if (sizeOf(s, 0) === 0 || sizeOf(s, 1) === 0) {
      const left: Team = sizeOf(s, 0) === 0 ? 1 : 0;
      s.wins[left] = Math.max(s.wins[left], s.wins[left === 0 ? 1 : 0] + 1);
      endMatch(s, ctx);
    }
  },

  tvView: (s) => ({
    phase: s.phase,
    round: s.round,
    startsAt: s.startsAt,
    beatMs: s.beatMs,
    endsAt: s.endsAt,
    rope: s.rope,
    wins: s.wins,
    roundWinner: s.roundWinner,
    teams: s.teams,
    last: s.last,
  }),
  padView: (s, playerId) => {
    const team = s.teams[playerId] ?? 0;
    return {
      phase: s.phase,
      round: s.round,
      startsAt: s.startsAt,
      beatMs: s.beatMs,
      endsAt: s.endsAt,
      team,
      /** Rope this player's team holds, from -1 (lost) to 1 (won). */
      lead: team === 0 ? -s.rope : s.rope,
      won: s.roundWinner === null ? null : s.roundWinner === team,
      last: s.last[playerId] ?? null,
    };
  },
});
