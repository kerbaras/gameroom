import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';

/** A player who does not act in time gets the lowest raise made for them, so a pocketed phone never stalls the room. */
export const TURN_MS = 30_000;
/** How long everyone's dice stay face up on the TV after a challenge. */
export const REVEAL_MS = 9_000;
/** Ones count as every face, so they cannot be bid on. */
export const WILD = 1;
export const FACES = [2, 3, 4, 5, 6] as const;

/** Fewer dice each in a bigger room, so a game stays around ten rounds. */
export const diceFor = (players: number): number => (players <= 2 ? 5 : players <= 4 ? 4 : 3);

export interface Bid {
  qty: number;
  face: number;
}

/** A raise names more dice, or the same number of a higher face. */
export const raises = (bid: Bid, over: Bid | null): boolean =>
  over === null || bid.qty > over.qty || (bid.qty === over.qty && bid.face > over.face);

/** The smallest bid that raises `over`, or null when no bid is left with `total` dice on the table. */
export function lowestRaise(over: Bid | null, total: number): Bid | null {
  if (over === null) return { qty: 1, face: FACES[0] };
  if (over.face < 6) return { qty: over.qty, face: over.face + 1 };
  return over.qty < total ? { qty: over.qty + 1, face: FACES[0] } : null;
}

/** How many of these dice count toward a bid on `face`: the face itself and the wild ones. */
export const countFace = (dice: readonly number[], face: number): number =>
  dice.filter((d) => d === face || d === WILD).length;

interface Reveal {
  bid: Bid;
  bidder: string;
  challenger: string;
  /** Dice on the table that count toward the bid. */
  count: number;
  loser: string;
  /** The loser is out of dice: the game ends after this reveal. */
  final: boolean;
  /** The table as it was challenged, in seat order, so the count still adds up if someone leaves mid-reveal. */
  seats: string[];
  dice: Record<string, number[]>;
}

interface State {
  /** Player ids in seat order. */
  order: string[];
  names: Record<string, string>;
  /** Dice each player has left: the score. */
  counts: Record<string, number>;
  /** This round's roll, by player id. Secret until a challenge. */
  dice: Record<string, number[]>;
  round: number;
  /** Index in `order` of the player to act. */
  turn: number;
  /** Goes up with every turn; an input carrying an older one arrived late and is dropped. */
  seq: number;
  bid: (Bid & { by: string }) | null;
  phase: 'bid' | 'reveal';
  reveal: Reveal | null;
  /** Who opens the next round. */
  starter: string;
  /** When the current phase times out, in server epoch ms. */
  deadline: number;
}

const totalDice = (s: State): number => s.order.reduce((n, id) => n + s.counts[id]!, 0);

function startTurn(s: State, ctx: Ctx): void {
  s.seq++;
  s.deadline = ctx.setTimer('turn', TURN_MS);
}

function startRound(s: State, ctx: Ctx): void {
  s.round++;
  s.dice = Object.fromEntries(
    s.order.map((id) => [id, Array.from({ length: s.counts[id]! }, () => 1 + Math.floor(ctx.rng() * 6)).sort()]),
  );
  s.bid = null;
  s.reveal = null;
  s.phase = 'bid';
  s.turn = Math.max(0, s.order.indexOf(s.starter));
  startTurn(s, ctx);
}

function placeBid(s: State, ctx: Ctx, playerId: string, bid: Bid): void {
  s.bid = { qty: bid.qty, face: bid.face, by: playerId };
  s.turn = (s.turn + 1) % s.order.length;
  ctx.fx('all', 'bid', { playerId });
  startTurn(s, ctx);
}

function challenge(s: State, ctx: Ctx, challenger: string): void {
  const { qty, face, by } = s.bid!;
  const count = s.order.reduce((n, id) => n + countFace(s.dice[id]!, face), 0);
  const loser = count >= qty ? challenger : by;
  s.counts[loser]! -= 1;
  s.reveal = {
    bid: { qty, face },
    bidder: by,
    challenger,
    count,
    loser,
    final: s.counts[loser] === 0,
    seats: [...s.order],
    dice: { ...s.dice },
  };
  s.starter = loser;
  s.phase = 'reveal';
  s.seq++;
  ctx.clearTimer('turn');
  s.deadline = ctx.setTimer('reveal', REVEAL_MS);
  ctx.fx('all', 'liar', { loser });
}

function publicView(s: State) {
  return {
    phase: s.phase,
    round: s.round,
    deadline: s.deadline,
    /** Seat order, with the dice each player holds this round. */
    players: (s.reveal?.seats ?? s.order).map((id) => ({ id, dice: (s.reveal?.dice ?? s.dice)[id]!.length })),
    names: s.names,
    turn: s.phase === 'bid' ? (s.order[s.turn] ?? null) : null,
    bid: s.bid,
    reveal: s.reveal,
  };
}

export const liarsDice = defineGame({
  id: 'liars-dice',
  name: "Liar's Dice",
  blurb: 'Your dice are secret. Bid on what is under every cup, or call the last bid a lie.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.discriminatedUnion('type', [
    z.object({
      type: z.literal('bid'),
      seq: z.number().int(),
      qty: z.number().int().min(1).max(40),
      face: z.number().int().min(FACES[0]).max(6),
    }),
    z.object({ type: z.literal('liar'), seq: z.number().int() }),
  ]),

  init(ctx, players): State {
    const dice = diceFor(players.length);
    const s: State = {
      order: players.map((p) => p.id),
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      counts: Object.fromEntries(players.map((p) => [p.id, dice])),
      dice: {},
      round: 0,
      turn: 0,
      seq: 0,
      bid: null,
      phase: 'bid',
      reveal: null,
      starter: players[Math.floor(ctx.rng() * players.length)]!.id,
      deadline: 0,
    };
    startRound(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    if (s.phase !== 'bid' || s.order[s.turn] !== playerId || input.seq !== s.seq) return;
    if (input.type === 'liar') {
      if (s.bid) challenge(s, ctx, playerId);
    } else if (input.qty <= totalDice(s) && raises(input, s.bid)) {
      placeBid(s, ctx, playerId, input);
    }
  },

  onTimer(s, ctx, name) {
    if (name === 'turn') {
      const playerId = s.order[s.turn]!;
      const bid = lowestRaise(s.bid, totalDice(s));
      if (bid) placeBid(s, ctx, playerId, bid);
      else challenge(s, ctx, playerId);
    } else if (name === 'reveal') {
      if (s.reveal?.final) ctx.end(s.counts);
      else startRound(s, ctx);
    }
  },

  onLeave(s, ctx, playerId) {
    const seat = s.order.indexOf(playerId);
    if (seat < 0) return;
    const acting = s.order[s.turn];
    s.order.splice(seat, 1);
    delete s.counts[playerId];
    delete s.dice[playerId];
    if (s.order.length < 2) {
      ctx.end(s.counts);
      return;
    }
    const next = s.order[seat % s.order.length]!;
    if (s.phase === 'reveal') {
      if (s.starter === playerId) s.starter = next;
      return;
    }
    // Their dice are gone, so the bids made so far no longer mean anything: deal the round again.
    s.starter = acting === playerId ? next : acting!;
    s.round--;
    startRound(s, ctx);
  },

  tvView: publicView,
  padView(s, playerId) {
    return {
      ...publicView(s),
      seq: s.seq,
      /** This player's own roll. */
      mine: s.dice[playerId] ?? [],
      total: totalDice(s),
    };
  },
});
