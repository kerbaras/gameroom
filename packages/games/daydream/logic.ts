import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';

/** Every phase has a deadline, so a pocketed phone never stalls the room. */
export const CLUE_MS = 90_000;
export const PICK_MS = 60_000;
export const VOTE_MS = 60_000;
export const REVEAL_MS = 14_000;
/** How long the TV says why a round was dropped. */
export const SKIP_MS = 4_000;

export const MAX_CLUE = 40;
export const MIN_PLAYERS = 3;
/** A card is a seed its picture is drawn from (`art.tsx`), so the deck never runs out. */
export const CARD_SPACE = 1_000_000_000;

/** With three players the lineup would be too short to hide in, so each guesser plays two cards. */
export const cardsEach = (players: number): number => (players === 3 ? 2 : 1);
export const handSize = (players: number): number => (players === 3 ? 7 : 6);
/** Small groups go around the table twice. */
export const turnsEach = (players: number): number => (players <= 4 ? 2 : 1);

export const STORY_POINTS = 3;
/** What the guessers get when the clue was too easy or too hard. */
export const CONSOLATION_POINTS = 2;
/** One point per vote a decoy collects, up to this many. */
export const MAX_DECOY_POINTS = 3;

type Phase = 'clue' | 'pick' | 'vote' | 'reveal' | 'skip';

interface State {
  /** Player ids still in the game, in seat order. */
  order: string[];
  names: Record<string, string>;
  scores: Record<string, number>;
  hands: Record<string, number[]>;
  dealt: Set<number>;
  /** Storytellers still to come. */
  queue: string[];
  round: number;
  teller: string;
  phase: Phase;
  /** When the current phase times out, in server epoch ms. */
  deadline: number;
  /** Empty when the storyteller says the clue out loud. */
  clue: string;
  storyCard: number | null;
  /** Cards each guesser plays this round. */
  need: number;
  plays: Record<string, number[]>;
  /** Shuffled once every guesser has played. */
  lineup: Array<{ card: number; owner: string }>;
  /** Guesser id to the card they voted for. */
  votes: Record<string, number>;
  /** Points won in the round being revealed. */
  gained: Record<string, number>;
  skipped: 'timeout' | 'left' | null;
}

const guessers = (s: State): string[] => s.order.filter((id) => id !== s.teller);

function shuffle<T>(items: T[], ctx: Ctx): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.rng() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
}

function draw(s: State, ctx: Ctx): number {
  for (;;) {
    const card = Math.floor(ctx.rng() * CARD_SPACE);
    if (s.dealt.has(card)) continue;
    s.dealt.add(card);
    return card;
  }
}

function setPhase(s: State, ctx: Ctx, phase: Phase, ms: number): void {
  s.phase = phase;
  s.deadline = ctx.setTimer('phase', ms);
}

function startRound(s: State, ctx: Ctx): void {
  const teller = s.queue.shift();
  if (teller === undefined) {
    ctx.end(s.scores);
    return;
  }
  s.round++;
  s.teller = teller;
  s.clue = '';
  s.storyCard = null;
  s.plays = {};
  s.lineup = [];
  s.votes = {};
  s.gained = {};
  s.skipped = null;
  for (const id of s.order) {
    const hand = s.hands[id]!;
    while (hand.length < handSize(s.order.length)) hand.push(draw(s, ctx));
  }
  setPhase(s, ctx, 'clue', CLUE_MS);
}

function skipRound(s: State, ctx: Ctx, why: 'timeout' | 'left'): void {
  s.skipped = why;
  setPhase(s, ctx, 'skip', SKIP_MS);
}

function openVote(s: State, ctx: Ctx): void {
  s.lineup = [{ card: s.storyCard!, owner: s.teller }];
  for (const [owner, cards] of Object.entries(s.plays)) for (const card of cards) s.lineup.push({ card, owner });
  shuffle(s.lineup, ctx);
  setPhase(s, ctx, 'vote', VOTE_MS);
}

function reveal(s: State, ctx: Ctx): void {
  const players = guessers(s);
  const correct = players.filter((id) => s.votes[id] === s.storyCard);
  const gained: Record<string, number> = Object.fromEntries(s.order.map((id) => [id, 0]));
  if (correct.length === 0 || correct.length === players.length) {
    for (const id of players) gained[id]! += CONSOLATION_POINTS;
  } else {
    for (const id of [s.teller, ...correct]) gained[id]! += STORY_POINTS;
  }
  for (const owner of players) {
    const decoys = s.plays[owner] ?? [];
    const fooled = players.filter((id) => decoys.includes(s.votes[id]!)).length;
    gained[owner]! += Math.min(fooled, MAX_DECOY_POINTS);
  }
  for (const id of s.order) s.scores[id]! += gained[id]!;
  s.gained = gained;
  setPhase(s, ctx, 'reveal', REVEAL_MS);
}

/** Moves on as soon as nobody is left to wait for. */
function advanceIfDone(s: State, ctx: Ctx): void {
  const players = guessers(s);
  if (s.phase === 'pick' && players.every((id) => id in s.plays)) openVote(s, ctx);
  else if (s.phase === 'vote' && players.every((id) => id in s.votes)) reveal(s, ctx);
}

function take(hand: number[], cards: number[]): void {
  for (const card of cards) hand.splice(hand.indexOf(card), 1);
}

function publicView(s: State) {
  const shown = s.phase === 'reveal';
  const players = guessers(s);
  return {
    round: s.round,
    rounds: s.round + s.queue.length,
    phase: s.phase,
    deadline: s.deadline,
    teller: s.teller,
    /** Null until the storyteller has given it; empty when it is said out loud. */
    clue: s.phase === 'clue' || s.phase === 'skip' ? null : s.clue,
    need: s.need,
    /** Who the room is waiting for. */
    waiting:
      s.phase === 'clue'
        ? [s.teller]
        : s.phase === 'pick'
          ? players.filter((id) => !(id in s.plays))
          : s.phase === 'vote'
            ? players.filter((id) => !(id in s.votes))
            : [],
    /** Cards lying face down while the guessers pick. */
    down: s.phase === 'pick' ? 1 + Object.values(s.plays).reduce((n, cards) => n + cards.length, 0) : 0,
    /** Owners and voters stay hidden until the reveal. */
    lineup: s.lineup.map(({ card, owner }) => ({
      card,
      owner: shown ? owner : null,
      voters: shown ? players.filter((id) => s.votes[id] === card) : [],
    })),
    storyCard: shown ? s.storyCard : null,
    skipped: s.skipped,
    scores: s.scores,
    gained: s.gained,
    names: s.names,
  };
}

export const daydream = defineGame({
  id: 'daydream',
  name: 'Daydream',
  blurb: 'Give a clue for one of your dream cards. Everyone else bluffs with theirs, then votes.',
  minPlayers: MIN_PLAYERS,
  maxPlayers: 8,
  input: z.discriminatedUnion('type', [
    z.object({ type: z.literal('clue'), card: z.number().int().min(0), clue: z.string().max(200) }),
    z.object({ type: z.literal('play'), cards: z.array(z.number().int().min(0)).min(1).max(2) }),
    z.object({ type: z.literal('vote'), card: z.number().int().min(0) }),
  ]),

  init(ctx, players): State {
    const order = players.map((p) => p.id);
    const s: State = {
      order,
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      scores: Object.fromEntries(order.map((id) => [id, 0])),
      hands: Object.fromEntries(order.map((id) => [id, []])),
      dealt: new Set(),
      queue: Array.from({ length: turnsEach(order.length) }, () => order).flat(),
      round: 0,
      teller: '',
      phase: 'clue',
      deadline: 0,
      clue: '',
      storyCard: null,
      need: 1,
      plays: {},
      lineup: [],
      votes: {},
      gained: {},
      skipped: null,
    };
    startRound(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    const hand = s.hands[playerId];
    if (!hand) return;
    const isTeller = playerId === s.teller;

    if (input.type === 'clue') {
      if (s.phase !== 'clue' || !isTeller || !hand.includes(input.card)) return;
      take(hand, [input.card]);
      s.storyCard = input.card;
      s.clue = input.clue.replace(/\s+/g, ' ').trim().slice(0, MAX_CLUE);
      s.need = cardsEach(s.order.length);
      setPhase(s, ctx, 'pick', PICK_MS);
    } else if (input.type === 'play') {
      if (s.phase !== 'pick' || isTeller || playerId in s.plays) return;
      const cards = input.cards;
      if (cards.length !== s.need || new Set(cards).size !== cards.length) return;
      if (!cards.every((card) => hand.includes(card))) return;
      take(hand, cards);
      s.plays[playerId] = [...cards];
      advanceIfDone(s, ctx);
    } else {
      if (s.phase !== 'vote' || isTeller || playerId in s.votes) return;
      const entry = s.lineup.find((l) => l.card === input.card);
      if (!entry || entry.owner === playerId) return;
      s.votes[playerId] = input.card;
      advanceIfDone(s, ctx);
    }
  },

  onTimer(s, ctx, name) {
    if (name !== 'phase') return;
    if (s.phase === 'clue') {
      skipRound(s, ctx, 'timeout');
    } else if (s.phase === 'pick') {
      // Whoever did not pick gets cards played for them, so the lineup keeps its size.
      for (const id of guessers(s)) {
        if (id in s.plays) continue;
        const hand = s.hands[id]!;
        shuffle(hand, ctx);
        s.plays[id] = hand.splice(0, s.need);
      }
      openVote(s, ctx);
    } else if (s.phase === 'vote') {
      reveal(s, ctx);
    } else {
      startRound(s, ctx);
    }
  },

  scores: (s) => s.scores,

  onLeave(s, ctx, playerId) {
    const seat = s.order.indexOf(playerId);
    if (seat < 0) return;
    s.order.splice(seat, 1);
    s.queue = s.queue.filter((id) => id !== playerId);
    delete s.scores[playerId];
    delete s.names[playerId];
    delete s.hands[playerId];
    delete s.gained[playerId];

    if (s.order.length < MIN_PLAYERS) {
      ctx.end(s.scores);
      return;
    }
    if (s.phase === 'reveal' || s.phase === 'skip') return;
    if (playerId === s.teller) {
      skipRound(s, ctx, 'left');
      return;
    }
    // Cards already in the lineup stay: someone may have voted for them.
    if (s.phase === 'pick') delete s.plays[playerId];
    delete s.votes[playerId];
    advanceIfDone(s, ctx);
  },

  tvView: publicView,
  padView(s, playerId) {
    return {
      ...publicView(s),
      hand: s.hands[playerId] ?? [],
      /** The cards this player put in the round, the storyteller's included. */
      played: playerId === s.teller ? (s.storyCard === null ? [] : [s.storyCard]) : (s.plays[playerId] ?? []),
      vote: s.votes[playerId] ?? null,
    };
  },
});
