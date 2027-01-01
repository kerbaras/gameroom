import { game, swipe, tap, type SwipeDir, type TableCtx } from '@tapup/engine';

/** A turn passes if its player does not flip a card in time, so a pocketed phone never stalls the room. */
export const TURN_MS = 20_000;
/** How long a missed pair stays face up for everyone to memorize. */
export const MISS_MS = 2_500;
/** How long the TV says that a player ran out of time, before the turn moves on. */
export const LATE_MS = 1_500;
/** The finished board stays on the TV this long before the results. */
export const DONE_MS = 2_500;

/** The creatures on the cards, from the Sunset Club kit; `art/faces.png` has a row for each, in this order. */
export const FACES = [
  'corgi', 'tabby', 'chick', 'turtle', 'bluebird', 'bee', 'koi', 'shark', 'bat', 'jelly', 'imp', 'mimic',
  'gull', 'beetle', 'spider', 'puffer', 'drone', 'wisp',
] as const;
/** The first this many creatures have a twin in the opposite colours; `art/twins.png` has a row for each. */
export const TWINS = 12;
/** A twin's name on the TV: its creature's name and this. */
export const TWIN = ' twin';
const faceName = (face: number) => (face < FACES.length ? FACES[face]! : FACES[face - FACES.length]! + TWIN);

/** Cards sit in this many rows on the TV, unless the level lays out more. */
export const ROWS = 4;

/** More players, more cards: 16, 20 or 24. */
export const pairsFor = (players: number): number => (players <= 3 ? 8 : players <= 5 ? 10 : 12);

/** A level is a board: how many pairs lie on it, in how many rows, and which creatures are on them. */
interface Board {
  rows: (players: number) => number;
  pairs: (players: number) => number;
  /** A twin of every creature lies on the board too, and a pair is two cards of the same creature in the same colours. */
  twins: boolean;
}

export const LEVELS: Array<{ id: string; name: string; is: Board }> = [
  { id: 'classic', name: 'Classic', is: { rows: () => ROWS, pairs: pairsFor, twins: false } },
  // 30 cards, or 36 from four players on: every creature of the kit is on the largest board.
  { id: 'big-board', name: 'Big Board', is: { rows: (players) => (players <= 3 ? 5 : 6), pairs: (players) => (players <= 3 ? 15 : 18), twins: false } },
  { id: 'look-alikes', name: 'Look-alikes', is: { rows: () => ROWS, pairs: pairsFor, twins: true } },
];

/** The faces of a board's pairs. With twins, half as many creatures drawn at random, each with its twin. */
function facesOf(pairs: number, twins: boolean, rng: () => number): number[] {
  if (!twins) return Array.from({ length: pairs }, (_, face) => face);
  const creatures = Array.from({ length: TWINS }, (_, face) => face);
  for (let i = creatures.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [creatures[i], creatures[j]] = [creatures[j]!, creatures[i]!];
  }
  return creatures.slice(0, pairs / 2).flatMap((face) => [face, face + FACES.length]);
}

/**
 * Where a swipe takes the cursor, among the cards still face down. Left and right walk them in reading
 * order, running on into the next row, so sideways swipes alone reach every one of them however few are
 * left. Up and down take the nearest one that way, in the same column when there is one. Returns `from`
 * when nothing lies that way.
 */
export function step(open: readonly boolean[], from: number, dir: SwipeDir, rows = ROWS): number {
  if (dir === 'right') {
    const next = open.indexOf(true, from + 1);
    return next < 0 ? from : next;
  }
  if (dir === 'left') {
    const previous = from > 0 ? open.lastIndexOf(true, from - 1) : -1;
    return previous < 0 ? from : previous;
  }
  const columns = open.length / rows;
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

interface Card {
  /** A creature of `FACES`, or the twin of the creature that many before it. */
  face: number;
  /** Player id of whoever matched it, or null while it is still in play. */
  owner: string | null;
}

interface Table {
  cards: Card[];
  /** How many rows the cards lie in. A game dealt before boards had levels has none, and lies in `ROWS`. */
  rows?: number;
  /** Unmatched cards currently face up: at most two. */
  up: number[];
  /** Player ids in turn order. */
  order: string[];
  turn: number;
  names: Record<string, string>;
  scores: Record<string, number>;
  /** The card each player points at; a player who has not moved yet is on the first card. */
  cursors: Record<string, number>;
}

const inTurn = ({ order, turn }: Table) => order[turn]!;
const isOpen = ({ cards, up }: Table) => cards.map((card, i) => card.owner === null && !up.includes(i));
const isCleared = ({ cards }: Table) => cards.every((card) => card.owner !== null);

/** The player in turn starts on a card they can flip: the one they pointed at last may have been taken since. */
function point(table: Table): void {
  const playerId = inTurn(table);
  const open = isOpen(table);
  const at = table.cursors[playerId] ?? 0;
  if (open[at]) return;
  const after = open.indexOf(true, at);
  const next = after < 0 ? open.indexOf(true) : after;
  if (next >= 0) table.cursors[playerId] = next;
}

/** Whether the turn passes over the player in turn: their phone is `away`. */
const passedOver = (table: Table, away: string[]): boolean => away.includes(inTurn(table));

/** The turn goes to the next player whose phone is here; one whose phone is gone keeps their seat and pairs. */
function passTurn(table: Table, { away }: Pick<TableCtx, 'away'>): void {
  table.up = [];
  const seats = table.order.length;
  const steps = Array.from({ length: seats }, (_, i) => i + 1);
  const step = steps.find((n) => !away.includes(table.order[(table.turn + n) % seats]!)) ?? 1;
  table.turn = (table.turn + step) % seats;
  point(table);
}

function flip(table: Table, playerId: string, ctx: TableCtx): void {
  const at = table.cursors[playerId] ?? 0;
  if (!isOpen(table)[at]) return;
  table.up.push(at);
  // A second card, or another go after a pair, gets a whole turn of its own.
  ctx.again();
  if (table.up.length < 2) return;
  const [first, second] = table.up.map((i) => table.cards[i]!) as [Card, Card];
  if (first.face !== second.face) {
    ctx.fx('all', 'miss', { playerId });
    return;
  }
  first.owner = second.owner = playerId;
  table.scores[playerId]! += 1;
  table.up = [];
  ctx.fx('all', 'match', { playerId });
}

export const memoryMatch = game({
  id: 'memory-match',
  name: 'Memory Match',
  blurb: 'Take turns flipping two cards. Find a pair, keep it and go again.',
  players: [2, 8],
})
  .levels(LEVELS)
  .table((board) => ({
    deal(players, rng): Table {
      const pairs = board.pairs(players.length);
      const faces = facesOf(pairs, board.twins, rng);
      const cards: Card[] = Array.from({ length: pairs * 2 }, (_, i) => ({ face: faces[i % pairs]!, owner: null }));
      for (let i = cards.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [cards[i], cards[j]] = [cards[j]!, cards[i]!];
      }
      return {
        cards,
        rows: board.rows(players.length),
        up: [],
        order: players.map((p) => p.id),
        turn: Math.floor(rng() * players.length),
        names: Object.fromEntries(players.map((p) => [p.id, p.name])),
        scores: Object.fromEntries(players.map((p) => [p.id, 0])),
        cursors: {},
      };
    },
    score: ({ scores }, playerId) => scores[playerId]!,
    leave(table, playerId, phase, ctx) {
      const seat = table.order.indexOf(playerId);
      const wasTurn = seat === table.turn;
      table.order.splice(seat, 1);
      delete table.scores[playerId];
      // A miss or a time-out they leave behind stays up for its time, and then passes the turn to whoever is next.
      if (seat < table.turn || (wasTurn && (phase === 'miss' || phase === 'late'))) table.turn -= 1;
      else if (wasTurn) {
        table.up = [];
        table.turn %= table.order.length || 1;
        if (table.order.length) point(table);
        if (phase === 'pick') ctx.again();
      }
    },
  }))
  .phases({
    pick: {
      ms: TURN_MS,
      controls: ['move', 'flip'],
      acts: (table, _, away) => (table.up.length === 2 || isCleared(table) || passedOver(table, away) ? [] : [inTurn(table)]),
      // Nobody is left to act once two cards are up, the board is cleared or the phone in turn is gone: anything else is the clock running out.
      next: (table) => (isCleared(table) ? 'done' : table.up.length === 2 ? 'miss' : 'late'),
    },
    miss: { ms: MISS_MS, end: passTurn, next: () => 'pick' },
    late: { ms: LATE_MS, end: passTurn, next: () => 'pick' },
    done: { ms: DONE_MS, next: () => 'results' },
  })
  .control('move', swipe('Swipe to a card'), (table, playerId, dir) => {
    table.cursors[playerId] = step(isOpen(table), table.cursors[playerId] ?? 0, dir, table.rows);
  })
  .control('flip', tap('Tap to flip it'), (table, playerId, _, ctx) => flip(table, playerId, ctx))
  .build({
    tv: (table, { phase, deadline }) => ({
      cards: table.cards.map((card, i) => ({
        face: card.owner !== null || table.up.includes(i) ? faceName(card.face) : null,
        owner: card.owner,
      })),
      rows: table.rows ?? ROWS,
      turn: phase === 'done' ? null : (table.order[table.turn] ?? null),
      /** Where the player whose turn it is points, so the room can watch them choose. */
      cursor: phase === 'pick' ? (table.cursors[inTurn(table)] ?? 0) : null,
      phase,
      deadline,
      scores: table.scores,
    }),
    // The phone never shows the table: the player watches the TV.
    phone(table, playerId, { phase }) {
      if (phase === 'done') return { note: 'All pairs found!' };
      if (phase === 'miss') return { note: 'No match. Remember them!' };
      if (phase === 'late') return { note: 'Out of time' };
      if (inTurn(table) === playerId) return { note: 'Your turn', buzz: true };
      return { note: `${table.names[inTurn(table)]}'s turn. Watch the TV` };
    },
  });
