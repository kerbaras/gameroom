import { game, swipe, tap, type SwipeDir } from '@tapup/engine';

/** A turn that runs out draws toys (or passes), so a pocketed phone never stalls the room. */
export const TURN_MS = 30_000;
/** The finished board stays on the TV this long before the results. */
export const DONE_MS = 4_000;
/** A Tabby keeps the turn, and a hurried second tap is not a second move. */
export const DOUBLE_TAP_MS = 500;
export const HAND_START = 3;
export const HAND_MAX = 5;
export const DRAW = 2;
/** Stars a team needs to win without reaching the other toy box. */
export const STARS_TO_WIN = 8;

export type Team = 0 | 1;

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

/** Where each node sits on a 100 x 64 mat. Node 0 is team 0's toy box and the last node is team 1's. */
export const NODES: ReadonlyArray<readonly [x: number, y: number]> = [
  [7, 32],
  [22, 10], [22, 54],
  [33, 32],
  [42, 10], [42, 54],
  [50, 32],
  [58, 10], [58, 54],
  [67, 32],
  [78, 10], [78, 54],
  [93, 32],
];
export const HOME: readonly [number, number] = [0, NODES.length - 1];

export const PATHS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [0, 2], [0, 3], [1, 3], [2, 3], [1, 4], [2, 5], [3, 4], [3, 5], [3, 6], [4, 6], [5, 6],
  [4, 7], [5, 8], [6, 7], [6, 8], [6, 9], [7, 9], [8, 9], [7, 10], [8, 11], [9, 10], [9, 11],
  [10, 12], [11, 12], [9, 12],
];

/** The patches of mat between the paths. A team holding every corner of a patch takes its stars, once. */
export const PATCHES: ReadonlyArray<{ corners: readonly number[]; stars: number }> = [
  { corners: [0, 1, 3], stars: 1 }, { corners: [0, 2, 3], stars: 1 },
  { corners: [1, 3, 4], stars: 1 }, { corners: [2, 3, 5], stars: 1 },
  { corners: [3, 4, 6], stars: 2 }, { corners: [3, 5, 6], stars: 2 },
  { corners: [4, 6, 7], stars: 3 }, { corners: [5, 6, 8], stars: 3 },
  { corners: [6, 7, 9], stars: 2 }, { corners: [6, 8, 9], stars: 2 },
  { corners: [7, 9, 10], stars: 1 }, { corners: [8, 9, 11], stars: 1 },
  { corners: [9, 10, 12], stars: 1 }, { corners: [9, 11, 12], stars: 1 },
];

const NEIGHBOURS: number[][] = NODES.map((_, n) =>
  PATHS.flatMap(([a, b]) => (a === n ? [b] : b === n ? [a] : [])),
);

interface Piece {
  team: Team;
  /** Strength, 1 to 6. */
  toy: number;
}

/** What the player whose turn it is holds over the mat: the bag, or a toy and the spot it points at (none when the toy has nowhere to go). */
type Aim = 'bag' | { toy: number; node: number | null };

/** A card the player may hold, the spots it may go with the toy on each, and the spot it points at first. */
interface Choice {
  card: number | 'bag';
  spots: Array<{ node: number; top: Piece | null }>;
  first: number | null;
}
/** What a phone needs to turn its card before the server has answered. */
export interface AimAhead {
  choices: Choice[];
  aim: Aim;
}

/** What one phone draws of its player's own toys. */
export interface ToyHand {
  team: Team;
  /** The different cards in the hand, and the bag while the player may draw. */
  cards: Array<{ card: number | 'bag'; copies: number }>;
  /** The card held over the mat; null while the player waits. */
  held: number | 'bag' | null;
  node: number | null;
  /** The aimed spot for a screen reader: which of how many, and the toy on it. */
  spot: { at: number; of: number; box: boolean; top: Piece | null } | null;
}

interface Table {
  /** The toy on top of each node; the two toy boxes stay null. */
  spots: Array<Piece | null>;
  /** Which team took each patch's stars. */
  patches: Array<Team | null>;
  stars: [number, number];
  bags: [number[], number[]];
  /** Player ids of each team, in turn order. */
  teams: [string[], string[]];
  /** Whose turn it is within each team. */
  seat: [number, number];
  team: Team;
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
  winner: Team | null;
  /** How the game ended. */
  ending: 'box' | 'stars' | 'stuck' | 'left' | null;
}

const other = (team: Team): Team => (team === 0 ? 1 : 0);

const teamOf = (s: Table, playerId: string): Team | null =>
  s.teams[0].includes(playerId) ? 0 : s.teams[1].includes(playerId) ? 1 : null;

const current = (s: Table): string | undefined => s.teams[s.team][s.seat[s.team]];

/** The nodes a team may build from: its toy box and every toy of its own linked to it by its own toys. */
function supplied(s: Table, team: Team): Set<number> {
  const seen = new Set<number>([HOME[team]]);
  const queue = [HOME[team]];
  for (let n = queue.pop(); n !== undefined; n = queue.pop()) {
    for (const next of NEIGHBOURS[n]!) {
      if (!seen.has(next) && s.spots[next]?.team === team) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

/** Every node this toy may be dropped on: next to the team's supplied toys, and empty or holding a weaker toy. */
export function targets(s: Table, team: Team, toy: number): number[] {
  const base = supplied(s, team);
  return NODES.map((_, n) => n).filter((n) => {
    if (n === HOME[team] || !NEIGHBOURS[n]!.some((m) => base.has(m))) return false;
    if (n === HOME[other(team)]) return true;
    const top = s.spots[n];
    return !top || top.toy < toy || (toy === SNEAKY && top.toy !== SNEAKY);
  });
}

function drawInto(s: Table, rng: () => number, playerId: string, count: number): number {
  const bag = s.bags[teamOf(s, playerId)!];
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
  s.bags[teamOf(s, playerId)!].length > 0 && s.hands[playerId]!.length < HAND_MAX;

const canAct = (s: Table, playerId: string): boolean => {
  const team = teamOf(s, playerId)!;
  return canDraw(s, playerId) || s.hands[playerId]!.some((toy) => targets(s, team, toy).length > 0);
};

function finish(s: Table, winner: Team | null, ending: Table['ending']): void {
  s.winner = winner;
  s.ending = ending;
}

/** Ends the game on stars when nobody can move any more. */
function finishStuck(s: Table): void {
  const [a, b] = s.stars;
  finish(s, a === b ? null : a > b ? 0 : 1, 'stuck');
}

/** Hands the turn to the next player who can do something, the other team first. */
function nextTurn(s: Table): void {
  for (const team of [other(s.team), s.team]) {
    const members = s.teams[team];
    for (let k = 1; k <= members.length; k++) {
      const seat = (s.seat[team] + k) % members.length;
      if (canAct(s, members[seat]!)) {
        s.team = team;
        s.seat[team] = seat;
        return;
      }
    }
  }
  finishStuck(s);
}

/** Gives a team the stars of every patch it now holds all corners of. */
function claimPatches(s: Table, team: Team): number {
  let won = 0;
  PATCHES.forEach((patch, i) => {
    if (s.patches[i] !== null) return;
    if (patch.corners.every((n) => n === HOME[team] || s.spots[n]?.team === team)) {
      s.patches[i] = team;
      won += patch.stars;
    }
  });
  s.stars[team] += won;
  return won;
}

/** The cards a player goes through: copies of a toy share one, and the bag is the last whenever it can be drawn from. */
const cardsOf = (s: Table, playerId: string): Array<number | 'bag'> => [...new Set(s.hands[playerId]), ...(canDraw(s, playerId) ? (['bag'] as const) : [])];

/** The cards a player goes through and where each may go: top to bottom the way the TV shows it, starting at the spot closest to the other toy box. */
function choicesOf(s: Table, playerId: string): Choice[] {
  const [x, y] = NODES[HOME[other(s.team)]]!;
  const reach = (n: number) => Math.hypot(NODES[n]![0] - x, NODES[n]![1] - y);
  return cardsOf(s, playerId).map((card) => {
    const nodes = card === 'bag' ? [] : targets(s, s.team, card).sort((a, b) => NODES[a]![1] - NODES[b]![1] || NODES[a]![0] - NODES[b]![0]);
    const first = nodes.reduce<number | null>((best, n) => (best === null || reach(n) < reach(best) ? n : best), null);
    return { card, spots: nodes.map((node) => ({ node, top: s.spots[node] ?? null })), first };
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
  return { held: aim.toy, node: aim.node, spot: at < 0 ? null : { at: at + 1, of: spots.length, box: HOME.includes(spots[at]!.node), top: spots[at]!.top } };
}

function place(s: Table, playerId: string, toy: number, node: number, rng: () => number): void {
  const { team } = s;
  const hand = s.hands[playerId]!;
  hand.splice(hand.indexOf(toy), 1);
  s.passes = 0;
  s.moved = 'on';
  if (node === HOME[other(team)]) {
    s.last = { by: playerId, kind: 'place', toy, node };
    s.stars[team] = Math.max(s.stars[team], STARS_TO_WIN);
    return finish(s, team, 'box');
  }
  const covered = s.spots[node];
  s.spots[node] = { team, toy };
  const stars = claimPatches(s, team);
  s.last = { by: playerId, kind: covered ? 'cover' : 'place', toy, covered: covered?.toy, node, stars };
  if (s.stars[team] >= STARS_TO_WIN) return finish(s, team, 'stars');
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
  blurb: 'Two teams march toys across the playmat. Reach the other toy box or grab 8 stars.',
  players: [2, 8],
})
  .table<Table>({
    // The last one in the room still sees their team win.
    fewest: 1,
    deal(players, rng) {
      const bag = () => TOYS.flatMap((toy, i) => Array.from({ length: toy.copies }, () => i + 1));
      // Seats alternate, so the two sides are as even as the room allows.
      const teams: Table['teams'] = [players.filter((_, i) => i % 2 === 0).map((p) => p.id), players.filter((_, i) => i % 2 === 1).map((p) => p.id)];
      const table: Table = {
        spots: NODES.map(() => null),
        patches: PATCHES.map(() => null),
        stars: [0, 0],
        bags: [bag(), bag()],
        teams,
        // The turn search steps to the next seat, so the second team starts on its last one.
        seat: [0, teams[1].length - 1],
        team: 0,
        hands: Object.fromEntries(players.map((p) => [p.id, []])),
        aim: 'bag',
        moved: null,
        again: null,
        last: null,
        passes: 0,
        winner: null,
        ending: null,
      };
      for (const p of players) drawInto(table, rng, p.id, HAND_START);
      return table;
    },
    score: (s, playerId) => s.stars[teamOf(s, playerId)!],
    leave(s, playerId, phase) {
      const team = teamOf(s, playerId)!;
      const members = s.teams[team];
      const seat = members.indexOf(playerId);
      const wasTurn = current(s) === playerId;
      // Their toys go back in the team's bag.
      s.bags[team].push(...s.hands[playerId]!);
      members.splice(seat, 1);
      delete s.hands[playerId];
      if (phase === 'done') return;
      if (!members.length) {
        // The other team wins the match, so nobody who left ranks above it.
        s.stars[other(team)] = Math.max(s.stars[other(team)], STARS_TO_WIN);
        return finish(s, other(team), 'left');
      }
      if (seat < s.seat[team]) s.seat[team]--;
      s.seat[team] %= members.length;
      if (!wasTurn) return;
      // The seat now holds the next teammate; step back so the search starts with them.
      s.seat[team] = (s.seat[team] + members.length - 1) % members.length;
      s.team = other(team);
      s.moved = 'on';
    },
  })
  .phases({
    turn: {
      ms: TURN_MS,
      controls: ['aim', 'drop'],
      start(s) {
        s.moved = null;
        // It opens on a card that can be played, so a tap with no swipe always does something.
        const choices = choicesOf(s, current(s)!);
        s.aim = holding(choices.find(({ card, spots }) => card === 'bag' || spots.length) ?? choices[0]!);
      },
      acts: (s) => (s.moved || s.ending ? [] : [current(s)!]),
      end(s, { rng }) {
        if (s.ending) return;
        if (!s.moved) {
          const playerId = current(s)!;
          if (canDraw(s, playerId)) draw(s, playerId, rng);
          else {
            s.last = { by: playerId, kind: 'pass' };
            if (++s.passes >= s.teams[0].length + s.teams[1].length) return finishStuck(s);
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
    if (s.ending === 'box') fx('all', 'win', { team: s.team });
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
        bags: [s.bags[0].length, s.bags[1].length] as [number, number],
        teams: s.teams,
        hands: Object.fromEntries(Object.entries(s.hands).map(([id, hand]) => [id, hand.length])),
        turn: playing ? (current(s) ?? null) : null,
        turnTeam: s.team,
        /** What the player whose turn it is holds, the spot they point at and every spot it may go. A held toy with no cursor has nowhere to go. */
        held: aim === null || aim === 'bag' ? aim : aim.toy,
        cursor: aim === null || aim === 'bag' ? null : aim.node,
        open: aim === null || aim === 'bag' ? [] : targets(s, s.team, aim.toy),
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
      const team = teamOf(s, playerId)!;
      const hand = s.hands[playerId]!;
      const copies = (card: number | 'bag') => hand.filter((toy) => toy === card).length;
      if (phase === 'done' || current(s) !== playerId) {
        return { team, cards: [...new Set(hand)].map((card) => ({ card, copies: copies(card) })), held: null, node: null, spot: null };
      }
      const choices = choicesOf(s, playerId);
      return { team, cards: choices.map(({ card }) => ({ card, copies: copies(card) })), ...aimScene({ choices, aim: s.aim }) };
    },
    ahead: true,
  });
