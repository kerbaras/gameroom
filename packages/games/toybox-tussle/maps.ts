type Point = readonly [x: number, y: number];

interface Patch {
  corners: readonly number[];
  stars: number;
}

/** A playmat: where its spots are and how they link up. */
export interface ToyMap {
  /** Where each node sits on a 100 x 64 mat. */
  nodes: readonly Point[];
  /** The node of each player's toy box, clockwise in turn order. */
  homes: readonly number[];
  /** The patches of mat between the paths. A player holding every corner of a patch takes its stars, once. */
  patches: ReadonlyArray<Patch & { /** Where its stars lie. */ middle: Point }>;
  /** The nodes a path joins to each node: every side of a patch is a path. */
  neighbours: readonly number[][];
  /** Paths between two nodes on the shortest way. */
  steps: readonly number[][];
}

/** From a spot to the strength badge of the toy on it, at its lower right. */
const BADGE: Point = [5, 5];
/** How far a patch's stars keep from a badge. */
const CLEAR = 5;

/** The middle of a patch, moved away from the badge it would lie under. */
function middleOf(nodes: readonly Point[], homes: readonly number[], corners: readonly number[]): Point {
  const mean = (axis: 0 | 1) => corners.reduce((sum, n) => sum + nodes[n]![axis], 0) / corners.length;
  const [x, y] = [mean(0), mean(1)];
  for (const n of corners) {
    if (homes.includes(n)) continue;
    const [dx, dy] = [x - nodes[n]![0] - BADGE[0], y - nodes[n]![1] - BADGE[1]];
    const near = Math.hypot(dx, dy);
    if (near < CLEAR) return [x + dx * (CLEAR / near - 1), y + dy * (CLEAR / near - 1)];
  }
  return [x, y];
}

function toyMap({ nodes, homes, patches }: { nodes: Point[]; homes: number[]; patches: Patch[] }): ToyMap {
  const neighbours = nodes.map((_, n) => [...new Set(patches.flatMap(({ corners }) => (corners.includes(n) ? corners.filter((m) => m !== n) : [])))]);
  const steps = nodes.map((_, from) => {
    const far = nodes.map((_, n) => (n === from ? 0 : Infinity));
    const queue = [from];
    for (const n of queue) {
      for (const next of neighbours[n]!) {
        if (far[next] !== Infinity) continue;
        far[next] = far[n]! + 1;
        queue.push(next);
      }
    }
    return far;
  });
  return { nodes, homes, patches: patches.map((patch) => ({ ...patch, middle: middleOf(nodes, homes, patch.corners) })), neighbours, steps };
}

/** Two toy boxes, one at each end. */
const duel = toyMap({
  nodes: [
    [7, 32],
    [22, 10], [22, 54],
    [33, 32],
    [42, 10], [42, 54],
    [50, 32],
    [58, 10], [58, 54],
    [67, 32],
    [78, 10], [78, 54],
    [93, 32],
  ],
  homes: [0, 12],
  patches: [
    { corners: [0, 1, 3], stars: 1 }, { corners: [0, 2, 3], stars: 1 },
    { corners: [1, 3, 4], stars: 1 }, { corners: [2, 3, 5], stars: 1 },
    { corners: [3, 4, 6], stars: 2 }, { corners: [3, 5, 6], stars: 2 },
    { corners: [4, 6, 7], stars: 3 }, { corners: [5, 6, 8], stars: 3 },
    { corners: [6, 7, 9], stars: 2 }, { corners: [6, 8, 9], stars: 2 },
    { corners: [7, 9, 10], stars: 1 }, { corners: [8, 9, 11], stars: 1 },
    { corners: [9, 10, 12], stars: 1 }, { corners: [9, 11, 12], stars: 1 },
  ],
});

/** One player's corner of a ring: their toy box, the spot in front of it and the ones on the rim towards the players before and after them. */
interface Corner {
  home: Point;
  front: Point;
  before: Point;
  after: Point;
}

/**
 * Toy boxes around a shared centre. Every corner links up in the same way, so each player has the same way to both
 * neighbours and to the middle wherever they sit. `between[i]` is the spot halfway from corner `i` to the next one.
 */
function ring(centre: Point, corners: Corner[], between: Point[]): ToyMap {
  const count = corners.length;
  const corner = (i: number) => {
    const home = 1 + 4 * (i % count);
    return { home, front: home + 1, before: home + 2, after: home + 3 };
  };
  return toyMap({
    nodes: [centre, ...corners.flatMap(({ home, front, before, after }) => [home, front, before, after]), ...between],
    homes: corners.map((_, i) => corner(i).home),
    patches: corners.flatMap((_, i) => {
      const { home, front, before, after } = corner(i);
      const next = corner(i + 1);
      const middle = 1 + 4 * count + i;
      return [
        { corners: [home, before, front], stars: 1 }, { corners: [home, after, front], stars: 1 },
        { corners: [after, front, middle], stars: 1 }, { corners: [next.before, next.front, middle], stars: 1 },
        { corners: [front, middle, 0], stars: 2 }, { corners: [next.front, middle, 0], stars: 2 },
      ];
    }),
  });
}

const triangle = ring(
  [48, 32],
  [
    { home: [8, 8], front: [28, 21], before: [9, 21], after: [28, 8] },
    { home: [92, 32], front: [71, 32], before: [77, 15], after: [77, 49] },
    { home: [8, 56], front: [28, 43], before: [28, 56], after: [9, 43] },
  ],
  [[52, 8], [52, 56], [15, 32]],
);

const square = ring(
  [50, 32],
  [
    { home: [8, 8], front: [28, 21], before: [9, 21], after: [28, 8] },
    { home: [92, 8], front: [72, 21], before: [72, 8], after: [91, 21] },
    { home: [92, 56], front: [72, 43], before: [91, 43], after: [72, 56] },
    { home: [8, 56], front: [28, 43], before: [28, 56], after: [9, 43] },
  ],
  [[50, 8], [85, 32], [50, 56], [15, 32]],
);

/** The mat for each number of players. */
export const MAPS: Readonly<Record<number, ToyMap>> = { 2: duel, 3: triangle, 4: square };
