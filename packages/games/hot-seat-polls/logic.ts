import { z } from 'zod';
import { defineGame, type Ctx, type Player } from '@tapup/engine/game-sdk';
import type { Avatar } from '@tapup/engine/avatar';
import { PROMPTS } from './prompts';

export const ROUNDS = 6;
/** A round closes after this long even if someone has not voted, so a pocketed phone never stalls the room. */
export const VOTE_MS = 30_000;
/** How long the result of a round stays on the TV. */
export const REVEAL_MS = 8_000;
/** A hot seat takes at least this many votes: when nobody agrees there is no seat and no points. */
export const MIN_SEAT_VOTES = 2;

interface Candidate {
  id: string;
  name: string;
  color: string;
  avatar: Avatar;
}

interface State {
  /** The players still in the game, in seat order. */
  players: Candidate[];
  /** Indexes into PROMPTS, one per round. */
  deck: number[];
  round: number;
  phase: 'vote' | 'reveal';
  /** When the current phase times out, in server epoch ms. */
  deadline: number;
  /** Voter id to the id of the player they picked. Secret until the reveal. */
  votes: Record<string, string>;
  /** Who the room put in the hot seat this round: more than one on a tie, none on a split. Set at the reveal and kept even if they leave before the next round. */
  seat: Candidate[];
  /** Points: one for each round a player voted for someone who ended in the hot seat. */
  scores: Record<string, number>;
}

function tally(s: State): Record<string, number> {
  const counts = Object.fromEntries(s.players.map((p) => [p.id, 0]));
  for (const pick of Object.values(s.votes)) if (pick in counts) counts[pick]! += 1;
  return counts;
}

function startRound(s: State, ctx: Ctx): void {
  s.phase = 'vote';
  s.votes = {};
  s.seat = [];
  s.deadline = ctx.setTimer('vote', VOTE_MS);
}

function reveal(s: State, ctx: Ctx): void {
  ctx.clearTimer('vote');
  const counts = tally(s);
  const most = Math.max(...Object.values(counts));
  s.seat = most < MIN_SEAT_VOTES ? [] : s.players.filter((p) => counts[p.id] === most);
  for (const [voter, pick] of Object.entries(s.votes)) if (isSeated(s, pick)) s.scores[voter]! += 1;
  s.phase = 'reveal';
  s.deadline = ctx.setTimer('reveal', REVEAL_MS);
  ctx.fx('all', 'reveal', { seat: s.seat.map((p) => p.id) });
}

const isSeated = (s: State, id: string): boolean => s.seat.some((p) => p.id === id);

const allVoted = (s: State): boolean => s.players.every((p) => p.id in s.votes);

function publicView(s: State) {
  const revealed = s.phase === 'reveal';
  return {
    round: s.round + 1,
    rounds: s.deck.length,
    prompt: PROMPTS[s.deck[s.round]!]!,
    phase: s.phase,
    deadline: s.deadline,
    /** Who has voted, never for whom. */
    voted: s.players.filter((p) => p.id in s.votes).map((p) => p.id),
    /** Votes received by player id; null until the reveal. */
    tally: revealed ? tally(s) : null,
    seat: s.seat,
    scores: s.scores,
  };
}

export const hotSeatPolls = defineGame({
  id: 'hot-seat-polls',
  name: 'Hot Seat Polls',
  blurb: 'Who in the room is most likely to…? Vote in secret, score when the room agrees with you.',
  minPlayers: 3,
  maxPlayers: 8,
  input: z.object({ vote: z.string().min(1).max(64) }),

  init(ctx, players: Player[]): State {
    const deck = PROMPTS.map((_, i) => i);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(ctx.rng() * (i + 1));
      [deck[i], deck[j]] = [deck[j]!, deck[i]!];
    }
    const s: State = {
      players: players.map(({ id, name, color, avatar }) => ({ id, name, color, avatar })),
      deck: deck.slice(0, ROUNDS),
      round: 0,
      phase: 'vote',
      deadline: 0,
      votes: {},
      seat: [],
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
    };
    startRound(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    if (s.phase !== 'vote' || playerId in s.votes) return;
    if (!s.players.some((p) => p.id === playerId) || !s.players.some((p) => p.id === input.vote)) return;
    s.votes[playerId] = input.vote;
    if (allVoted(s)) reveal(s, ctx);
  },

  onTimer(s, ctx, name) {
    if (name === 'vote') reveal(s, ctx);
    else if (name === 'reveal') {
      if (s.round + 1 >= s.deck.length) ctx.end(s.scores);
      else {
        s.round += 1;
        startRound(s, ctx);
      }
    }
  },

  onLeave(s, ctx, playerId) {
    const at = s.players.findIndex((p) => p.id === playerId);
    if (at < 0) return;
    s.players.splice(at, 1);
    delete s.scores[playerId];
    if (s.players.length < 2) {
      ctx.end(s.scores);
      return;
    }
    if (s.phase === 'reveal') return;
    // Votes for the player who left are handed back, so those voters can pick again.
    delete s.votes[playerId];
    for (const [voter, pick] of Object.entries(s.votes)) if (pick === playerId) delete s.votes[voter];
    if (allVoted(s)) reveal(s, ctx);
  },

  tvView: publicView,
  padView(s, playerId) {
    const pick = s.votes[playerId] ?? null;
    return {
      round: s.round + 1,
      rounds: s.deck.length,
      prompt: PROMPTS[s.deck[s.round]!]!,
      phase: s.phase,
      deadline: s.deadline,
      choices: s.players,
      /** Who this player voted for this round. */
      pick,
      waitingFor: s.players.length - Object.keys(s.votes).length,
      seat: s.seat,
      scored: pick !== null && isSeated(s, pick),
      score: s.scores[playerId] ?? 0,
    };
  },
});
