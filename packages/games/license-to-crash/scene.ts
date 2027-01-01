import { CELL, LEFT, ROAD_HALF, START_X, Surface, TOP, WORLD_H, WORLD_W, type Pt, type Track } from './track';
import { fixtures, groundSheet, groundTile, life, roadTile, sheet, type Fixture, type Rect, type RoadStyle } from './sprites';
import type { Stage } from '@tapup/engine/client/stage';
import { kit } from './kit';

/** The ground is laid out at the kit's own size, four of its pixels to a world unit, and stretched to the TV. */
export const PX = 4;
const GROUND_W = WORLD_W * PX;
const GROUND_H = WORLD_H * PX;
const TILE = kit.terrain.cell[0];
const ROAD = kit.roads.cell[0];

/** The side of a square a step leaves by, in the kit's tile masks. */
const side = ([dx, dy]: Pt) => (dy < 0 ? 1 : dx > 0 ? 2 : dy > 0 ? 4 : 8);

type Tile = { col: number; row: number; style: RoadStyle; lanes: number; mask: number };
type Thing = { x: number; y: number; scale: number } & ({ fixture: Fixture } | { pet: 'corgi' | 'tabby' | 'chick' });

/** The road tiles of a circuit and what stands on its grass. */
function survey(track: Track): { tiles: Tile[]; scenery: Thing[] } {
  const { crateRun, jump, checkpoints } = track;
  /** The dirt shortcuts lie under the road: a stub out of each square they leave the road by, straight tiles between. */
  const dirt: Tile[] = [crateRun, ...(jump ? [jump.run] : [])].flatMap(([from, to]) => {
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
  /** A square the road goes through twice is a crossroads: one tile with every side it leaves by. */
  const road = new Map<string, Tile>();
  for (const { col, row, from, to } of track.route) {
    const mask = side([-from[0], -from[1]]) | side(to);
    const laid = road.get(`${col},${row}`);
    if (laid) laid.mask |= mask;
    else road.set(`${col},${row}`, { col, row, style: track.road, lanes: 3, mask });
  }

  /** Trees, bushes, rocks and flowers, dealt over the grass the same way every time, and the crowd by the line. */
  const out: Thing[] = [];
  let seed = 11;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const grass = (x: number, y: number) => x > 1 && x < WORLD_W - 1 && y > 1 && y < WORLD_H && track.surfaceAt(x, y) === Surface.Grass;
  const clear = (x: number, y: number, spots: number[][]) => spots.every(([dx, dy]) => grass(x + dx!, y + dy!));
  const low = [[0, 0], [3.5, 0], [-3.5, 0], [0, -3], [0, 1.5]];
  const tall = [...low, [6, -1], [-6, -1], [6, -8], [-6, -8], [0, -9], [0, -17], [5, -15], [-5, -15]];
  for (let i = 0; i < 900 && out.length < 54; i++) {
    const [x, y] = [3 + next() * (WORLD_W - 6), 4 + next() * (WORLD_H - 5)];
    const pick = next();
    const fixture: Fixture = pick < 0.34 ? 'flower' : pick < 0.56 ? 'bush' : pick < 0.68 ? 'rock' : pick < 0.86 ? 'oak' : 'spruce';
    const tree = fixture === 'oak' || fixture === 'spruce';
    if (track.clear.some(([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1)) continue;
    if (!clear(x, y, tree ? tall : low) || out.some((o) => Math.hypot(o.x - x, (o.y - y) * 1.6) < (tree ? 9 : 6))) continue;
    out.push({ x, y, fixture, scale: tree ? 0.8 : 0.89 });
  }
  const [lineX, lineY] = checkpoints[0]!;
  const rail = lineY + ROAD_HALF + 6.5;
  (['corgi', 'tabby', 'chick', 'tabby', 'corgi'] as const).forEach((pet, i) => out.push({ x: lineX - 22 + i * 6.5, y: rail + (i % 2) * 1.6, pet, scale: pet === 'chick' ? 0.5 : 0.62 }));
  out.push({ x: lineX - 28, y: rail + 1, fixture: 'lamp', scale: 0.7 }, { x: lineX + 9.5, y: rail + 1, fixture: 'lamp', scale: 0.7 });
  // A pennant by each checkpoint, a signpost where the crate run leaves the road, reeds by the lagoon.
  out.push(
    ...track.pennants.map(([x, y]): Thing => ({ x, y, fixture: 'checkpoint', scale: 0.8 })),
    { x: track.sign[0], y: track.sign[1], fixture: 'sign', scale: 0.75 },
  );
  if (jump) {
    const { pond } = jump;
    out.push({ x: pond.x - pond.rx + 1, y: pond.y - pond.ry + 0.5, fixture: 'reed', scale: 0.8 }, { x: pond.x + pond.rx - 1, y: pond.y + pond.ry + 1.5, fixture: 'reed', scale: 0.8 });
  }
  return { tiles: [...dirt, ...road.values()], scenery: out.sort((a, b) => a.y - b.y) };
}

const surveys = new Map<Track, ReturnType<typeof survey>>();
function surveyOf(track: Track) {
  if (!surveys.has(track)) surveys.set(track, survey(track));
  return surveys.get(track)!;
}

const resizes = new Map<string, HTMLCanvasElement>();

/** A cell of a sheet at another size, in the kit's own pixels, so that it stays as blocky on the TV as the ground it stands on. */
function resized(art: HTMLImageElement, [sx, sy, sw, sh]: Rect, scale: number): HTMLCanvasElement {
  const key = `${art.src}:${sx},${sy},${sw},${sh}:${scale}`;
  let made = resizes.get(key);
  if (!made) {
    made = document.createElement('canvas');
    made.width = Math.ceil(sw * scale);
    made.height = Math.ceil(sh * scale);
    const c = made.getContext('2d')!;
    c.imageSmoothingEnabled = false;
    c.drawImage(art, sx, sy, sw, sh, 0, 0, sw * scale, sh * scale);
    resizes.set(key, made);
  }
  return made;
}

/** How long the island holds a picture: the kit's clips step no faster. */
const STEP_MS = 107;

/**
 * Draws everything on a circuit's island that no player moves. The grass and the road never change, so they are
 * painted once for a circuit and a screen size; what the kit animates is put over them on every step of its clips.
 */
export function createIsland(stage: Stage) {
  let shown = '';
  /** Draws the island as it stands `ms` into the kit's clips, or returns false where the screen already shows it. Nothing until the sheets have loaded. */
  return (ms: number, track: Track): void | false => {
    const step = Math.floor(ms / STEP_MS);
    const showing = `${track.id}:${step}:${stage.width}x${stage.height}`;
    if (showing === shown) return false;
    ms = step * STEP_MS;
    const { tiles, scenery } = surveyOf(track);
    const [roads, props, koi] = [sheet('roads'), sheet('terrain-props'), sheet('koi')];
    const tops = [0, 1, 2, 3].map(groundSheet);
    const pets = { corgi: sheet('corgi'), tabby: sheet('tabby'), chick: sheet('chick') };
    if (!roads || !props || !koi || tops.some((top) => !top) || Object.values(pets).some((pet) => !pet)) return;
    shown = showing;
    /** One of the kit's pixels, in CSS pixels. */
    const k = stage.width / GROUND_W;
    const cell = (art: HTMLImageElement, rect: Rect, pivot: readonly [number, number], x: number, y: number, scale = 1) => {
      const [sx, sy, sw, sh] = rect;
      const [left, top] = [Math.round(x * PX - pivot[0] * scale) * k, Math.round(y * PX - pivot[1] * scale) * k];
      if (scale === 1) return stage.put(stage.part(art, sx, sy, sw, sh), left, top, sw * k, sh * k);
      const small = resized(art, rect, scale);
      stage.put(stage.image(small, true), left, top, small.width * k, small.height * k);
    };

    const ground = stage.baked(`ground:${track.id}:${stage.width}x${stage.height}`, stage.width, stage.height, (c) => {
      c.imageSmoothingEnabled = false;
      c.scale(k, k);
      const meadow = groundTile('meadow', 15);
      for (let row = 0; row * TILE < GROUND_H; row++) {
        for (let col = 0; col * TILE < GROUND_W; col++) c.drawImage(tops[(col * 7 + row * 13 + ((col * row) % 3)) % 4]!, ...meadow, col * TILE, row * TILE, TILE, TILE);
      }
      for (const { col, row, style, lanes, mask } of tiles) {
        c.drawImage(roads, ...roadTile(style, lanes, mask), Math.round((LEFT + col * CELL) * PX), Math.round((TOP + row * CELL) * PX), ROAD, ROAD);
      }
    });
    stage.put(ground, 0, 0, stage.width, stage.height);

    // The water is the kit's lagoon tile, stepping through its four variants.
    if (track.jump) {
      const { pond, ramp } = track.jump;
      const water = tops[Math.floor(ms / 214) % 4]!;
      [2, 8].forEach((mask, i) => {
        const [sx, sy, sw, sh] = groundTile('lagoon', mask);
        stage.put(stage.part(water, sx, sy, sw, sh), (Math.round((pond.x - pond.rx) * PX) + i * TILE) * k, Math.round((pond.y - pond.ry) * PX) * k, TILE * k, TILE * k);
      });
      cell(koi, life.cell('swim', ms), life.pivot, pond.x + Math.sin(ms / 1900) * 3.5, pond.y + 3.2, 0.42);
      cell(props, fixtures.cell('ramp', ms), fixtures.pivot, (ramp.x0 + ramp.x1) / 2, ramp.y1 + 0.5);
    }
    // The chequered line: the kit's finish tile, twice, across the three lanes.
    [0, 1].forEach((i) => cell(props, fixtures.cell('finish', 0), fixtures.pivot, START_X, track.checkpoints[0]![1] + i * ROAD_HALF, 0.75));

    for (const thing of scenery) {
      if ('pet' in thing) cell(pets[thing.pet]!, life.cell('idle', ms + thing.x * 97), life.pivot, thing.x, thing.y, thing.scale);
      else cell(props, fixtures.cell(thing.fixture, ms + thing.x * 31), fixtures.pivot, thing.x, thing.y, thing.scale);
    }
  };
}
