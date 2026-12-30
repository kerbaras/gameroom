import { z } from 'zod';
import { defineGame, type Ctx, type Player } from '@tapup/engine/game-sdk';
import { LOTS } from './lots';

export const ROUNDS = 6;
/** What every player starts with, in dollars. */
export const WALLET = 100;
/** One swipe on the phone moves a bid by this much. */
export const STEP = 10;
/** Worths and tips fall on this grid. */
const GRAIN = 5;
/** How far a player's private tip can be from the lot's real worth. */
export const TIP_SPREAD = 15;
/** Bidding closes after this long even if someone has not locked in, so a pocketed phone never stalls the room. */
export const BID_MS = 25_000;
/** How long the reveal plays on the TV: the paddles, the hammer, then what the lot was really worth. */
export const REVEAL_MS = 11_000;

interface Bid {
  amount: number;
  locked: boolean;
  /** When the amount last changed or was locked in: the earlier of two equal bids wins. */
  at: number;
}

interface Sale {
  /** Null when nobody bid. */
  winner: string | null;
  paid: number;
  worth: number;
}

interface State {
  ids: string[];
  /** Indexes into LOTS, one per round. */
  deck: number[];
  /** What each round's lot is really worth. Secret until its reveal. */
  worths: number[];
  round: number;
  phase: 'bid' | 'reveal';
  /** When the current phase started and when it times out, in server epoch ms. */
  since: number;
  deadline: number;
  bids: Record<string, Bid>;
  /** Each player's private hint for the lot on the block. */
  tips: Record<string, number>;
  cash: Record<string, number>;
  /** Indexes into LOTS of what each player has bought, with what each turned out to be worth. */
  won: Record<string, Array<{ lot: number; worth: number }>>;
  sale: Sale | null;
}

const snap = (n: number) => Math.round(n / GRAIN) * GRAIN;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const lootOf = (s: State, id: string) => (s.won[id] ?? []).reduce((sum, item) => sum + item.worth, 0);

/** Cash in hand plus the real worth of everything bought. */
function scores(s: State): Record<string, number> {
  return Object.fromEntries(s.ids.map((id) => [id, s.cash[id]! + lootOf(s, id)]));
}

function startRound(s: State, ctx: Ctx): void {
  const lot = LOTS[s.deck[s.round]!]!;
  const worth = s.worths[s.round]!;
  s.phase = 'bid';
  s.sale = null;
  s.since = ctx.now();
  s.bids = Object.fromEntries(s.ids.map((id) => [id, { amount: 0, locked: false, at: s.since }]));
  s.tips = Object.fromEntries(
    s.ids.map((id) => [id, clamp(snap(worth + (ctx.rng() * 2 - 1) * TIP_SPREAD), lot.lo, lot.hi)]),
  );
  s.deadline = ctx.setTimer('bid', BID_MS);
}

function reveal(s: State, ctx: Ctx): void {
  ctx.clearTimer('bid');
  const worth = s.worths[s.round]!;
  // Highest bid wins; between equal bids, the one locked in first, then the one that was reached first.
  const best = s.ids
    .filter((id) => s.bids[id]!.amount > 0)
    .sort((a, b) => {
      const x = s.bids[a]!;
      const y = s.bids[b]!;
      return y.amount - x.amount || Number(y.locked) - Number(x.locked) || x.at - y.at;
    })[0];
  if (best === undefined) s.sale = { winner: null, paid: 0, worth };
  else {
    const paid = s.bids[best]!.amount;
    s.cash[best]! -= paid;
    s.won[best]!.push({ lot: s.deck[s.round]!, worth });
    s.sale = { winner: best, paid, worth };
  }
  s.phase = 'reveal';
  s.since = ctx.now();
  s.deadline = ctx.setTimer('reveal', REVEAL_MS);
}

const allLocked = (s: State) => s.ids.every((id) => s.bids[id]!.locked);

function shared(s: State) {
  const lot = LOTS[s.deck[s.round]!]!;
  return {
    round: s.round + 1,
    rounds: s.deck.length,
    phase: s.phase,
    since: s.since,
    deadline: s.deadline,
    lot: { art: s.deck[s.round]!, name: lot.name, pitch: lot.pitch, lo: lot.lo, hi: lot.hi },
  };
}

export const auctionHouse = defineGame({
  id: 'auction-house',
  name: 'Auction House',
  blurb: 'Bid in secret on silly lots. The TV reveals who overpaid.',
  minPlayers: 2,
  maxPlayers: 8,
  /** The whole bid every time, never a change to it, so a message that is lost or arrives twice does no harm. */
  input: z.object({
    bid: z.number().int().min(0).max(WALLET).multipleOf(STEP),
    lock: z.boolean(),
  }),

  init(ctx, players: Player[]): State {
    const deck = LOTS.map((_, i) => i);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(ctx.rng() * (i + 1));
      [deck[i], deck[j]] = [deck[j]!, deck[i]!];
    }
    const picked = deck.slice(0, ROUNDS);
    const s: State = {
      ids: players.map((p) => p.id),
      deck: picked,
      worths: picked.map((i) => {
        const { lo, hi } = LOTS[i]!;
        return lo + GRAIN * Math.floor(ctx.rng() * ((hi - lo) / GRAIN + 1));
      }),
      round: 0,
      phase: 'bid',
      since: 0,
      deadline: 0,
      bids: {},
      tips: {},
      cash: Object.fromEntries(players.map((p) => [p.id, WALLET])),
      won: Object.fromEntries(players.map((p) => [p.id, []])),
      sale: null,
    };
    startRound(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    const bid = s.bids[playerId];
    if (s.phase !== 'bid' || !bid || bid.locked) return;
    const amount = Math.min(input.bid, s.cash[playerId]! - (s.cash[playerId]! % STEP));
    if (amount !== bid.amount || input.lock) bid.at = ctx.now();
    bid.amount = amount;
    bid.locked = input.lock;
    if (allLocked(s)) reveal(s, ctx);
  },

  onTimer(s, ctx, name) {
    if (name === 'bid') reveal(s, ctx);
    else if (name === 'reveal') {
      if (s.round + 1 >= s.deck.length) ctx.end(scores(s));
      else {
        s.round += 1;
        startRound(s, ctx);
      }
    }
  },

  onLeave(s, ctx, playerId) {
    const at = s.ids.indexOf(playerId);
    if (at < 0) return;
    s.ids.splice(at, 1);
    delete s.bids[playerId];
    delete s.tips[playerId];
    delete s.cash[playerId];
    delete s.won[playerId];
    if (s.ids.length < 2) ctx.end(scores(s));
    else if (s.phase === 'bid' && allLocked(s)) reveal(s, ctx);
  },

  tvView(s) {
    const revealed = s.phase === 'reveal';
    return {
      ...shared(s),
      /** Who has locked in, never for how much. */
      locked: s.ids.filter((id) => s.bids[id]!.locked),
      /** Every bid by player id; null until the reveal. */
      bids: revealed ? Object.fromEntries(s.ids.map((id) => [id, s.bids[id]!.amount])) : null,
      sale: s.sale,
      cash: s.cash,
      /** What each player has bought, as rows of the lot art. */
      won: Object.fromEntries(s.ids.map((id) => [id, s.won[id]!.map((item) => item.lot)])),
      /** Worth of everything bought so far, including the lot being revealed: the TV holds it back until the price is shown. */
      loot: Object.fromEntries(s.ids.map((id) => [id, lootOf(s, id)])),
    };
  },

  padView(s, playerId) {
    const bid = s.bids[playerId];
    return {
      ...shared(s),
      playing: bid !== undefined,
      bid: bid?.amount ?? 0,
      locked: bid?.locked ?? false,
      tip: s.tips[playerId] ?? 0,
      cash: s.cash[playerId] ?? 0,
      waitingFor: s.ids.filter((id) => !s.bids[id]!.locked).length,
      sale: s.sale && { ...s.sale, mine: s.sale.winner === playerId },
    };
  },
});
