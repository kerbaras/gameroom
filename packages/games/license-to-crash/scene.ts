import { CELL, CHECKPOINTS, CRATE_RUN, JUMP_RUN, LEFT, POND, RAMP, ROAD_HALF, ROUTE, START_X, Surface, TOP, WORLD_H, WORLD_W, surfaceAt, type Pt } from './track';
import { fixtures, groundSheet, groundTile, life, roadTile, sheet, type Fixture, type Rect, type RoadStyle } from './sprites';
import { kit } from './kit';

/** The ground is painted at the kit's own size, four of its pixels to a world unit, and stretched to the TV. */
export const PX = 4;
export const GROUND_W = WORLD_W * PX;
export const GROUND_H = WORLD_H * PX;
const TILE = kit.terrain.cell[0];
const ROAD = kit.roads.cell[0];

/** The side of a square a step leaves by, in the kit's tile masks. */
const side = ([dx, dy]: Pt) => (dy < 0 ? 1 : dx > 0 ? 2 : dy > 0 ? 4 : 8);

type Tile = { col: number; row: number; style: RoadStyle; lanes: number; mask: number };
/** The dirt shortcuts lie under the tarmac: a stub out of each square they leave the road by, straight tiles between. */
const DIRT: Tile[] = [CRATE_RUN, JUMP_RUN].flatMap(([from, to]) => {
  const [a, b] = [from, to].map(([x, y]) => [Math.round((x - LEFT) / CELL - 0.5), Math.round((y - TOP) / CELL - 0.5)] as const);
  const step: Pt = [Math.sign(b![0] - a![0]), Math.sign(b![1] - a![1])];
  const length = Math.abs(b![0] - a![0]) + Math.abs(b![1] - a![1]);
  return Array.from({ length: length + 1 }, (_, k) => ({
    col: a![0] + step[0] * k,
    row: a![1] + step[1] * k,
    style: 'clay' as const,
    lanes: 2,
    mask: (k < length ? side(step) : 0) | (k ? side([-step[0], -step[1]]) : 0),
  }));
});
const TARMAC: Tile[] = ROUTE.map(({ col, row, from, to }) => ({ col, row, style: 'asphalt', lanes: 3, mask: side([-from[0], -from[1]]) | side(to) }));

type Thing = { x: number; y: number; scale: number } & ({ fixture: Fixture } | { pet: 'corgi' | 'tabby' | 'chick' });

/** Trees, bushes, rocks and flowers, dealt over the grass the same way every time, and the crowd by the line. */
const SCENERY: Thing[] = (() => {
  const out: Thing[] = [];
  let seed = 11;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const grass = (x: number, y: number) => x > 1 && x < WORLD_W - 1 && y > 1 && y < WORLD_H && surfaceAt(x, y) === Surface.Grass;
  const clear = (x: number, y: number, spots: number[][]) => spots.every(([dx, dy]) => grass(x + dx!, y + dy!));
  const low = [[0, 0], [3.5, 0], [-3.5, 0], [0, -3], [0, 1.5]];
  const tall = [...low, [6, -1], [-6, -1], [6, -8], [-6, -8], [0, -9], [0, -17], [5, -15], [-5, -15]];
  for (let i = 0; i < 900 && out.length < 54; i++) {
    const [x, y] = [3 + next() * (WORLD_W - 6), 4 + next() * (WORLD_H - 5)];
    const pick = next();
    const fixture: Fixture = pick < 0.34 ? 'flower' : pick < 0.56 ? 'bush' : pick < 0.68 ? 'rock' : pick < 0.86 ? 'oak' : 'spruce';
    const tree = fixture === 'oak' || fixture === 'spruce';
    // The scoreboard, the logo and the crowd have the grass inside the circuit's top half.
    if (x > 40 && x < 136 && y > 20 && y < (x < 74 ? 70 : 38)) continue;
    if (!clear(x, y, tree ? tall : low) || out.some((o) => Math.hypot(o.x - x, (o.y - y) * 1.6) < (tree ? 9 : 6))) continue;
    out.push({ x, y, fixture, scale: tree ? 0.8 : 0.89 });
  }
  const [lineX, lineY] = CHECKPOINTS[0]!;
  const rail = lineY + ROAD_HALF + 6.5;
  (['corgi', 'tabby', 'chick', 'tabby', 'corgi'] as const).forEach((pet, i) => out.push({ x: lineX - 22 + i * 6.5, y: rail + (i % 2) * 1.6, pet, scale: pet === 'chick' ? 0.5 : 0.62 }));
  out.push({ x: lineX - 28, y: rail + 1, fixture: 'lamp', scale: 0.7 }, { x: lineX + 9.5, y: rail + 1, fixture: 'lamp', scale: 0.7 });
  // A pennant by each checkpoint, a signpost where a shortcut leaves the road, reeds and a buoy by the lagoon.
  out.push(
    { x: CHECKPOINTS[1]![0] + ROAD_HALF + 3.5, y: CHECKPOINTS[1]![1] + 3, fixture: 'checkpoint', scale: 0.8 },
    { x: CHECKPOINTS[2]![0], y: CHECKPOINTS[2]![1] - ROAD_HALF - 1.5, fixture: 'checkpoint', scale: 0.8 },
    { x: CHECKPOINTS[3]![0] - ROAD_HALF - 3.5, y: CHECKPOINTS[3]![1] + 6, fixture: 'checkpoint', scale: 0.8 },
    { x: CRATE_RUN[0][0] - 1, y: CRATE_RUN[0][1] - ROAD_HALF - 2.5, fixture: 'sign', scale: 0.75 },
    { x: POND.x - POND.rx + 1, y: POND.y - POND.ry + 0.5, fixture: 'reed', scale: 0.8 },
    { x: POND.x + POND.rx - 1, y: POND.y + POND.ry + 1.5, fixture: 'reed', scale: 0.8 },
  );
  return out.sort((a, b) => a.y - b.y);
})();

/** Paints everything on the island that no player moves, as it stands `ms` into the kit's clips. False until the sheets have loaded. */
export function paintIsland(c: CanvasRenderingContext2D, ms: number): boolean {
  const [roads, props, koi] = [sheet('roads'), sheet('terrain-props'), sheet('koi')];
  const tops = [0, 1, 2, 3].map(groundSheet);
  const pets = { corgi: sheet('corgi'), tabby: sheet('tabby'), chick: sheet('chick') };
  if (!roads || !props || !koi || tops.some((top) => !top) || Object.values(pets).some((pet) => !pet)) return false;
  c.imageSmoothingEnabled = false;
  const cell = (art: CanvasImageSource, [sx, sy, sw, sh]: Rect, pivot: readonly [number, number], x: number, y: number, scale = 1) =>
    c.drawImage(art, sx, sy, sw, sh, Math.round(x * PX - pivot[0] * scale), Math.round(y * PX - pivot[1] * scale), sw * scale, sh * scale);

  const meadow = groundTile('meadow', 15);
  for (let row = 0; row * TILE < GROUND_H; row++) {
    for (let col = 0; col * TILE < GROUND_W; col++) c.drawImage(tops[(col * 7 + row * 13 + ((col * row) % 3)) % 4]!, ...meadow, col * TILE, row * TILE, TILE, TILE);
  }
  for (const { col, row, style, lanes, mask } of [...DIRT, ...TARMAC]) {
    c.drawImage(roads, ...roadTile(style, lanes, mask), Math.round((LEFT + col * CELL) * PX), Math.round((TOP + row * CELL) * PX), ROAD, ROAD);
  }
  // The water is the kit's lagoon tile, stepping through its four variants.
  const water = tops[Math.floor(ms / 214) % 4]!;
  [2, 8].forEach((mask, i) => c.drawImage(water, ...groundTile('lagoon', mask), Math.round((POND.x - POND.rx) * PX) + i * TILE, Math.round((POND.y - POND.ry) * PX), TILE, TILE));
  cell(koi, life.cell('swim', ms), life.pivot, POND.x + Math.sin(ms / 1900) * 3.5, POND.y + 3.2, 0.42);
  cell(props, fixtures.cell('ramp', ms), fixtures.pivot, (RAMP.x0 + RAMP.x1) / 2, RAMP.y1 + 0.5);
  // The chequered line: the kit's finish tile, twice, across the three lanes.
  [0, 1].forEach((i) => cell(props, fixtures.cell('finish', 0), fixtures.pivot, START_X, CHECKPOINTS[0]![1] + i * ROAD_HALF, 0.75));

  for (const thing of SCENERY) {
    if ('pet' in thing) cell(pets[thing.pet]!, life.cell('idle', ms + thing.x * 97), life.pivot, thing.x, thing.y, thing.scale);
    else cell(props, fixtures.cell(thing.fixture, ms + thing.x * 31), fixtures.pivot, thing.x, thing.y, thing.scale);
  }
  return true;
}
