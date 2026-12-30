import { z } from 'zod';
import { defineGame, type Ctx, type Player } from '@tapup/engine/game-sdk';
import type { Avatar } from '@tapup/engine/avatar';
import { TOPICS } from './words';

export const ROUNDS = 3;
/** A spy needs a crowd to hide in. */
export const MIN_PLAYERS = 3;
/** Every phase times out, so a pocketed phone never stalls the room. */
export const DEAL_MS = 15_000;
export const CLUE_MS = 25_000;
export const VOTE_MS = 30_000;
export const GUESS_MS = 15_000;
export const REVEAL_MS = 10_000;
/** How many words a caught spy picks from. */
export const GUESS_OPTIONS = 4;
/** Points: a crew member who voted for the spy, a spy nobody caught, a caught spy who names the word. */
export const POINTS = { spotted: 2, escaped: 4, stolen: 2 } as const;

type Phase = 'deal' | 'clues' | 'vote' | 'guess' | 'reveal';

interface Seat {
  id: string;
  name: string;
  color: string;
  avatar: Avatar;
}

interface State {
  /** The players still in the game, in seat order. */
  players: Seat[];
  /** Indexes into TOPICS, one per round. */
  deck: number[];
  round: number;
  phase: Phase;
  /** When the current phase (or the current speaker's turn) times out, in server epoch ms. */
  deadline: number;
  /** Secret until the reveal. */
  word: string;
  /** Secret until the vote is counted. */
  spy: string;
  /** Who has looked at their card. */
  seen: string[];
  /** The order the clues are said in, and how far along it the room is. */
  order: string[];
  turn: number;
  /** Voter id to the id of the player they suspect. Secret until the vote is counted. */
  votes: Record<string, string>;
  /** Set when the vote is counted: whether the spy alone got the most votes. */
  caught: boolean;
  /** The words a caught spy picks from, and the one they picked. */
  options: string[];
  guess: string | null;
  /** What each player won this round, set at the reveal. */
  gains: Record<string, number>;
  scores: Record<string, number>;
}

const input = z.discriminatedUnion('act', [
  z.object({ act: z.literal('seen') }),
  /** `turn` names the turn being ended, so a tap that arrives late never skips the next speaker. */
  z.object({ act: z.literal('said'), turn: z.number().int().min(0).max(64) }),
  z.object({ act: z.literal('vote'), id: z.string().min(1).max(64) }),
  z.object({ act: z.literal('guess'), word: z.string().min(1).max(40) }),
]);

function shuffled<T>(items: readonly T[], ctx: Ctx): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const pick = <T,>(items: readonly T[], ctx: Ctx): T => items[Math.floor(ctx.rng() * items.length)]!;

/** Deals a fresh word and spy for the current round. The spy is never the same player twice running. */
function deal(s: State, ctx: Ctx): void {
  const topic = TOPICS[s.deck[s.round - 1]!]!;
  const others = s.players.filter((p) => p.id !== s.spy);
  s.word = pick(topic.words, ctx);
  s.spy = pick(others.length ? others : s.players, ctx).id;
  const first = Math.floor(ctx.rng() * s.players.length);
  s.order = s.players.map((_, i) => s.players[(first + i) % s.players.length]!.id);
  s.options = shuffled([s.word, ...shuffled(topic.words.filter((w) => w !== s.word), ctx).slice(0, GUESS_OPTIONS - 1)], ctx);
  s.seen = [];
  s.turn = 0;
  s.votes = {};
  s.caught = false;
  s.guess = null;
  s.gains = {};
  s.phase = 'deal';
  s.deadline = ctx.setTimer('phase', DEAL_MS);
}

function enter(s: State, ctx: Ctx, phase: Phase, ms: number): void {
  s.phase = phase;
  s.deadline = ctx.setTimer('phase', ms);
}

function nextTurn(s: State, ctx: Ctx): void {
  s.turn += 1;
  if (s.turn >= s.order.length) enter(s, ctx, 'vote', VOTE_MS);
  else s.deadline = ctx.setTimer('phase', CLUE_MS);
}

function countVotes(s: State, ctx: Ctx): void {
  const counts: Record<string, number> = {};
  for (const id of Object.values(s.votes)) counts[id] = (counts[id] ?? 0) + 1;
  const mine = counts[s.spy] ?? 0;
  s.caught = mine > 0 && Object.entries(counts).every(([id, n]) => id === s.spy || n < mine);
  if (s.caught) enter(s, ctx, 'guess', GUESS_MS);
  else reveal(s, ctx);
}

function reveal(s: State, ctx: Ctx): void {
  s.gains = Object.fromEntries(s.players.map((p) => [p.id, 0]));
  for (const [voter, id] of Object.entries(s.votes)) if (id === s.spy && voter !== s.spy) s.gains[voter] = POINTS.spotted;
  if (!s.caught) s.gains[s.spy] = POINTS.escaped;
  else if (s.guess === s.word) s.gains[s.spy] = POINTS.stolen;
  for (const [id, n] of Object.entries(s.gains)) s.scores[id] = (s.scores[id] ?? 0) + n;
  enter(s, ctx, 'reveal', REVEAL_MS);
}

function afterReveal(s: State, ctx: Ctx): void {
  if (s.round >= ROUNDS) {
    ctx.end(s.scores);
    return;
  }
  s.round += 1;
  deal(s, ctx);
}

export const spyAmongUs = defineGame({
  id: 'spy-among-us',
  name: 'Spy Among Us',
  blurb: 'Everyone knows the secret word but one. Say a clue out loud, then vote out the spy.',
  minPlayers: MIN_PLAYERS,
  maxPlayers: 8,
  input,

  init(ctx: Ctx, players: Player[]): State {
    const s: State = {
      players: players.map(({ id, name, color, avatar }) => ({ id, name, color, avatar })),
      deck: shuffled(TOPICS.map((_, i) => i), ctx).slice(0, ROUNDS),
      round: 1,
      phase: 'deal',
      deadline: 0,
      word: '',
      spy: '',
      seen: [],
      order: [],
      turn: 0,
      votes: {},
      caught: false,
      options: [],
      guess: null,
      gains: {},
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
    };
    deal(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, msg) {
    if (!s.players.some((p) => p.id === playerId)) return;
    if (msg.act === 'seen') {
      if (s.phase !== 'deal' || s.seen.includes(playerId)) return;
      s.seen.push(playerId);
      if (s.seen.length === s.players.length) enter(s, ctx, 'clues', CLUE_MS);
    } else if (msg.act === 'said') {
      if (s.phase === 'clues' && s.order[s.turn] === playerId && msg.turn === s.turn) nextTurn(s, ctx);
    } else if (msg.act === 'vote') {
      if (s.phase !== 'vote' || playerId in s.votes || msg.id === playerId || !s.players.some((p) => p.id === msg.id)) return;
      s.votes[playerId] = msg.id;
      if (Object.keys(s.votes).length === s.players.length) countVotes(s, ctx);
    } else if (s.phase === 'guess' && playerId === s.spy && s.options.includes(msg.word)) {
      s.guess = msg.word;
      reveal(s, ctx);
    }
  },

  onTimer(s, ctx, name) {
    if (name !== 'phase') return;
    if (s.phase === 'deal') enter(s, ctx, 'clues', CLUE_MS);
    else if (s.phase === 'clues') nextTurn(s, ctx);
    else if (s.phase === 'vote') countVotes(s, ctx);
    else if (s.phase === 'guess') reveal(s, ctx);
    else afterReveal(s, ctx);
  },

  onLeave(s, ctx, playerId) {
    const at = s.players.findIndex((p) => p.id === playerId);
    if (at < 0) return;
    s.players.splice(at, 1);
    delete s.scores[playerId];
    if (s.players.length < MIN_PLAYERS) {
      ctx.end(s.scores);
      return;
    }
    if (s.phase === 'reveal') return;
    // A round with no spy left has nothing to find: deal it again.
    if (playerId === s.spy) {
      s.spy = '';
      deal(s, ctx);
      return;
    }
    s.seen = s.seen.filter((id) => id !== playerId);
    const turnOf = s.order.indexOf(playerId);
    s.order.splice(turnOf, 1);
    // Votes for the player who left are handed back, so those voters can pick again.
    delete s.votes[playerId];
    for (const [voter, id] of Object.entries(s.votes)) if (id === playerId) delete s.votes[voter];

    if (s.phase === 'deal') {
      if (s.seen.length === s.players.length) enter(s, ctx, 'clues', CLUE_MS);
    } else if (s.phase === 'clues') {
      if (turnOf < s.turn) s.turn -= 1;
      else if (turnOf === s.turn) {
        s.turn -= 1;
        nextTurn(s, ctx);
      }
    } else if (s.phase === 'vote' && Object.keys(s.votes).length === s.players.length) countVotes(s, ctx);
  },

  /** Never carries the word, the spy or a vote before the room is meant to see it. */
  tvView(s) {
    const open = s.phase === 'reveal';
    return {
      phase: s.phase,
      round: s.round,
      rounds: ROUNDS,
      topic: TOPICS[s.deck[s.round - 1]!]!.name,
      deadline: s.deadline,
      players: s.players.map((p) => ({
        ...p,
        seen: s.seen.includes(p.id),
        spoke: s.phase !== 'deal' && (s.phase !== 'clues' || s.order.indexOf(p.id) < s.turn),
        voted: p.id in s.votes,
        score: s.scores[p.id] ?? 0,
        gain: open ? (s.gains[p.id] ?? 0) : 0,
      })),
      speaker: s.phase === 'clues' ? (s.order[s.turn] ?? null) : null,
      /** Known once the vote is counted against them, or at the reveal. */
      spy: open || s.phase === 'guess' ? s.spy : null,
      caught: open || s.phase === 'guess' ? s.caught : null,
      options: s.phase === 'guess' || (open && s.caught) ? s.options : [],
      guess: open ? s.guess : null,
      word: open ? s.word : null,
      votes: open ? s.votes : null,
    };
  },

  padView(s, playerId) {
    const open = s.phase === 'reveal';
    const spy = playerId === s.spy;
    return {
      phase: s.phase,
      round: s.round,
      rounds: ROUNDS,
      topic: TOPICS[s.deck[s.round - 1]!]!.name,
      deadline: s.deadline,
      role: spy ? ('spy' as const) : ('crew' as const),
      /** The spy's phone never holds the word before the reveal. */
      word: !spy || open ? s.word : null,
      seen: s.seen.includes(playerId),
      turn: s.turn,
      speaker: s.phase === 'clues' ? (s.order[s.turn] ?? null) : null,
      suspects: s.players.filter((p) => p.id !== playerId),
      pick: s.votes[playerId] ?? null,
      waitingFor: s.players.length - Object.keys(s.votes).length,
      options: spy && s.phase === 'guess' ? s.options : [],
      spy: open || s.phase === 'guess' ? s.spy : null,
      caught: open || s.phase === 'guess' ? s.caught : null,
      guess: open ? s.guess : null,
      gain: open ? (s.gains[playerId] ?? 0) : 0,
      score: s.scores[playerId] ?? 0,
    };
  },
});
