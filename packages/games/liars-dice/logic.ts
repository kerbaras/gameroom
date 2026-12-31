import { game, swipe, tap, type SwipeDir, type TableCtx } from '@tapup/engine';

/** A player who does not act in time gets the lowest raise made for them, so a pocketed phone never stalls the room. */
export const TURN_MS = 30_000;
/** How long everyone's dice stay face up on the TV after a challenge. */
export const REVEAL_MS = 9_000;
/** Ones count as every face, so they cannot be bid on. */
/**
 * The whole seconds left of a turn that ends at `until`. A TV whose clock runs behind the server's would count a
 * second more than the turn is long, so it stops at the turn's length.
 */
export const secondsLeft = (until: number, now: number) => Math.min(TURN_MS / 1000, Math.max(0, Math.ceil((until - now) / 1000)));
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

/**
 * The bid one swipe away from `bid`: up and down change how many dice, left and right the face. Only bids that raise
 * `over` are on the dial, so it returns `bid` itself when there is none that way.
 */
export function turnDial(bid: Bid, dir: SwipeDir, over: Bid | null, total: number): Bid {
  const open = (b: Bid) => b.qty >= 1 && b.qty <= total && raises(b, over);
  if (dir === 'left' || dir === 'right') {
    const face = FACES.find((f) => f === bid.face + (dir === 'right' ? 1 : -1));
    const next = face && { qty: bid.qty, face };
    return next && open(next) ? next : bid;
  }
  const qty = bid.qty + (dir === 'up' ? 1 : -1);
  // The face stays when it still makes a raise; otherwise the lowest one that does.
  const face = [bid.face, ...FACES].find((f) => open({ qty, face: f }));
  return face === undefined ? bid : { qty, face };
}

/** What a phone needs to turn its dial before the server has answered. */
export interface DialAhead {
  dial: Bid;
  over: Bid | null;
  total: number;
}
export const dialText = ({ qty, face }: Bid) => ({ big: `${qty} ×`, die: face });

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

interface Table {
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
  /** What the player to act has on their dial; null when no bid is left to make. */
  dial: Bid | null;
  bid: (Bid & { by: string }) | null;
  reveal: Reveal | null;
  /** Who opens the next round. */
  starter: string;
  /**
   * What ends the turn before its time: the player acted, someone left and the round is dealt again,
   * or the turn was passed over a player whose phone is gone.
   */
  over: 'acted' | 'redeal' | 'passed' | null;
}

const inTurn = ({ order, turn }: Table): string => order[turn]!;
/**
 * Whether the turn passes over the player to act: their phone is `away`, and the next player who is here
 * did not make the bid that stands. Nobody raises or calls their own bid: for that the gone player's clock runs out.
 */
function passedOver(table: Table, away: string[]): boolean {
  const { order, turn, bid } = table;
  if (!away.includes(order[turn]!)) return false;
  const next = order.map((_, i) => order[(turn + 1 + i) % order.length]!).find((id) => !away.includes(id));
  return next !== undefined && next !== bid?.by;
}
const totalDice = ({ order, counts }: Table): number => order.reduce((n, id) => n + counts[id]!, 0);

function deal(table: Table, ctx: TableCtx): void {
  table.round += 1;
  table.dice = Object.fromEntries(
    table.order.map((id) => [id, Array.from({ length: table.counts[id]! }, () => 1 + Math.floor(ctx.rng() * 6)).sort()]),
  );
  table.bid = null;
  table.reveal = null;
  table.turn = Math.max(0, table.order.indexOf(table.starter));
}

function startTurn(table: Table): void {
  table.over = null;
  table.dial = lowestRaise(table.bid, totalDice(table));
}

function placeBid(table: Table, bid: Bid, ctx: TableCtx): void {
  const by = inTurn(table);
  table.over = 'acted';
  table.bid = { ...bid, by };
  table.turn = (table.turn + 1) % table.order.length;
  ctx.fx('all', 'bid', { playerId: by });
}

function challenge(table: Table, ctx: TableCtx): void {
  const { qty, face, by } = table.bid!;
  const challenger = inTurn(table);
  const count = table.order.reduce((n, id) => n + countFace(table.dice[id]!, face), 0);
  const loser = count >= qty ? challenger : by;
  table.over = 'acted';
  table.counts[loser]! -= 1;
  table.reveal = {
    bid: { qty, face },
    bidder: by,
    challenger,
    count,
    loser,
    final: table.counts[loser] === 0,
    seats: [...table.order],
    dice: { ...table.dice },
  };
  table.starter = loser;
  ctx.fx('all', 'liar', { loser });
}

/** One player's turn. What they can do in it depends on the bid that stands, so there is a phase for each case. */
const turn = {
  ms: TURN_MS,
  acts: (table: Table, _: string[], away: string[]) => (table.over || passedOver(table, away) ? [] : [inTurn(table)]),
  start: startTurn,
  end(table: Table, ctx: TableCtx) {
    if (table.over) return;
    // No bid is made for a player whose phone is gone, and they call nobody a liar: they keep their dice.
    if (passedOver(table, ctx.away)) {
      table.over = 'passed';
      table.turn = (table.turn + 1) % table.order.length;
    }
    else if (table.dial) placeBid(table, lowestRaise(table.bid, totalDice(table))!, ctx);
    else challenge(table, ctx);
  },
  next(table: Table) {
    if (table.over === 'redeal') return 'open';
    if (table.reveal) return 'reveal';
    if (!table.bid) return 'open';
    return lowestRaise(table.bid, totalDice(table)) ? 'raise' : 'call';
  },
} as const;

export const liarsDice = game({
  id: 'liars-dice',
  name: "Liar's Dice",
  blurb: 'Your dice are secret. Bid on what is under every cup, or call the last bid a lie.',
  players: [2, 8],
})
  .table({
    deal: (players, rng): Table => ({
      order: players.map((p) => p.id),
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      counts: Object.fromEntries(players.map((p) => [p.id, diceFor(players.length)])),
      dice: {},
      round: 0,
      turn: 0,
      dial: null,
      bid: null,
      reveal: null,
      starter: players[Math.floor(rng() * players.length)]!.id,
      over: null,
    }),
    score: ({ counts }, playerId) => counts[playerId]!,
    // Dice only ever go down, so the dice a player walks away with are not a score: the last ones in outrank them.
    kept: () => 0,
    leave(table, playerId, phase) {
      const seat = table.order.indexOf(playerId);
      const acting = inTurn(table);
      table.order.splice(seat, 1);
      delete table.counts[playerId];
      delete table.dice[playerId];
      const next = table.order[seat % table.order.length]!;
      if (phase === 'reveal') {
        if (table.starter === playerId) table.starter = next;
        return;
      }
      // Their dice are gone, so the bids made so far no longer mean anything: deal the round again.
      table.starter = acting === playerId ? next : acting;
      table.round -= 1;
      table.over = 'redeal';
    },
  })
  .phases({
    /** The first turn of a round: there is no bid to call yet. */
    open: {
      ...turn,
      controls: ['dial', 'bid'],
      start(table, ctx) {
        // The round is still to open when its opener was passed over: the dice stay as they were rolled.
        if (table.over !== 'passed') deal(table, ctx);
        startTurn(table);
      },
    },
    raise: { ...turn, controls: ['dial', 'bid', 'liar'] },
    /** The bid that stands is the highest there is. */
    call: { ...turn, controls: ['liar'] },
    reveal: { ms: REVEAL_MS, next: ({ reveal }) => (reveal!.final ? 'results' : 'open') },
  })
  .control('dial', swipe('Swipe up or across', ['up', 'right']), (table, _, dir) => {
    table.dial = turnDial(table.dial!, dir, table.bid, totalDice(table));
  })
  .control('bid', tap('Tap to bid', { careful: true }), (table, _, __, ctx) => placeBid(table, table.dial!, ctx))
  .control('liar', tap('Liar!'), (table, _, __, ctx) => challenge(table, ctx))
  .build({
    tv: (table, { phase, deadline }) => ({
      phase: phase === 'reveal' ? phase : 'bid',
      round: table.round,
      deadline,
      /** Seat order, with the dice each player holds this round. */
      players: (table.reveal?.seats ?? table.order).map((id) => ({ id, dice: (table.reveal?.dice ?? table.dice)[id]!.length })),
      names: table.names,
      turn: phase === 'reveal' ? null : inTurn(table),
      bid: table.bid,
      reveal: table.reveal,
    }),
    phone(table, playerId, { phase }) {
      const { bid, dial, reveal, names } = table;
      const hand = (table.dice[playerId] ?? []).map((face) => ({ face, lit: !!reveal && countFace([face], reveal.bid.face) > 0 }));
      const who = (id: string) => (id === playerId ? 'You' : names[id]!);
      if (phase === 'reveal' && reveal) {
        const lost = reveal.loser === playerId ? 'You lose a die' : `${names[reveal.loser]} loses a die`;
        return { hand, big: `${reveal.count} ×`, die: reveal.bid.face, note: `The bid was ${reveal.bid.qty}. ${lost}` };
      }
      if (inTurn(table) !== playerId) {
        const now = `${names[inTurn(table)]}'s turn`;
        return bid ? { hand, big: `${bid.qty} ×`, die: bid.face, note: `${who(bid.by)} bid. ${now}` } : { hand, note: `${now} to open` };
      }
      if (!dial) return { hand, big: `${bid!.qty} ×`, die: bid!.face, note: 'No higher bid is left', buzz: true };
      const last = bid ? `Beat ${names[bid.by]}'s ${bid.qty} × ${bid.face}` : 'You open. Ones are wild';
      const ahead: DialAhead = { dial, over: bid, total: totalDice(table) };
      return { hand, ...dialText(dial), note: last, buzz: true, ahead };
    },
    ahead: true,
  });
