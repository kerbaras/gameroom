import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';

/** A turn passes if its player does not flip a card in time, so a pocketed phone never stalls the room. */
export const TURN_MS = 20_000;
/** How long a missed pair stays face up for everyone to memorize. */
export const MISS_MS = 2_500;
/** The finished board stays on the TV this long before the results. */
export const DONE_MS = 2_500;

/** The creatures on the cards, from the Sunset Club kit; `art/faces.png` has a row for each, in this order. */
export const FACES = ['corgi', 'tabby', 'chick', 'turtle', 'bluebird', 'bee', 'koi', 'shark', 'bat', 'jelly', 'imp', 'mimic'] as const;

/** Cards sit in this many rows on the TV. */
export const ROWS = 4;

export type Dir = 'left' | 'right' | 'up' | 'down';

/**
 * Where a swipe takes the cursor, among the cards still face down. Left and right walk them in reading
 * order, running on into the next row, so sideways swipes alone reach every one of them however few are
 * left. Up and down take the nearest one that way, in the same column when there is one. Returns `from`
 * when nothing lies that way.
 */
export function step(open: readonly boolean[], from: number, dir: Dir): number {
  if (dir === 'right') {
    const next = open.indexOf(true, from + 1);
    return next < 0 ? from : next;
  }
  if (dir === 'left') {
    const previous = from > 0 ? open.lastIndexOf(true, from - 1) : -1;
    return previous < 0 ? from : previous;
  }
  const columns = open.length / ROWS;
  const sign = dir === 'down' ? 1 : -1;
  let best = from;
  let bestCost = Infinity;
  for (const [i, isOpen] of open.entries()) {
    if (!isOpen) continue;
    const rows = (Math.floor(i / columns) - Math.floor(from / columns)) * sign;
    const aside = Math.abs((i % columns) - (from % columns));
    if (rows <= 0) continue;
    const cost = (aside ? open.length : 0) + rows + aside / open.length;
    if (cost < bestCost) [best, bestCost] = [i, cost];
  }
  return best;
}

/** More players, more cards: 16, 20 or 24. */
export const pairsFor = (players: number): number => (players <= 3 ? 8 : players <= 5 ? 10 : 12);

interface Card {
  face: number;
  /** Player id of whoever matched it, or null while it is still in play. */
  owner: string | null;
}

interface State {
  cards: Card[];
  /** Unmatched cards currently face up: at most two. */
  up: number[];
  /** Player ids in turn order. */
  order: string[];
  turn: number;
  names: Record<string, string>;
  scores: Record<string, number>;
  /** The card each player points at; a player who has not moved yet is on the first card. */
  cursors: Record<string, number>;
  phase: 'pick' | 'miss' | 'done';
  /** When the current phase times out, in server epoch ms. */
  deadline: number;
}

function startTurn(s: State, ctx: Ctx): void {
  s.phase = 'pick';
  s.deadline = ctx.setTimer('turn', TURN_MS);
}

function passTurn(s: State, ctx: Ctx): void {
  s.up = [];
  s.turn = (s.turn + 1) % s.order.length;
  startTurn(s, ctx);
}

function finish(s: State, ctx: Ctx): void {
  ctx.clearTimer('turn');
  ctx.clearTimer('hide');
  s.up = [];
  s.phase = 'done';
  s.deadline = ctx.setTimer('end', DONE_MS);
}

function publicView(s: State) {
  return {
    cards: s.cards.map((c, i) => ({
      face: c.owner !== null || s.up.includes(i) ? FACES[c.face]! : null,
      owner: c.owner,
    })),
    turn: s.phase === 'done' ? null : (s.order[s.turn] ?? null),
    /** Where the player whose turn it is points, so the room can watch them choose. */
    cursor: s.phase === 'pick' ? (s.cursors[s.order[s.turn]!] ?? 0) : null,
    phase: s.phase,
    deadline: s.deadline,
    scores: s.scores,
  };
}

const CARD = z.number().int().min(0).max(FACES.length * 2 - 1);

export const memoryMatch = defineGame({
  id: 'memory-match',
  name: 'Memory Match',
  blurb: 'Take turns flipping two cards. Find a pair, keep it and go again.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.union([z.object({ card: CARD }).strict(), z.object({ cursor: CARD }).strict()]),

  init(ctx, players): State {
    const pairs = pairsFor(players.length);
    const cards: Card[] = Array.from({ length: pairs * 2 }, (_, i) => ({ face: i % pairs, owner: null }));
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(ctx.rng() * (i + 1));
      [cards[i], cards[j]] = [cards[j]!, cards[i]!];
    }
    const s: State = {
      cards,
      up: [],
      order: players.map((p) => p.id),
      turn: 0,
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      cursors: {},
      phase: 'pick',
      deadline: 0,
    };
    startTurn(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    if ('cursor' in input) {
      if (input.cursor < s.cards.length && playerId in s.scores) s.cursors[playerId] = input.cursor;
      return;
    }
    if (s.phase !== 'pick' || s.order[s.turn] !== playerId) return;
    const card = s.cards[input.card];
    if (!card || card.owner !== null || s.up.includes(input.card)) return;

    s.cursors[playerId] = input.card;
    s.up.push(input.card);
    if (s.up.length < 2) {
      s.deadline = ctx.setTimer('turn', TURN_MS);
      return;
    }

    const first = s.cards[s.up[0]!]!;
    if (first.face !== card.face) {
      ctx.clearTimer('turn');
      s.phase = 'miss';
      s.deadline = ctx.setTimer('hide', MISS_MS);
      ctx.fx('all', 'miss');
      return;
    }

    first.owner = card.owner = playerId;
    s.scores[playerId]! += 1;
    s.up = [];
    ctx.fx('all', 'match', { playerId });
    if (s.cards.every((c) => c.owner !== null)) finish(s, ctx);
    else startTurn(s, ctx);
  },

  onTimer(s, ctx, name) {
    if (name === 'end') ctx.end(s.scores);
    else if (name === 'turn' || name === 'hide') passTurn(s, ctx);
  },

  onLeave(s, ctx, playerId) {
    const seat = s.order.indexOf(playerId);
    if (seat < 0) return;
    const wasTurn = seat === s.turn;
    s.order.splice(seat, 1);
    delete s.scores[playerId];
    delete s.names[playerId];
    delete s.cursors[playerId];
    if (s.phase === 'done') return;
    if (s.order.length < 2) {
      finish(s, ctx);
      return;
    }
    if (seat < s.turn) s.turn--;
    if (wasTurn) {
      ctx.clearTimer('hide');
      s.up = [];
      s.turn %= s.order.length;
      startTurn(s, ctx);
    }
  },

  tvView: publicView,
  padView(s, playerId) {
    const view = publicView(s);
    return {
      /** Which cards a tap can still flip. The phone never shows the table: the player watches the TV. */
      open: s.cards.map((c, i) => c.owner === null && !s.up.includes(i)),
      phase: view.phase,
      myTurn: view.turn === playerId,
      /** Where this phone pointed last, so a reloaded phone picks up where it was. */
      cursor: s.cursors[playerId] ?? 0,
      turnName: view.turn === null ? null : (s.names[view.turn] ?? null),
    };
  },
});
