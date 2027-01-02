/**
 * The circuits, shared by the rules and the screens. The world is 160 x 90 units (the TV's shape),
 * `y` grows downwards and every race runs clockwise, off the same line on the top straight.
 */
export type Pt = readonly [x: number, y: number];

export const WORLD_W = 160;
export const WORLD_H = 90;
/** The circuit is laid on the sprite kit's road tiles: `COLS` x `ROWS` squares of `CELL` units, set in from the edges. */
export const CELL = 16;
export const COLS = 9;
export const ROWS = 5;
export const LEFT = (WORLD_W - COLS * CELL) / 2;
export const TOP = (WORLD_H - ROWS * CELL) / 2;
/** Half the width of the tarmac (the kit's three lane road) and of the dirt shortcuts (its two lane clay). */
export const ROAD_HALF = 6;
export const DIRT_HALF = 5;

/** The middle of square (`col`, `row`). */
export const cellAt = (col: number, row: number): Pt => [LEFT + (col + 0.5) * CELL, TOP + (row + 0.5) * CELL];

/** A square of the road, with the way the road comes in and the way it leaves. */
export interface Step { col: number; row: number; from: Pt; to: Pt }

/** A circuit as it is drawn up: where the road turns, what lies beside it, and how busy it is. */
interface Plan {
  id: string;
  name: string;
  /** The kit's road the circuit is laid in. */
  road: 'asphalt' | 'clay';
  /** The squares where the road turns, clockwise from the top left. */
  turns: Pt[];
  /** The crate run: a dirt cut that joins the middles of two road squares, and the squares on it where a row of crates stands. */
  crateRun: [Pt, Pt];
  crateRows: Pt[];
  /** The square of the lagoon, for a circuit with a jump: the dirt runs up the screen over it, from the square below to the one above. */
  lagoon?: Pt;
  /** Passed in order; the first is the finish line. Every way round goes through every one. */
  checkpoints: Pt[];
  /** Where each slow vehicle starts, as a share of the lap. */
  traffic: number[];
  /** Where a pennant stands by each checkpoint after the line, and the signpost to the crate run. */
  pennants: Pt[];
  sign: Pt;
  /** The grass the TV's scoreboard stands on, kept clear of scenery: `[x0, y0, x1, y1]`. */
  clear: Array<readonly [number, number, number, number]>;
  /** Where the logo, the places and the clock stand, when not where the first circuit has them. */
  board?: { logo: Pt; places: Pt; clock: Pt };
}

export const enum Surface { Grass, Road, Dirt, Pond }

function distToSegment(x: number, y: number, a: Pt, b: Pt): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}

const ARC = 6;
export const CRATE_R = 2.2;
export const CHECKPOINT_R = 11;
export const START_X = cellAt(4, 0)[0];
export const TRAFFIC_R = 2.6;
const TRAFFIC_SPEED = 7;
const TRAFFIC_LANE = 3;
/** The ground is worked out at half-unit steps. */
const GRID = 2;

function lay(plan: Plan) {
  const { turns } = plan;
  /** Every square of the road in driving order. */
  const route: Step[] = turns.flatMap(([x, y], i) => {
    const [px, py] = turns[(i + turns.length - 1) % turns.length]!;
    const [nx, ny] = turns[(i + 1) % turns.length]!;
    const out: Pt = [Math.sign(nx - x), Math.sign(ny - y)];
    const steps = Math.abs(nx - x) + Math.abs(ny - y);
    return Array.from({ length: steps }, (_, k) => ({
      col: x + out[0] * k,
      row: y + out[1] * k,
      from: k ? out : ([Math.sign(x - px), Math.sign(y - py)] as Pt),
      to: out,
    }));
  });

  /** The middle of the road: straight through a square, a quarter circle of half a square through a turn. */
  const loop: Pt[] = route.flatMap(({ col, row, from, to }) => {
    const [cx, cy] = cellAt(col, row);
    const h = CELL / 2;
    if (from[0] === to[0] && from[1] === to[1]) return [[cx - from[0] * h, cy - from[1] * h] as Pt];
    // The circle sits on the corner between the side the road comes in by and the side it leaves by.
    const [ox, oy] = [cx + (to[0] - from[0]) * h, cy + (to[1] - from[1]) * h];
    return Array.from({ length: ARC }, (_, k): Pt => {
      const t = ((k / ARC) * Math.PI) / 2;
      return [ox + (from[0] * Math.sin(t) - to[0] * Math.cos(t)) * h, oy + (from[1] * Math.sin(t) - to[1] * Math.cos(t)) * h];
    });
  });

  const crateRun: [Pt, Pt] = [cellAt(...plan.crateRun[0]), cellAt(...plan.crateRun[1])];
  const along = Math.abs(crateRun[0][0] - crateRun[1][0]) > Math.abs(crateRun[0][1] - crateRun[1][1]);
  /** Each row of crates stands across the run. */
  const crates: Pt[] = plan.crateRows.flatMap(([col, row]) => [-4.2, 0, 4.2].map((d): Pt => [cellAt(col, row)[0] + (along ? 0 : d), cellAt(col, row)[1] + (along ? d : 0)]));

  /** The jump: the lagoon is two of the kit's water tiles side by side, lying across a dirt run up the screen. */
  const jump = plan.lagoon && (() => {
    const [col, row] = plan.lagoon;
    const pond = { x: cellAt(col, row)[0], y: cellAt(col, row)[1], rx: 8, ry: 4 };
    return {
      run: [cellAt(col, row + 1), cellAt(col, row - 1)] as [Pt, Pt],
      pond,
      /** A car that crosses this strip driving up the screen fast enough takes off. */
      ramp: { x0: pond.x - DIRT_HALF, x1: pond.x + DIRT_HALF, y0: pond.y + 6.5, y1: pond.y + 10 },
      /** Where a jump comes down, and where a car fished out of the lagoon is put back. */
      landingY: pond.y - 7.5,
      respawn: [pond.x, pond.y + 17] as Pt,
    };
  })();

  function surfaceOf(x: number, y: number): Surface {
    if (jump && Math.abs(x - jump.pond.x) < jump.pond.rx && Math.abs(y - jump.pond.y) < jump.pond.ry) return Surface.Pond;
    for (let i = 0; i < loop.length; i++) {
      if (distToSegment(x, y, loop[i]!, loop[(i + 1) % loop.length]!) <= ROAD_HALF) return Surface.Road;
    }
    if (distToSegment(x, y, ...crateRun) <= DIRT_HALF || (jump && distToSegment(x, y, ...jump.run) <= DIRT_HALF)) return Surface.Dirt;
    return Surface.Grass;
  }
  let cells: Uint8Array | undefined;
  /** The ground of the whole circuit, worked out the first time a race or a screen asks: laying every circuit's as the module loads was most of the Worker's startup. */
  function ground(): Uint8Array {
    if (cells) return cells;
    cells = new Uint8Array(WORLD_W * GRID * WORLD_H * GRID);
    for (let j = 0; j < WORLD_H * GRID; j++) {
      for (let i = 0; i < WORLD_W * GRID; i++) cells[j * WORLD_W * GRID + i] = surfaceOf((i + 0.5) / GRID, (j + 0.5) / GRID);
    }
    return cells;
  }

  const lengths = loop.map((p, i) => Math.hypot(loop[(i + 1) % loop.length]![0] - p[0], loop[(i + 1) % loop.length]![1] - p[1]));
  const length = lengths.reduce((sum, l) => sum + l, 0);
  /** The point `dist` along the middle of the road from its first corner, and the heading there. */
  function alongLoop(dist: number): { x: number; y: number; a: number } {
    let left = ((dist % length) + length) % length;
    let i = 0;
    while (left > lengths[i]!) left -= lengths[i++]!;
    const [a, b] = [loop[i]!, loop[(i + 1) % loop.length]!];
    const t = left / lengths[i]!;
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  }

  const starts = lengths.map((_, i) => lengths.slice(0, i).reduce((sum, l) => sum + l, 0));
  const lap = (dist: number) => ((dist % length) + length) % length;
  /** The pieces of the road's middle on the stretch `stretch` long from `from` along it, each with how far down the stretch it starts. */
  function piecesOf(from = 0, stretch = length) {
    return loop.flatMap((a, i) => {
      const b = loop[(i + 1) % loop.length]!;
      const l = lengths[i]!;
      // A piece of road over the first corner is on the stretch at either end.
      return [lap(starts[i]! - from), lap(starts[i]! - from) - length]
        .map((start) => ({ ax: a[0], ay: a[1], dx: b[0] - a[0], dy: b[1] - a[1], l, start, lo: Math.max(-start / l, 0), hi: Math.min((stretch - start) / l, 1) }))
        .filter(({ lo, hi }) => l && lo <= hi);
    });
  }
  /** The point of `pieces` nearest to (`x`, `y`): how far off it is, and how far down the stretch. */
  function nearest(pieces: ReturnType<typeof piecesOf>, x: number, y: number): { off: number; at: number } {
    const best = { off: Infinity, at: 0 };
    for (const { ax, ay, dx, dy, l, start, lo, hi } of pieces) {
      const t = Math.max(lo, Math.min(hi, ((x - ax) * dx + (y - ay) * dy) / (l * l)));
      const off = Math.hypot(x - ax - t * dx, y - ay - t * dy);
      if (off < best.off) [best.off, best.at] = [off, start + t * l];
    }
    return best;
  }
  const road = piecesOf();
  const marks = plan.checkpoints.map(([x, y]) => nearest(road, x, y).at);
  /** The road up to each checkpoint from the one before, and the dirt runs that cut it, with where along it each leaves the road and joins it again. */
  const legs = marks.map((to, next) => {
    const from = marks[(next + marks.length - 1) % marks.length]!;
    const stretch = lap(to - from) || length;
    const cuts = [crateRun, ...(jump ? [jump.run] : [])]
      .map(([a, b]) => ({ a, b, into: lap(nearest(road, ...a).at - from), out: lap(nearest(road, ...b).at - from) }))
      .filter(({ into, out }) => into <= out && out <= stretch + 1e-6);
    return { stretch, pieces: piecesOf(from, stretch), cuts };
  });

  return {
    /** How far a car at (`x`, `y`) still has to drive to checkpoint `next`: along the road, or down a dirt run and along the road from its end. */
    toGo(x: number, y: number, next: number): number {
      const { stretch, pieces, cuts } = legs[next]!;
      const road = nearest(pieces, x, y);
      let left = stretch - road.at;
      for (const { a, b, out } of cuts) {
        // A car is on a run once it is off the tarmac and nearer the run than the road.
        if (road.off <= ROAD_HALF || distToSegment(x, y, a, b) >= road.off) continue;
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
        left = (1 - t) * Math.hypot(dx, dy) + stretch - out;
      }
      return left;
    },
    id: plan.id,
    name: plan.name,
    road: plan.road,
    route,
    loop,
    crateRun,
    crates,
    jump,
    checkpoints: plan.checkpoints,
    pennants: plan.pennants,
    sign: plan.sign,
    clear: plan.clear,
    board: plan.board,
    trafficCount: plan.traffic.length,
    surfaceAt(x: number, y: number): Surface {
      const i = Math.max(0, Math.min(WORLD_W * GRID - 1, Math.floor(x * GRID)));
      const j = Math.max(0, Math.min(WORLD_H * GRID - 1, Math.floor(y * GRID)));
      return ground()[j * WORLD_W * GRID + i] as Surface;
    },
    /** Slow traffic keeps to the outside lane and never stops, so everyone can work out where it is from the clock. */
    trafficAt(i: number, raceMs: number): { x: number; y: number; a: number } {
      const p = alongLoop(plan.traffic[i]! * length + (TRAFFIC_SPEED * Math.max(0, raceMs)) / 1000);
      return { x: p.x + Math.sin(p.a) * TRAFFIC_LANE, y: p.y - Math.cos(p.a) * TRAFFIC_LANE, a: p.a };
    },
  };
}
export type Track = ReturnType<typeof lay>;

const LINE = cellAt(4, 0);
const [corner, east] = [cellAt(0, 0), cellAt(8, 2)];
/** Beside the road through a square, for what stands there. */
const above = ([x, y]: Pt): Pt => [x, y - ROAD_HALF - 1.5];
const below = ([x, y]: Pt): Pt => [x, y + ROAD_HALF + 5];
const leftOf = ([x, y]: Pt): Pt => [x - ROAD_HALF - 3.5, y + 3];
const rightOf = ([x, y]: Pt): Pt => [x + ROAD_HALF + 3.5, y + 3];

const PLANS: Plan[] = [
  {
    // A chicane in the bottom straight, with the crate run under it, and a bend round the lagoon that the jump cuts.
    id: 'loop',
    name: 'Lagoon Loop',
    road: 'asphalt',
    turns: [[0, 0], [8, 0], [8, 4], [6, 4], [6, 2], [4, 2], [4, 4], [0, 4], [0, 3], [1, 3], [1, 1], [0, 1]],
    crateRun: [[6, 4], [4, 4]],
    crateRows: [[5, 4]],
    lagoon: [0, 2],
    checkpoints: [LINE, east, cellAt(1, 4), [corner[0], corner[1] + CELL / 2]],
    traffic: [0.3, 0.56, 0.84],
    pennants: [rightOf(east), above(cellAt(1, 4)), leftOf([corner[0], corner[1] + CELL / 2 + 3])],
    // The scoreboard, the logo and the crowd have the grass inside the circuit's top half.
    sign: above([cellAt(6, 4)[0] - 1, cellAt(6, 4)[1] - 1]),
    clear: [[40, 20, 74, 70], [74, 20, 136, 38]],
  },
  {
    // The road down from the top straight crosses the road back: cars and trucks meet side on. The crate run cuts the last corner.
    id: 'eight',
    name: 'Figure Eight',
    road: 'asphalt',
    turns: [[0, 0], [6, 0], [6, 4], [8, 4], [8, 2], [2, 2], [2, 4], [0, 4]],
    crateRun: [[2, 2], [0, 2]],
    crateRows: [[1, 2]],
    checkpoints: [LINE, cellAt(6, 4), cellAt(8, 4), east, cellAt(3, 2), cellAt(0, 1)],
    traffic: [0.25, 0.45, 0.65, 0.85],
    pennants: [leftOf(cellAt(6, 4)), rightOf(cellAt(8, 4)), rightOf(east), above(cellAt(3, 2)), leftOf(cellAt(0, 1))],
    sign: [cellAt(1, 3)[0] - 2, cellAt(1, 3)[1] - 2],
    clear: [[20, 20, 56, 38], [52, 52, 104, 90]],
    board: { logo: [23, 22], places: [62, 57], clock: [79, 77] },
  },
  {
    // A horseshoe of clay. The crate run goes straight across its mouth, through two rows of crates: only a car flat out gets through both.
    id: 'dirt',
    name: 'Dirt Track',
    road: 'clay',
    turns: [[0, 0], [8, 0], [8, 4], [6, 4], [6, 2], [2, 2], [2, 4], [0, 4]],
    crateRun: [[6, 4], [2, 4]],
    crateRows: [[5, 4], [3, 4]],
    checkpoints: [LINE, cellAt(8, 0), cellAt(8, 4), cellAt(6, 4), cellAt(2, 4), cellAt(0, 4)],
    traffic: [0.2, 0.36, 0.52, 0.68, 0.84],
    pennants: [rightOf(cellAt(8, 0)), rightOf(cellAt(8, 4)), below(cellAt(6, 4)), below(cellAt(2, 4)), leftOf(cellAt(0, 4))],
    sign: [cellAt(5, 3)[0] + 3, cellAt(5, 3)[1] + 3],
    clear: [[20, 20, 56, 38], [98, 20, 136, 38], [68, 53, 92, 66]],
    board: { logo: [23, 22], places: [100, 21], clock: [80, 57] },
  },
];
/** The circuits the host picks from, the one the game has always had first. Each has more traffic than the one before. */
export const TRACKS: Track[] = PLANS.map(lay);

/** The circuit called `id`; the first for a race saved before there was a choice. */
export const trackOf = (id: string | undefined): Track => TRACKS.find((track) => track.id === id) ?? TRACKS[0]!;
