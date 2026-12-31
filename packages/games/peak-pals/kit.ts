import { COLS, ROWS, type Parsed } from './levels';

/**
 * The sheets in `art/` are cut from the Sunset Club sprite kit (see CREDITS): this is where each piece is on them.
 * Everything is in the kit's own pixels, 32 to a tile.
 */
export const TILE = 32;

/** `terrain.png`: a row for each material and each of its four variants, a column for each of the 16 neighbour masks. */
export const MATERIALS = ['meadow', 'dunes', 'moon', 'frost', 'lagoon'] as const;
export type Material = (typeof MATERIALS)[number];
export const VARIANTS = 4;

/** `fixtures.png`: a row of eight frames for each, in cells of 80 × 96 that stand on (40, 80). */
export const FIXTURES = ['plate', 'gate', 'portal', 'box', 'sign', 'checkpoint', 'lantern', 'lamp', 'rock', 'reed', 'mushroom', 'cactus', 'flower', 'bush', 'oak', 'palm', 'spruce', 'snowPine', 'cloud'] as const;
export type Fixture = (typeof FIXTURES)[number];
export const FIXTURE = { w: 80, h: 96, x: 40, y: 80, frames: 8, ms: 130 };

/** `life.png`: a row for each creature's clip, in cells of 72 × 72 that stand on (36, 60), with how long each frame is held. */
const IDLE = [450, 260, 320, 180, 490, 95, 250, 410, 270, 160];
const FLAP = [72, 72, 72, 72, 72, 72];
export const LIFE = {
  barricade: IDLE,
  iceBlock: IDLE,
  crystal: IDLE,
  bluebird: FLAP,
  gull: FLAP,
  wisp: IDLE,
  tabby: [420, 310, 130, 400],
  chick: IDLE,
} as const;
export type Life = keyof typeof LIFE;
export const LIFE_CELL = { w: 72, h: 72, x: 36, y: 60 };
export const lifeRow = (name: Life) => Object.keys(LIFE).indexOf(name);
export const lifeClip = (name: Life) => ({ loop: true, frames: LIFE[name].map((ms) => ({ ms })) });
export const fixtureClip = { loop: true, frames: Array.from({ length: FIXTURE.frames }, () => ({ ms: FIXTURE.ms })) };

/** What each level is made of and dressed with, bottom of the mountain to the top. */
export interface Theme {
  material: Material;
  backdrop: 'morning' | 'sunset' | 'night' | 'winter';
  /** Stands tall behind the ground. */
  tree: Fixture;
  /** Every fourth column of the ground, and the near end of every ledge. */
  shrub: Fixture;
  /** Every third column of the ground. */
  bloom: Fixture;
  /** What a gate is built of, one to a tile. */
  gate: Life;
  flyer: Life;
  /** Sits by the door. */
  local: Life;
}
const MEADOW: Theme = { material: 'meadow', backdrop: 'morning', tree: 'oak', shrub: 'bush', bloom: 'flower', gate: 'barricade', flyer: 'bluebird', local: 'tabby' };
const DUNES: Theme = { material: 'dunes', backdrop: 'sunset', tree: 'palm', shrub: 'cactus', bloom: 'rock', gate: 'barricade', flyer: 'gull', local: 'chick' };
const MOON: Theme = { material: 'moon', backdrop: 'night', tree: 'lamp', shrub: 'mushroom', bloom: 'reed', gate: 'barricade', flyer: 'wisp', local: 'crystal' };
const FROST: Theme = { material: 'frost', backdrop: 'winter', tree: 'snowPine', shrub: 'rock', bloom: 'lantern', gate: 'iceBlock', flyer: 'bluebird', local: 'crystal' };
/** The pine woods above the meadow, at dusk. */
const PINES: Theme = { material: 'meadow', backdrop: 'sunset', tree: 'spruce', shrub: 'bush', bloom: 'mushroom', gate: 'barricade', flyer: 'gull', local: 'tabby' };
/** The ice near the top, after dark. */
const GLACIER: Theme = { material: 'frost', backdrop: 'night', tree: 'snowPine', shrub: 'rock', bloom: 'lantern', gate: 'iceBlock', flyer: 'wisp', local: 'crystal' };
/** One for each of `LEVELS`: the foothills, the cliffs, the summit. */
export const THEMES: Theme[] = [MEADOW, DUNES, MOON, FROST, PINES, DUNES, MOON, GLACIER, FROST, GLACIER, MOON, FROST];

/**
 * The level is painted this many tiles past each side wall, so that what stands against a wall and is drawn wider than
 * its body (a pal, its name tag) is not cut off by the edge of the screen. Each of those columns repeats the last one.
 */
export const MARGIN = 1;
const column = (x: number) => Math.min(COLS - 1, Math.max(0, x));

/** Rows painted above the level, so what reaches its top carries on to the top of a TV taller than the level. */
export const SKY = ROWS;

/** Ground carries on down past the bottom of the level, and up past the top of it where a wall reaches the top. */
export const solidAt = (map: Parsed, x: number, y: number) => (y >= ROWS ? true : map.solid[Math.max(0, y)]![column(x)]!);

/** The kit's neighbour mask of a ground tile: 1 for ground above it, 2 to its right, 4 below and 8 to its left. */
export const groundMask = (map: Parsed, x: number, y: number) =>
  (solidAt(map, x, y - 1) ? 1 : 0) | (solidAt(map, x + 1, y) ? 2 : 0) | (solidAt(map, x, y + 1) ? 4 : 0) | (solidAt(map, x - 1, y) ? 8 : 0);

export const waterAt = (map: Parsed, x: number, y: number) => map.water.some(([wx, wy]) => wx === column(x) && wy === y);

/** Water has a surface wherever there is no water above it, and is walled in everywhere else. */
export const waterMask = (map: Parsed, x: number, y: number) => (waterAt(map, x, y - 1) ? 15 : 14);

/** Which of a material's variants a tile is drawn with: the same every time, and mixed along a row. */
export const variantAt = (x: number, y: number) => ((x * 7 + y * 13 + ((x * y) % 5)) >>> 0) % VARIANTS;

/** A fixture standing in the level: `x` and `y` are where its foot is, in kit pixels. */
export interface Decor {
  name: Fixture;
  x: number;
  y: number;
  scale: number;
  /** Drawn behind the ground instead of on it. */
  behind?: boolean;
}

/** A stretch of ground with nothing on top of it, to stand things on. */
interface Run {
  y: number;
  from: number;
  to: number;
}

function runs(map: Parsed): Run[] {
  const out: Run[] = [];
  for (let y = 1; y < ROWS; y++) {
    let run: Run | null = null;
    for (let x = 0; x <= COLS; x++) {
      const surface = x < COLS && map.solid[y]![x]! && !map.solid[y - 1]![x]!;
      if (surface && run) run.to = x;
      else if (surface) out.push((run = { y, from: x, to: x }));
      else run = null;
    }
  }
  return out;
}

/** Ledges are short; the kit plants them differently from the ground. */
const LEDGE = 6;

/**
 * Dresses a level the way the kit's "gardens" map does: a shrub on every fourth column of the ground and a bloom on
 * every third, a shrub at the near end of each ledge, four tall trees behind the ground and a bank of low cloud.
 * Nothing is planted where the level has something of its own, so the door, plates, gates and crate stay clear.
 */
export function dress(map: Parsed, theme: Theme): Decor[] {
  const taken = new Set<string>();
  const take = (x: number, y: number) => taken.add(`${x},${y}`);
  // A bloom stands right of the middle of its tile, so the tile before each thing is kept clear too.
  for (const [x, y] of [...map.gates, ...map.plates, ...map.water, ...map.coins, map.key, ...(map.crate ? [map.crate] : [])]) for (const dx of [-1, 0]) take(x + dx, y);
  for (const dx of [-1, 0, 1]) take(map.door[0] + dx, map.door[1]);
  const free = (x: number, y: number) => !taken.has(`${x},${y - 1}`);
  const out: Decor[] = [];
  const ground = runs(map);
  const width = COLS * TILE;

  for (const at of [0.045, 0.445, 0.72, 0.99]) {
    const x = Math.min(COLS - 1, Math.floor(at * COLS));
    const under = ground.filter((run) => run.to - run.from >= LEDGE && x >= run.from && x <= run.to).pop();
    if (under && free(x, under.y)) out.push({ name: theme.tree, x: Math.round(at * width), y: under.y * TILE, scale: 1.25, behind: true });
  }
  const floor = Math.max(...ground.map((run) => run.y));
  // Daylight cloud would glow against the night sky.
  if (theme.backdrop !== 'night') for (let i = 0; i < 4; i++) out.push({ name: 'cloud', x: Math.round(width * (0.2 + i * 0.206)), y: floor * TILE - 44 + (i % 2) * 9, scale: 1.55, behind: true });

  for (const run of ground) {
    if (run.to - run.from < LEDGE) {
      if (free(run.from, run.y)) out.push({ name: theme.shrub, x: run.from * TILE + 12, y: run.y * TILE, scale: 0.89 });
      continue;
    }
    for (let x = run.from; x <= run.to; x++) {
      if (!free(x, run.y)) continue;
      if (x % 4 === 0 || x === COLS - 1) out.push({ name: theme.shrub, x: x * TILE + 16, y: run.y * TILE, scale: 0.89 });
      if (x % 3 === 0 && x !== 3) out.push({ name: theme.bloom, x: x * TILE + 23, y: run.y * TILE, scale: 0.89 });
    }
  }
  return out;
}
