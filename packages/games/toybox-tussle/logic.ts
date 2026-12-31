import { game, swipe, tap, type SwipeDir } from '@tapup/engine';
import { MAPS, type ToyMap } from './maps';

/** A turn that runs out draws toys (or passes), so a pocketed phone never stalls the room. */
export const TURN_MS = 30_000;
/** The finished board stays on the TV this long before the results. */
export const DONE_MS = 4_000;
/** A Tabby keeps the turn, and a hurried second tap is not a second move. */
export const DOUBLE_TAP_MS = 500;
/** What the player who opens is dealt. Everyone after them gets one toy more, which makes up for moving later. */
export const HAND_START = 3;
export const HAND_MAX = 5;
export const DRAW = 2;
/** Stars a player needs to win without reaching another toy box. */
export const STARS_TO_WIN = 8;

/** The six toys, weakest first. A toy's strength is its place in this list plus one. */
export const TOYS = [
  { id: 'chick', name: 'Chick', power: 'Sneaky: lands on any toy', copies: 3 },
  { id: 'jelly', name: 'Jelly', power: 'Lucky: draw a toy', copies: 4 },
  { id: 'tabby', name: 'Tabby', power: 'Quick: play again', copies: 3 },
  { id: 'corgi', name: 'Corgi', power: '', copies: 4 },
  { id: 'turtle', name: 'Turtle', power: '', copies: 3 },
  { id: 'mimic', name: 'Mimic', power: '', copies: 2 },
] as const;
const SNEAKY = 1;
const LUCKY = 2;
const QUICK = 3;

interface Piece {
  /** Whose it is: the index of their toy box. */
  side: number;
  /** Strength, 1 to 6. */
  toy: number;
}

/** What the player whose turn it is holds over the mat: the bag, or a toy and the spot it points at (none when the toy has nowhere to go). */
type Aim = 'bag' | { toy: number; node: number | null };

/** A card the player may hold, the spots it may go with the toy on each, and the spot it points at first. */
interface Choice {
  card: number | 'bag';
  spots: Array<{ node: number; box: boolean; top: Piece | null }>;
  first: number | null;
}
/** What a phone needs to turn its card before the server has answered. */
export interface AimAhead {
  choices: Choice[];
  aim: Aim;
}

/** What one phone draws of its player's own toys. */
export interface ToyHand {
  side: number;
  /** The different cards in the hand, and the bag while the player may draw. */
  cards: Array<{ card: number | 'bag'; copies: number }>;
  /** The card held over the mat; null while the player waits. */
  held: number | 'bag' | null;
  node: number | null;
  /** The aimed spot for a screen reader: which of how many, and the toy on it. */
  spot: { at: number; of: number; box: boolean; top: Piece | null } | null;
}

interface Table {
  /** Who plays from each toy box, clockwise in turn order; null once they have left. */
  sides: Array<string | null>;
  /** The toy on top of each node; the toy boxes stay null. */
  spots: Array<Piece | null>;
  /** Which side took each patch's stars. */
  patches: Array<number | null>;
  stars: number[];
  bags: number[][];
  /** The side whose turn it is. */
  side: number;
  hands: Record<string, number[]>;
  aim: Aim;
  /** How this turn ended: the turn passes on, or a Tabby plays again. Null while its player has yet to move. */
  moved: 'on' | 'again' | null;
  /** When a player who plays again made the move that let them. */
  again: number | null;
  /** What just happened, for the TV to say. */
  last: { by: string; kind: 'draw' | 'place' | 'cover' | 'pass'; toy?: number; covered?: number; node?: number; stars?: number } | null;
  /** Turns in a row that ran out with nothing to draw; a room that has stopped playing ends on stars. */
  passes: number;
  winner: number | null;
  /** How the game ended. */
  ending: 'box' | 'stars' | 'stuck' | 'left' | null;
}

const mapOf = (s: Table): ToyMap => MAPS[s.sides.length]!;
const sideOf = (s: Table, playerId: string): number => s.sides.indexOf(playerId);
const current = (s: Table): string => s.sides[s.side]!;
/** The toy boxes a side can storm. */
const rivalHomes = (s: Table, side: number): number[] => mapOf(s).homes.filter((_, i) => i !== side && s.sides[i] !== null);

/** The nodes a side may build from: its toy box and every toy of its own linked to it by its own toys. */
function supplied(s: Table, side: number): Set<number> {
  const { homes, neighbours } = mapOf(s);
  const seen = new Set([homes[side]!]);
  for (const n of seen) for (const next of neighbours[n]!) if (s.spots[next]?.side === side) seen.add(next);
  return seen;
}

/** Every node this toy may be dropped on: next to the side's supplied toys, and empty, holding a weaker toy or a rival's toy box. */
export function targets(s: Table, side: number, toy: number): number[] {
  const { homes, nodes, neighbours } = mapOf(s);
  const base = supplied(s, side);
  const rivals = rivalHomes(s, side);
  return nodes.map((_, n) => n).filter((n) => {
    if (!neighbours[n]!.some((m) => base.has(m))) return false;
    if (homes.includes(n)) return rivals.includes(n);
    const top = s.spots[n];
    return !top || top.toy < toy || (toy === SNEAKY && top.toy !== SNEAKY);
  });
}

function drawInto(s: Table, rng: () => number, playerId: string, count: number): number {
  const bag = s.bags[sideOf(s, playerId)]!;
  const hand = s.hands[playerId]!;
  let drawn = 0;
  while (drawn < count && bag.length > 0 && hand.length < HAND_MAX) {
    hand.push(bag.splice(Math.floor(rng() * bag.length), 1)[0]!);
    drawn++;
  }
  hand.sort((a, b) => a - b);
  return drawn;
}

const canDraw = (s: Table, playerId: string): boolean =>
  s.bags[sideOf(s, playerId)]!.length > 0 && s.hands[playerId]!.length < HAND_MAX;

const canAct = (s: Table, playerId: string): boolean =>
  canDraw(s, playerId) || s.hands[playerId]!.some((toy) => targets(s, sideOf(s, playerId), toy).length > 0);

function finish(s: Table, winner: number | null, ending: Table['ending']): void {
  s.winner = winner;
  s.ending = ending;
}

/** Ends the game on stars when nobody can move any more. */
function finishStuck(s: Table): void {
  const playing = s.sides.flatMap((playerId, side) => (playerId === null ? [] : [side]));
  const most = Math.max(...playing.map((side) => s.stars[side]!));
  const ahead = playing.filter((side) => s.stars[side] === most);
  // Nobody who left ranks above the ones ahead.
  if (s.stars.some((stars, side) => stars > 0 && stars >= most && s.sides[side] === null)) for (const side of ahead) s.stars[side] = STARS_TO_WIN;
  finish(s, ahead.length === 1 ? ahead[0]! : null, 'stuck');
}

/** Hands the turn clockwise to the next player who can do something. */
function nextTurn(s: Table): void {
  const count = s.sides.length;
  for (let k = 1; k <= count; k++) {
    const side = (s.side + k) % count;
    const playerId = s.sides[side];
    if (playerId && canAct(s, playerId)) {
      s.side = side;
      return;
    }
  }
  finishStuck(s);
}

/** Gives a side the stars of every patch it now holds all corners of. */
function claimPatches(s: Table, side: number): number {
  const { homes, patches } = mapOf(s);
  let won = 0;
  patches.forEach((patch, i) => {
    if (s.patches[i] !== null) return;
    if (patch.corners.every((n) => n === homes[side] || s.spots[n]?.side === side)) {
      s.patches[i] = side;
      won += patch.stars;
    }
  });
  // The count stops at the goal: a last patch worth more than the gems still missing does not read "10 / 8".
  s.stars[side] = Math.min(STARS_TO_WIN, s.stars[side]! + won);
  return won;
}

/** The cards a player goes through: copies of a toy share one, and the bag is the last whenever it can be drawn from. */
const cardsOf = (s: Table, playerId: string): Array<number | 'bag'> => [...new Set(s.hands[playerId]), ...(canDraw(s, playerId) ? (['bag'] as const) : [])];

/** The cards a player goes through and where each may go: top to bottom the way the TV shows it, starting at the spot fewest steps from a rival's toy box. */
function choicesOf(s: Table, playerId: string): Choice[] {
  const { homes, nodes, steps } = mapOf(s);
  const rivals = rivalHomes(s, s.side);
  const reach = (n: number) => Math.min(...rivals.map((home) => steps[home]![n]!));
  return cardsOf(s, playerId).map((card) => {
    const spots = card === 'bag' ? [] : targets(s, s.side, card).sort((a, b) => nodes[a]![1] - nodes[b]![1] || nodes[a]![0] - nodes[b]![0]);
    const first = spots.reduce<number | null>((best, n) => (best === null || reach(n) < reach(best) ? n : best), null);
    return { card, spots: spots.map((node) => ({ node, box: homes.includes(node), top: s.spots[node] ?? null })), first };
  });
}

const holding = ({ card, first }: Choice): Aim => (card === 'bag' ? card : { toy: card, node: first });
const chosen = (choices: Choice[], aim: Aim) => choices.find(({ card }) => card === (aim === 'bag' ? aim : aim.toy))!;
const stepped = <T>(items: T[], from: T, by: number): T => items[(items.indexOf(from) + by + items.length) % items.length]!;

/** The aim after one swipe: across for another card, up or down for another spot. */
export function turnAim({ choices, aim }: AimAhead, dir: SwipeDir): Aim {
  const choice = chosen(choices, aim);
  if (dir === 'left' || dir === 'right') return holding(stepped(choices, choice, dir === 'right' ? 1 : -1));
  if (aim === 'bag' || aim.node === null) return aim;
  return { ...aim, node: stepped(choice.spots.map(({ node }) => node), aim.node, dir === 'down' ? 1 : -1) };
}

/** What the phone says and draws of the aim. */
export const aimNote = (aim: Aim) => (aim !== 'bag' && aim.node === null ? 'Nowhere to drop this one' : 'Your turn');
export function aimScene({ choices, aim }: AimAhead): Pick<ToyHand, 'held' | 'node' | 'spot'> {
  if (aim === 'bag') return { held: aim, node: null, spot: null };
  const { spots } = chosen(choices, aim);
  const at = spots.findIndex(({ node }) => node === aim.node);
  return { held: aim.toy, node: aim.node, spot: at < 0 ? null : { at: at + 1, of: spots.length, box: spots[at]!.box, top: spots[at]!.top } };
}

function place(s: Table, playerId: string, toy: number, node: number, rng: () => number): void {
  const { side } = s;
  const hand = s.hands[playerId]!;
  hand.splice(hand.indexOf(toy), 1);
  s.passes = 0;
  s.moved = 'on';
  if (mapOf(s).homes.includes(node)) {
    s.last = { by: playerId, kind: 'place', toy, node };
    s.stars[side] = Math.max(s.stars[side]!, STARS_TO_WIN);
    return finish(s, side, 'box');
  }
  const covered = s.spots[node];
  s.spots[node] = { side, toy };
  const stars = claimPatches(s, side);
  s.last = { by: playerId, kind: covered ? 'cover' : 'place', toy, covered: covered?.toy, node, stars };
  if (s.stars[side]! >= STARS_TO_WIN) return finish(s, side, 'stars');
  if (toy === LUCKY) drawInto(s, rng, playerId, 1);
  if (toy === QUICK && canAct(s, playerId)) s.moved = 'again';
}

function draw(s: Table, playerId: string, rng: () => number): void {
  drawInto(s, rng, playerId, DRAW);
  s.last = { by: playerId, kind: 'draw' };
  s.passes = 0;
  s.moved = 'on';
}

export const toyboxTussle = game({
  id: 'toybox-tussle',
  name: 'Toybox Tussle',
  blurb: 'March your toys across the playmat. Reach another toy box or grab 8 gems.',
  players: [2, 4],
})
  .table<Table>({
    // The last one in the room still sees their win.
    fewest: 1,
    deal(players, rng) {
      const bag = () => TOYS.flatMap((toy, i) => Array.from({ length: toy.copies }, () => i + 1));
      const { nodes, patches } = MAPS[players.length]!;
      const table: Table = {
        sides: players.map((p) => p.id),
        spots: nodes.map(() => null),
        patches: patches.map(() => null),
        stars: players.map(() => 0),
        bags: players.map(bag),
        side: 0,
        hands: Object.fromEntries(players.map((p) => [p.id, []])),
        aim: 'bag',
        moved: null,
        again: null,
        last: null,
        passes: 0,
        winner: null,
        ending: null,
      };
      players.forEach((p, i) => drawInto(table, rng, p.id, i === 0 ? HAND_START : HAND_START + 1));
      return table;
    },
    score: (s, playerId) => s.stars[sideOf(s, playerId)]!,
    draws: true,
    leave(s, playerId, phase) {
      const side = sideOf(s, playerId);
      s.sides[side] = null;
      delete s.hands[playerId];
      if (phase === 'done') return;
      // Their toys go home with them and their toy box closes. The stars they took stay taken.
      s.spots = s.spots.map((top) => (top?.side === side ? null : top));
      const left = s.sides.filter((id) => id !== null);
      if (left.length === 1) {
        // Nobody who left ranks above the one who stayed.
        const last = sideOf(s, left[0]!);
        s.stars[last] = Math.max(s.stars[last]!, STARS_TO_WIN);
        return finish(s, last, 'left');
      }
      if (s.side === side) s.moved = 'on';
      // A toy held over the box that closed goes over another spot.
      else if (s.aim !== 'bag' && s.aim.node === mapOf(s).homes[side]) s.aim = holding(chosen(choicesOf(s, current(s)), s.aim));
    },
  })
  .phases({
    turn: {
      ms: TURN_MS,
      controls: ['aim', 'drop'],
      start(s) {
        s.moved = null;
        // It opens on a card that can be played, so a tap with no swipe always does something.
        const choices = choicesOf(s, current(s));
        s.aim = holding(choices.find(({ card, spots }) => card === 'bag' || spots.length) ?? choices[0]!);
      },
      // A player whose phone is gone is not waited for: their turn is played the way one that ran out of time is.
      acts: (s, _, away) => (s.moved || s.ending || away.includes(current(s)) ? [] : [current(s)]),
      end(s, { rng }) {
        if (s.ending) return;
        if (!s.moved) {
          const playerId = current(s);
          if (canDraw(s, playerId)) draw(s, playerId, rng);
          else {
            s.last = { by: playerId, kind: 'pass' };
            if (++s.passes >= s.sides.filter((id) => id !== null).length) return finishStuck(s);
          }
        }
        if (s.moved !== 'again') nextTurn(s);
      },
      next: (s) => (s.ending ? 'done' : 'turn'),
    },
    /** The finished board. */
    done: { ms: DONE_MS, next: () => 'results' },
  })
  .control('aim', swipe('Swipe to pick a toy or a spot'), (s, playerId, dir: SwipeDir) => {
    s.aim = turnAim({ choices: choicesOf(s, playerId), aim: s.aim }, dir);
  })
  .control('drop', tap('Tap to drop it', { careful: true }), (s, playerId, _tap, { rng, fx, madeAt }) => {
    if (s.again !== null && madeAt - s.again < DOUBLE_TAP_MS) return;
    const { aim } = s;
    if (aim === 'bag') {
      s.again = null;
      return draw(s, playerId, rng);
    }
    if (aim.node === null) return;
    place(s, playerId, aim.toy, aim.node, rng);
    s.again = s.moved === 'again' ? madeAt : null;
    if (s.ending === 'box') fx('all', 'win', { side: s.side });
    else fx('all', s.last!.kind, { node: aim.node });
  })
  .build({
    tv(s, { phase, deadline }) {
      const playing = phase === 'turn';
      const aim = playing ? s.aim : null;
      return {
        spots: s.spots,
        patches: s.patches,
        stars: s.stars,
        sides: s.sides,
        hands: Object.fromEntries(Object.entries(s.hands).map(([id, hand]) => [id, hand.length])),
        turn: playing ? current(s) : null,
        turnSide: s.side,
        /** What the player whose turn it is holds, the spot they point at and every spot it may go. A held toy with no cursor has nowhere to go. */
        held: aim === null || aim === 'bag' ? aim : aim.toy,
        cursor: aim === null || aim === 'bag' ? null : aim.node,
        open: aim === null || aim === 'bag' ? [] : targets(s, s.side, aim.toy),
        last: s.last,
        phase: playing ? ('play' as const) : ('done' as const),
        winner: s.winner,
        ending: s.ending,
        deadline,
      };
    },
    phone(s, playerId, { phase }) {
      if (phase === 'done') return { note: 'Watch the TV' };
      if (current(s) !== playerId) return { note: 'Wait for your turn' };
      const ahead: AimAhead = { choices: choicesOf(s, playerId), aim: s.aim };
      return { note: aimNote(s.aim), buzz: true, ahead };
    },
    scene(s, playerId, { phase }): ToyHand {
      const side = sideOf(s, playerId);
      const hand = s.hands[playerId]!;
      const copies = (card: number | 'bag') => hand.filter((toy) => toy === card).length;
      if (phase === 'done' || current(s) !== playerId) {
        return { side, cards: [...new Set(hand)].map((card) => ({ card, copies: copies(card) })), held: null, node: null, spot: null };
      }
      const choices = choicesOf(s, playerId);
      return { side, cards: choices.map(({ card }) => ({ card, copies: copies(card) })), ...aimScene({ choices, aim: s.aim }) };
    },
    ahead: true,
  });
