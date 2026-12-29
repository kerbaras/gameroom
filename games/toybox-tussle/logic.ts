import { z } from 'zod';
import { defineGame, type Ctx, type Player } from '../../shared/game-sdk';

/** A turn that runs out draws toys (or passes), so a pocketed phone never stalls the room. */
export const TURN_MS = 30_000;
/** The finished board stays on the TV this long before the results. */
export const DONE_MS = 4_000;
export const HAND_START = 3;
export const HAND_MAX = 5;
export const DRAW = 2;
/** Stars a team needs to win without reaching the other toy box. */
export const STARS_TO_WIN = 8;

export type Team = 0 | 1;

/** The six toys, weakest first. A toy's strength is its place in this list plus one. */
export const TOYS = [
  { id: 'chick', name: 'Chick', power: 'Sneaky: lands on any toy', copies: 3 },
  { id: 'duck', name: 'Duck', power: 'Lucky: draw a toy', copies: 4 },
  { id: 'rabbit', name: 'Rabbit', power: 'Quick: play again', copies: 3 },
  { id: 'panda', name: 'Panda', power: '', copies: 4 },
  { id: 'gorilla', name: 'Gorilla', power: '', copies: 3 },
  { id: 'elephant', name: 'Elephant', power: '', copies: 2 },
] as const;
const SNEAKY = 1;
const LUCKY = 2;
const QUICK = 3;

/** Where each node sits on a 100 x 64 mat. Node 0 is team 0's toy box and the last node is team 1's. */
export const NODES: ReadonlyArray<readonly [x: number, y: number]> = [
  [7, 32],
  [22, 10], [22, 54],
  [33, 32],
  [42, 9], [42, 55],
  [50, 32],
  [58, 9], [58, 55],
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

/** What a player's phone shows: the bag, or a toy and the spot it points at (none when the toy has nowhere to go). */
type Aim = 'bag' | { toy: number; node: number | null };

interface State {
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
  /** The toy each player's phone holds and the node it points at. */
  cursors: Record<string, Aim>;
  /** What just happened, for the TV to say. */
  last: { by: string; kind: 'draw' | 'place' | 'cover' | 'pass'; toy?: number; covered?: number; node?: number; stars?: number } | null;
  /** Turns in a row that ran out with nothing to draw; a room that has stopped playing ends on stars. */
  passes: number;
  phase: 'play' | 'done';
  winner: Team | null;
  /** How the game ended. */
  ending: 'box' | 'stars' | 'stuck' | 'left' | null;
  deadline: number;
}

const teamOf = (s: State, playerId: string): Team | null =>
  s.teams[0].includes(playerId) ? 0 : s.teams[1].includes(playerId) ? 1 : null;

const current = (s: State): string | undefined => s.teams[s.team][s.seat[s.team]];

/** The nodes a team may build from: its toy box and every toy of its own linked to it by its own toys. */
function supplied(s: State, team: Team): Set<number> {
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
export function targets(s: State, team: Team, toy: number): number[] {
  const base = supplied(s, team);
  return NODES.map((_, n) => n).filter((n) => {
    if (n === HOME[team] || !NEIGHBOURS[n]!.some((m) => base.has(m))) return false;
    if (n === HOME[team === 0 ? 1 : 0]) return true;
    const top = s.spots[n];
    return !top || top.toy < toy || (toy === SNEAKY && top.toy !== SNEAKY);
  });
}

function drawInto(s: State, ctx: Ctx, playerId: string, count: number): number {
  const bag = s.bags[teamOf(s, playerId)!];
  const hand = s.hands[playerId]!;
  let drawn = 0;
  while (drawn < count && bag.length > 0 && hand.length < HAND_MAX) {
    hand.push(bag.splice(Math.floor(ctx.rng() * bag.length), 1)[0]!);
    drawn++;
  }
  hand.sort((a, b) => a - b);
  return drawn;
}

const canDraw = (s: State, playerId: string): boolean =>
  s.bags[teamOf(s, playerId)!].length > 0 && s.hands[playerId]!.length < HAND_MAX;

const canAct = (s: State, playerId: string): boolean => {
  const team = teamOf(s, playerId)!;
  return canDraw(s, playerId) || s.hands[playerId]!.some((toy) => targets(s, team, toy).length > 0);
};

function finish(s: State, ctx: Ctx, winner: Team | null, ending: State['ending']): void {
  ctx.clearTimer('turn');
  s.phase = 'done';
  s.winner = winner;
  s.ending = ending;
  s.deadline = ctx.setTimer('end', DONE_MS);
}

/** Ends the game on stars when nobody can move any more. */
function finishStuck(s: State, ctx: Ctx): void {
  const [a, b] = s.stars;
  finish(s, ctx, a === b ? null : a > b ? 0 : 1, 'stuck');
}

/** Hands the turn to the next player who can do something, the other team first. `again` keeps it with the same player if they can still act. */
function nextTurn(s: State, ctx: Ctx, again = false): void {
  const mover = current(s);
  if (again && mover && canAct(s, mover)) {
    s.deadline = ctx.setTimer('turn', TURN_MS);
    return;
  }
  for (const team of [s.team === 0 ? 1 : 0, s.team] as Team[]) {
    const members = s.teams[team];
    for (let k = 1; k <= members.length; k++) {
      const seat = (s.seat[team] + k) % members.length;
      if (canAct(s, members[seat]!)) {
        s.team = team;
        s.seat[team] = seat;
        s.deadline = ctx.setTimer('turn', TURN_MS);
        return;
      }
    }
  }
  finishStuck(s, ctx);
}

/** Gives a team the stars of every patch it now holds all corners of. */
function claimPatches(s: State, team: Team): number {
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

/** What the player whose turn it is holds over the mat, once their phone has said so and while it is still a legal drop. */
function aimOf(s: State, playerId: string | null): { held: number | 'bag'; cursor: number | null; open: number[] } | null {
  const aim = playerId === null ? undefined : s.cursors[playerId];
  if (playerId === null || !aim) return null;
  if (aim === 'bag') return canDraw(s, playerId) ? { held: 'bag', cursor: null, open: [] } : null;
  if (!s.hands[playerId]?.includes(aim.toy)) return null;
  const open = targets(s, teamOf(s, playerId)!, aim.toy);
  const pointsRight = aim.node === null ? open.length === 0 : open.includes(aim.node);
  return pointsRight ? { held: aim.toy, cursor: aim.node, open } : null;
}

function publicView(s: State) {
  const turn = s.phase === 'play' ? (current(s) ?? null) : null;
  const aim = aimOf(s, turn);
  return {
    spots: s.spots,
    patches: s.patches,
    stars: s.stars,
    bags: [s.bags[0].length, s.bags[1].length] as [number, number],
    teams: s.teams,
    hands: Object.fromEntries(Object.entries(s.hands).map(([id, hand]) => [id, hand.length])),
    turn,
    turnTeam: s.team,
    /** The toy the player whose turn it is holds, the spot they point at and every spot it may go, so the room and the player watch the TV choose. A held toy with no cursor has nowhere to go. */
    held: aim?.held ?? null,
    cursor: aim?.cursor ?? null,
    open: aim?.open ?? [],
    last: s.last,
    phase: s.phase,
    winner: s.winner,
    ending: s.ending,
    deadline: s.deadline,
  };
}

const NODE = z.number().int().min(0).max(NODES.length - 1);
const TOY = z.number().int().min(1).max(TOYS.length);

export const toyboxTussle = defineGame({
  id: 'toybox-tussle',
  name: 'Toybox Tussle',
  blurb: 'Two teams march toys across the playmat. Reach the other toy box or grab 8 stars.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.union([
    z.object({ place: z.object({ toy: TOY, node: NODE }).strict() }).strict(),
    z.object({ draw: z.literal(true) }).strict(),
    z.object({ cursor: z.union([z.literal('bag'), z.object({ toy: TOY, node: NODE.nullable() }).strict()]) }).strict(),
  ]),

  init(ctx, players: Player[]): State {
    const bag = () => TOYS.flatMap((toy, i) => Array.from({ length: toy.copies }, () => i + 1));
    const s: State = {
      spots: NODES.map(() => null),
      patches: PATCHES.map(() => null),
      stars: [0, 0],
      bags: [bag(), bag()],
      // Seats alternate, so the two sides are as even as the room allows.
      teams: [players.filter((_, i) => i % 2 === 0).map((p) => p.id), players.filter((_, i) => i % 2 === 1).map((p) => p.id)],
      seat: [0, 0],
      team: 0,
      hands: Object.fromEntries(players.map((p) => [p.id, []])),
      cursors: {},
      last: null,
      passes: 0,
      phase: 'play',
      winner: null,
      ending: null,
      deadline: 0,
    };
    // The turn search steps to the next seat, so the second team starts on its last one.
    s.seat[1] = s.teams[1].length - 1;
    for (const p of players) drawInto(s, ctx, p.id, HAND_START);
    s.deadline = ctx.setTimer('turn', TURN_MS);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    const team = teamOf(s, playerId);
    if (team === null) return;
    if ('cursor' in input) {
      s.cursors[playerId] = input.cursor;
      return;
    }
    if (s.phase !== 'play' || current(s) !== playerId) return;
    s.passes = 0;

    if ('draw' in input) {
      if (!canDraw(s, playerId)) return;
      drawInto(s, ctx, playerId, DRAW);
      s.last = { by: playerId, kind: 'draw' };
      nextTurn(s, ctx);
      return;
    }

    const { toy, node } = input.place;
    const hand = s.hands[playerId]!;
    const held = hand.indexOf(toy);
    if (held < 0 || !targets(s, team, toy).includes(node)) return;
    hand.splice(held, 1);
    delete s.cursors[playerId];

    if (node === HOME[team === 0 ? 1 : 0]) {
      s.last = { by: playerId, kind: 'place', toy, node };
      s.stars[team] = Math.max(s.stars[team], STARS_TO_WIN);
      ctx.fx('all', 'win', { team });
      finish(s, ctx, team, 'box');
      return;
    }

    const covered = s.spots[node];
    s.spots[node] = { team, toy };
    const stars = claimPatches(s, team);
    s.last = { by: playerId, kind: covered ? 'cover' : 'place', toy, covered: covered?.toy, node, stars };
    ctx.fx('all', covered ? 'cover' : 'place', { node });
    if (s.stars[team] >= STARS_TO_WIN) {
      finish(s, ctx, team, 'stars');
      return;
    }
    if (toy === LUCKY) drawInto(s, ctx, playerId, 1);
    nextTurn(s, ctx, toy === QUICK);
  },

  onTimer(s, ctx, name) {
    if (name === 'end') {
      const scores: Record<string, number> = {};
      s.teams.forEach((members, team) => members.forEach((id) => (scores[id] = s.stars[team]!)));
      ctx.end(scores);
      return;
    }
    if (name !== 'turn' || s.phase !== 'play') return;
    const playerId = current(s);
    if (playerId && canDraw(s, playerId)) {
      drawInto(s, ctx, playerId, DRAW);
      s.last = { by: playerId, kind: 'draw' };
      s.passes = 0;
    } else if (playerId) {
      s.last = { by: playerId, kind: 'pass' };
      if (++s.passes >= s.teams[0].length + s.teams[1].length) {
        finishStuck(s, ctx);
        return;
      }
    }
    nextTurn(s, ctx);
  },

  onLeave(s, ctx, playerId) {
    const team = teamOf(s, playerId);
    if (team === null) return;
    const members = s.teams[team];
    const seat = members.indexOf(playerId);
    const wasTurn = s.phase === 'play' && current(s) === playerId;
    // Their toys go back in the team's bag.
    s.bags[team].push(...s.hands[playerId]!);
    members.splice(seat, 1);
    delete s.hands[playerId];
    delete s.cursors[playerId];
    if (s.phase === 'done') return;
    if (members.length === 0) {
      finish(s, ctx, team === 0 ? 1 : 0, 'left');
      return;
    }
    if (seat < s.seat[team]) s.seat[team]--;
    s.seat[team] %= members.length;
    if (wasTurn) {
      // The seat now holds the next teammate; step back so the search starts with them.
      s.seat[team] = (s.seat[team] + members.length - 1) % members.length;
      s.team = team === 0 ? 1 : 0;
      nextTurn(s, ctx);
    }
  },

  tvView: publicView,
  padView(s, playerId) {
    const view = publicView(s);
    const team = teamOf(s, playerId);
    const hand = s.hands[playerId] ?? [];
    const myTurn = view.turn === playerId;
    return {
      phase: view.phase,
      team,
      myTurn,
      /** What lies on each spot, which the phone only reads out. */
      spots: view.spots,
      hand,
      /** For each toy in the hand, the nodes it may be dropped on now. */
      targets: hand.map((toy) => (myTurn && team !== null ? targets(s, team, toy) : [])),
      canDraw: myTurn && canDraw(s, playerId),
    };
  },
});
