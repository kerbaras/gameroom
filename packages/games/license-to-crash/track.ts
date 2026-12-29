/**
 * The circuit, shared by the rules and the screens. The world is 160 x 90 units (the TV's shape),
 * `y` grows downwards and the race runs clockwise.
 */
export type Pt = readonly [x: number, y: number];

export const WORLD_W = 160;
export const WORLD_H = 90;
/** Half the width of the tarmac and of the dirt shortcuts. */
export const ROAD_HALF = 5.5;
export const DIRT_HALF = 4.8;

const CORNERS: Pt[] = [
  [28, 14], [70, 13], [118, 14], [142, 20], [148, 44], [142, 68], [124, 77], [108, 72], [100, 52], [84, 46], [68, 52],
  [60, 72], [44, 78], [24, 78], [13, 68], [16, 58], [36, 54], [42, 44], [34, 35], [15, 32], [13, 22],
];
const SAMPLES = 8;

/** The middle of the road: a closed line through `CORNERS`, rounded off. */
export const LOOP: Pt[] = CORNERS.flatMap((p1, i) => {
  const n = CORNERS.length;
  const [p0, p2, p3] = [CORNERS[(i + n - 1) % n]!, CORNERS[(i + 1) % n]!, CORNERS[(i + 2) % n]!];
  return Array.from({ length: SAMPLES }, (_, k): Pt => {
    const t = k / SAMPLES;
    const at = (a: number, b: number, c: number, d: number) =>
      0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
    return [at(p0[0], p1[0], p2[0], p3[0]), at(p0[1], p1[1], p2[1], p3[1])];
  });
});

/** The crate run cuts under the chicane; the jump cuts the lagoon bend. */
export const CRATE_RUN: [Pt, Pt] = [[122, 80], [46, 80]];
export const JUMP_RUN: [Pt, Pt] = [[14, 60], [14, 32]];

export const POND = { x: 17, y: 45, rx: 9.5, ry: 5.5 };
/** A car that crosses this strip driving up the screen fast enough takes off. */
export const RAMP = { x0: 9.5, x1: 18.5, y0: 51.5, y1: 55 };
/** Where a jump comes down, and where a car fished out of the lagoon is put back. */
export const LANDING_Y = 37.5;
export const RESPAWN: Pt = [14, 62];

export const CRATE_R = 2.2;
export const CRATES: Pt[] = [[86, 76], [86, 80.2], [86, 84.4]];

/** Passed in order; the first is the finish line. Both routes go through every one. */
export const CHECKPOINTS: Pt[] = [[74, 13], [148, 44], [36, 78], [14, 25]];
export const CHECKPOINT_R = 11;
export const START_X = 66;

export const enum Surface { Grass, Road, Dirt, Pond }

function distToSegment(x: number, y: number, a: Pt, b: Pt): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}

function surfaceOf(x: number, y: number): Surface {
  if (((x - POND.x) / POND.rx) ** 2 + ((y - POND.y) / POND.ry) ** 2 < 1) return Surface.Pond;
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
