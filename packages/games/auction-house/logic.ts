import { game, swipe } from '@tapup/engine';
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
/** How long the sale plays on the TV: the paddles, then the hammer. */
export const REVEAL_MS = 5_500;
/** How long the TV then shows what the lot was really worth. */
export const WORTH_MS = 5_500;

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

interface Table {
  /** The players still in the game, in seat order. */
  ids: string[];
  /** Indexes into LOTS, one per round. */
  deck: number[];
  /** What each round's lot is really worth. Secret until its reveal. */
  worths: number[];
  /** From 1. */
  round: number;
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
const lootOf = ({ won }: Table, id: string) => won[id]!.reduce((sum, item) => sum + item.worth, 0);
const lotOf = ({ deck, round }: Table) => LOTS[deck[round - 1]!]!;
const worthOf = ({ worths, round }: Table) => worths[round - 1]!;

/** Highest bid wins; between equal bids, the one locked in first, then the one that was reached first. */
function sell({ ids, bids }: Table): string | undefined {
  return ids
    .filter((id) => bids[id]!.amount > 0)
    .sort((a, b) => {
      const x = bids[a]!;
      const y = bids[b]!;
      return y.amount - x.amount || Number(y.locked) - Number(x.locked) || x.at - y.at;
    })[0];
}

/** How a sale turned out for the buyer. */
export function verdict(paid: number, worth: number): { kind: 'over' | 'bargain' | 'fair'; text: string } {
  if (paid > worth) return { kind: 'over', text: `Overpaid by $${paid - worth}` };
  if (paid < worth) return { kind: 'bargain', text: `A bargain: $${worth - paid} up` };
  return { kind: 'fair', text: 'Paid a fair price' };
}

/** The bid one swipe up or down from `amount`, no more than the player can pay. */
export const bidStep = (amount: number, dir: 'up' | 'down', cash: number) => clamp(amount + (dir === 'up' ? STEP : -STEP), 0, cash - (cash % STEP));
export const bidText = (amount: number) => (amount > 0 ? `$${amount}` : 'Pass');

export const auctionHouse = game({
  id: 'auction-house',
  name: 'Auction House',
  blurb: 'Bid in secret on silly lots. The TV reveals who overpaid.',
  players: [2, 8],
})
  .table({
    deal(players, rng): Table {
      const deck = LOTS.map((_, i) => i);
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [deck[i], deck[j]] = [deck[j]!, deck[i]!];
      }
      const picked = deck.slice(0, ROUNDS);
      return {
        ids: players.map((p) => p.id),
        deck: picked,
        worths: picked.map((i) => {
          const { lo, hi } = LOTS[i]!;
          return lo + GRAIN * Math.floor(rng() * ((hi - lo) / GRAIN + 1));
        }),
        round: 0,
        bids: {},
        tips: {},
        cash: Object.fromEntries(players.map((p) => [p.id, WALLET])),
        won: Object.fromEntries(players.map((p) => [p.id, []])),
        sale: null,
      };
    },
    score: (table, playerId) => table.cash[playerId]! + lootOf(table, playerId),
    leave(table, playerId) {
      table.ids = table.ids.filter((id) => id !== playerId);
      delete table.bids[playerId];
      delete table.tips[playerId];
      delete table.cash[playerId];
      delete table.won[playerId];
    },
  })
  .phases({
    bid: {
      ms: BID_MS,
      controls: ['bid'],
      acts: ({ bids }, players, away) => players.filter((id) => !bids[id]!.locked && !away.includes(id)),
      start(table, ctx) {
        table.round += 1;
        table.sale = null;
        const { lo, hi } = lotOf(table);
        table.bids = Object.fromEntries(table.ids.map((id) => [id, { amount: 0, locked: false, at: ctx.now() }]));
        table.tips = Object.fromEntries(
          table.ids.map((id) => [id, clamp(snap(worthOf(table) + (ctx.rng() * 2 - 1) * TIP_SPREAD), lo, hi)]),
        );
      },
      end(table) {
        const worth = worthOf(table);
        const winner = sell(table);
        if (winner === undefined) {
          table.sale = { winner: null, paid: 0, worth };
          return;
        }
        const paid = table.bids[winner]!.amount;
        table.cash[winner]! -= paid;
        table.won[winner]!.push({ lot: table.deck[table.round - 1]!, worth });
        table.sale = { winner, paid, worth };
      },
      next: () => 'reveal',
    },
    reveal: { ms: REVEAL_MS, next: () => 'worth' },
    worth: { ms: WORTH_MS, next: ({ round, deck }) => (round < deck.length ? 'bid' : 'results') },
  })
  // Locking in is a stroke too: a stray touch must not close a bid.
  .control('bid', swipe('Up or down to bid, right to lock in', ['up', 'down']), ({ bids, cash }, playerId, dir, ctx) => {
    const bid = bids[playerId]!;
    if (dir === 'left') return;
    if (dir === 'right') bid.locked = true;
    else {
      const amount = bidStep(bid.amount, dir, cash[playerId]!);
      if (amount === bid.amount) return;
      bid.amount = amount;
    }
    bid.at = ctx.now();
  })
  .build({
    tv(table, { phase, since, deadline }) {
      const { name, pitch, lo, hi } = lotOf(table);
      return {
        round: table.round,
        rounds: table.deck.length,
        phase,
        since,
        /** When the bidding closes, or the next lot comes up. */
        deadline: phase === 'reveal' ? deadline + WORTH_MS : deadline,
        lot: { art: table.deck[table.round - 1]!, name, pitch, lo, hi },
        /** Who has locked in, never for how much. */
        locked: table.ids.filter((id) => table.bids[id]!.locked),
        /** Every bid by player id; null until the reveal. */
        bids: phase === 'bid' ? null : Object.fromEntries(table.ids.map((id) => [id, table.bids[id]!.amount])),
        sale: table.sale,
        cash: table.cash,
        /** What each player has bought, as rows of the lot art. */
        won: Object.fromEntries(table.ids.map((id) => [id, table.won[id]!.map((item) => item.lot)])),
        /** Worth of everything bought so far, including the lot being revealed: the TV holds it back until the price is shown. */
        loot: Object.fromEntries(table.ids.map((id) => [id, lootOf(table, id)])),
      };
    },
    phone({ bids, tips, cash, sale }, playerId, { phase }) {
      // The phone keeps the sale to itself until the TV has told the room.
      if (phase === 'reveal') return { note: 'Eyes on the TV…' };
      if (phase === 'worth' && sale) {
        if (sale.winner === playerId) return { big: `$${sale.worth}`, note: `You paid $${sale.paid}. ${verdict(sale.paid, sale.worth).text}` };
        return { big: `$${sale.worth}`, note: sale.winner === null ? 'Nobody bid' : `Sold for $${sale.paid}` };
      }
      const { amount, locked } = bids[playerId]!;
      return { big: bidText(amount), ahead: locked ? undefined : { amount, cash: cash[playerId]! }, note: locked ? 'Locked in' : `Secret tip: worth about $${tips[playerId]}. You have $${cash[playerId]}` };
    },
    ahead: true,
  });
