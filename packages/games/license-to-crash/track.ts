/**
 * The circuit, shared by the rules and the screens. The world is 160 x 90 units (the TV's shape),
 * `y` grows downwards and the race runs clockwise.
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

/** The squares where the road turns, clockwise from the top left: a chicane in the bottom straight, a bend round the lagoon. */
const TURNS: Pt[] = [[0, 0], [8, 0], [8, 4], [6, 4], [6, 2], [4, 2], [4, 4], [0, 4], [0, 3], [1, 3], [1, 1], [0, 1]];

/** Every square of the road in driving order, with the way the road comes in and the way it leaves. */
export const ROUTE = TURNS.flatMap(([x, y], i) => {
  const [px, py] = TURNS[(i + TURNS.length - 1) % TURNS.length]!;
  const [nx, ny] = TURNS[(i + 1) % TURNS.length]!;
  const out: Pt = [Math.sign(nx - x), Math.sign(ny - y)];
  const steps = Math.abs(nx - x) + Math.abs(ny - y);
  return Array.from({ length: steps }, (_, k) => ({
    col: x + out[0] * k,
    row: y + out[1] * k,
    from: k ? out : ([Math.sign(x - px), Math.sign(y - py)] as Pt),
    to: out,
  }));
});

const ARC = 6;

/** The middle of the road: straight through a square, a quarter circle of half a square through a turn. */
export const LOOP: Pt[] = ROUTE.flatMap(({ col, row, from, to }) => {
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

/** The crate run cuts under the chicane; the jump cuts the lagoon bend. Each joins the middles of two road squares. */
export const CRATE_RUN: [Pt, Pt] = [cellAt(6, 4), cellAt(4, 4)];
export const JUMP_RUN: [Pt, Pt] = [cellAt(0, 3), cellAt(0, 1)];

/** The lagoon: two of the kit's water tiles side by side, lying across the jump. */
export const POND = { x: cellAt(0, 2)[0], y: cellAt(0, 2)[1], rx: 8, ry: 4 };
/** A car that crosses this strip driving up the screen fast enough takes off. */
export const RAMP = { x0: POND.x - DIRT_HALF, x1: POND.x + DIRT_HALF, y0: POND.y + 6.5, y1: POND.y + 10 };
/** Where a jump comes down, and where a car fished out of the lagoon is put back. */
export const LANDING_Y = POND.y - 7.5;
export const RESPAWN: Pt = [POND.x, POND.y + 17];

export const CRATE_R = 2.2;
export const CRATES: Pt[] = [-4.2, 0, 4.2].map((dy): Pt => [cellAt(5, 4)[0], cellAt(5, 4)[1] + dy]);

/** Passed in order; the first is the finish line. Both routes go through every one. */
export const CHECKPOINTS: Pt[] = [cellAt(4, 0), cellAt(8, 2), cellAt(1, 4), [cellAt(0, 0)[0], cellAt(0, 0)[1] + CELL / 2]];
export const CHECKPOINT_R = 11;
export const START_X = cellAt(4, 0)[0];

export const enum Surface { Grass, Road, Dirt, Pond }

function distToSegment(x: number, y: number, a: Pt, b: Pt): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}

function surfaceOf(x: number, y: number): Surface {
  if (Math.abs(x - POND.x) < POND.rx && Math.abs(y - POND.y) < POND.ry) return Surface.Pond;
  for (let i = 0; i < LOOP.length; i++) {
    if (distToSegment(x, y, LOOP[i]!, LOOP[(i + 1) % LOOP.length]!) <= ROAD_HALF) return Surface.Road;
  }
  if (distToSegment(x, y, ...CRATE_RUN) <= DIRT_HALF || distToSegment(x, y, ...JUMP_RUN) <= DIRT_HALF) return Surface.Dirt;
  return Surface.Grass;
}

/** The ground at half-unit steps, worked out once. */
const GRID = 2;
const cells = new Uint8Array(WORLD_W * GRID * WORLD_H * GRID);
for (let j = 0; j < WORLD_H * GRID; j++) {
  for (let i = 0; i < WORLD_W * GRID; i++) cells[j * WORLD_W * GRID + i] = surfaceOf((i + 0.5) / GRID, (j + 0.5) / GRID);
}

export function surfaceAt(x: number, y: number): Surface {
  const i = Math.max(0, Math.min(WORLD_W * GRID - 1, Math.floor(x * GRID)));
  const j = Math.max(0, Math.min(WORLD_H * GRID - 1, Math.floor(y * GRID)));
  return cells[j * WORLD_W * GRID + i] as Surface;
}

const lengths = LOOP.map((p, i) => Math.hypot(LOOP[(i + 1) % LOOP.length]![0] - p[0], LOOP[(i + 1) % LOOP.length]![1] - p[1]));
export const LOOP_LENGTH = lengths.reduce((sum, l) => sum + l, 0);

/** The point `dist` along the middle of the road from its first corner, and the heading there. */
export function alongLoop(dist: number): { x: number; y: number; a: number } {
  let left = ((dist % LOOP_LENGTH) + LOOP_LENGTH) % LOOP_LENGTH;
  let i = 0;
  while (left > lengths[i]!) left -= lengths[i++]!;
  const [a, b] = [LOOP[i]!, LOOP[(i + 1) % LOOP.length]!];
  const t = left / lengths[i]!;
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

export const TRAFFIC_R = 2.6;
const TRAFFIC_SPEED = 7;
const TRAFFIC_LANE = 3;
/** Where each slow vehicle starts, as a share of the lap. */
const TRAFFIC_STARTS = [0.3, 0.56, 0.84];
export const TRAFFIC_COUNT = TRAFFIC_STARTS.length;

/** Slow traffic keeps to the outside lane and never stops, so everyone can work out where it is from the clock. */
export function trafficAt(i: number, raceMs: number): { x: number; y: number; a: number } {
  const p = alongLoop(TRAFFIC_STARTS[i]! * LOOP_LENGTH + (TRAFFIC_SPEED * Math.max(0, raceMs)) / 1000);
  return { x: p.x + Math.sin(p.a) * TRAFFIC_LANE, y: p.y - Math.cos(p.a) * TRAFFIC_LANE, a: p.a };
}
