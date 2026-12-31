import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng } from '../../../../assets/kit/png';
import { decor, fixture, Pic, road, scenery, tile } from '../../../../assets/kit/worlds/index.js';

// npx tsx packages/games/tap-derby/assets/build.ts: draws this game's scenery from the sprite kit's own code.
// The Derby's pictures are the still parts of the kit's "Sunset rally" scene (`rally` in assets/kit/worlds/scene.js).
const SEED = 171;
const W = 640;
const INK = '#342050';
const WHITE = '#fff8ee';

const LAWN = '#5abd5a';

/** One side of a track: a sky, what grows under it, and the rail the lanes start under. */
interface Side {
  sky: 'sunset' | 'morning' | 'night';
  ground: string;
  /** The rail's boards. */
  rail: string;
  /** Rows of fixtures on the ground: which, how many, how far apart, and how big. */
  rows: Array<{ name: string; from: number; every: number; y: number; scale: (i: number) => number }>;
  /** What stands in the strip under the last lane, in turn. */
  verge: Array<{ name: string; scale: number }>;
}

/** The Derby: apple trees, hedge and a white rail at sunset. */
const DERBY: Side = {
  sky: 'sunset',
  ground: LAWN,
  rail: WHITE,
  rows: [
    { name: 'oak', from: 30, every: 76, y: 180, scale: (i) => 0.66 + (i % 4) * 0.17 },
    { name: 'bush', from: 12, every: 46, y: 182, scale: () => 0.78 },
  ],
  verge: ['flower', 'bush', 'bush'].map((name) => ({ name, scale: 1.1 })),
};
/** The Sprint: palms and beach huts' lanterns by the sea in the morning. */
const BEACH: Side = {
  sky: 'morning',
  ground: '#ffcf68',
  rail: '#ff6f61',
  rows: [
    { name: 'palm', from: 22, every: 88, y: 181, scale: (i) => 0.8 + (i % 3) * 0.2 },
    { name: 'rock', from: 66, every: 176, y: 182, scale: () => 0.8 },
    { name: 'coral', from: 150, every: 176, y: 182, scale: () => 0.8 },
  ],
  verge: [
    { name: 'coral', scale: 0.9 },
    { name: 'rock', scale: 0.8 },
    { name: 'reed', scale: 0.9 },
  ],
};
/** The Steeplechase: a wood at night, lit by lamps along the rail. */
const NIGHT: Side = {
  sky: 'night',
  ground: '#277076',
  rail: '#ffd95a',
  rows: [
    { name: 'spruce', from: 6, every: 52, y: 180, scale: (i) => 0.72 + ((i * 5) % 4) * 0.16 },
    { name: 'lamp', from: 44, every: 156, y: 182, scale: () => 1 },
    { name: 'bush', from: 26, every: 61, y: 182, scale: () => 0.7 },
  ],
  verge: [
    { name: 'mushroom', scale: 1 },
    { name: 'bush', scale: 1 },
    { name: 'bush', scale: 1.1 },
  ],
};

/** The trackside: the sky and its clouds, what grows along the track, and the rail. */
function trackside({ sky, ground, rail, rows }: Side): Pic {
  const h = 184;
  const p = new Pic(W, h);
  p.blit(scenery(sky, SEED), 0, 0);
  if (sky !== 'night') [60, 250, 420, 580].forEach((x, k) => decor(p, 'cloud', x, 72 + (k % 2) * 34, 0, 0.47 + 0.17 * k));
  if (sky === 'morning') sea(p);
  p.b(0, 169, W, h - 169, ground);
  for (const { name, from, every, y, scale } of rows) for (let i = 0; from + i * every < W + 20; i++) decor(p, name, from + i * every, y, 0, scale(i));
  for (let i = 0; i < 20; i++) p.b(i * 32 + 12, 171, 5, 13, INK);
  p.b(0, 173, W, 5, rail);
  return p;
}

/** The lagoon behind the beach, with a line of foam along the sand. */
function sea(p: Pic): void {
  p.b(0, 148, W, 24, '#21bdea');
  p.b(0, 148, W, 2, '#73faff');
  for (let i = 0; i < 26; i++) p.b((i * 97) % W, 153 + ((i * 5) % 12), 12, 1, '#73faff');
  p.b(0, 166, W, 3, WHITE);
}

/** The strip of green, or of sand, under the last lane. */
function verge({ ground, verge }: Side): Pic {
  const p = new Pic(W, 28);
  p.b(0, 0, W, 28, ground);
  for (let j = 0; j < 14; j++) {
    const { name, scale } = verge[j % verge.length]!;
    decor(p, name, 20 + j * 46, 26, 0, scale);
  }
  return p;
}

/** Lays the kit's ink over part of a picture, as thin as `alpha`. */
function shade(p: Pic, x: number, y: number, w: number, h: number, alpha: number): void {
  const rgba = new Uint8ClampedArray(p.pixels.buffer);
  for (let j = y; j < y + h; j++) {
    for (let i = x; i < x + w; i++) {
      const at = (j * p.w + i) * 4;
      const under = rgba[at + 3]! / 255;
      const whole = alpha + under * (1 - alpha);
      [0x20, 0x14, 0x39].forEach((c, k) => (rgba[at + k] = (c * alpha + rgba[at + k]! * under * (1 - alpha)) / whole));
      rgba[at + 3] = whole * 255;
    }
  }
}

/** A lane of a level without a road: 64 by 26 of a terrain's top, between two boards, in the dark or not. */
function lane(material: string, board: string, dusk = 0): Pic {
  const p = new Pic(64, 26);
  for (const [k, x] of [0, 32].entries()) p.blit(tile(material, 15, 'top', k), x, -3);
  if (dusk) shade(p, 0, 0, 64, 26, dusk);
  for (const y of [0, 23]) {
    p.b(0, y, 64, 3, board);
    p.b(0, y === 0 ? 2 : 23, 64, 1, INK);
  }
  return p;
}

/** The fence across a lane, 20 by 30 with the lane in its lower 26 rows: up, then with its poles knocked down. */
function fence(): Pic {
  const p = new Pic(40, 30);
  /** A striped pole from (x, y) on the far side of the lane to (x + dx, y + dy) on the near one, with its shadow `up` below. */
  const pole = (x: number, y: number, dx: number, dy: number, up = 0) => {
    const at = (i: number) => x + Math.round((i / dy) * dx);
    if (up) for (let i = 0; i <= dy; i++) shade(p, at(i) + 3, y + i + up, 4, 1, 0.35);
    for (let i = -1; i <= dy + 1; i++) p.b(at(i) - 1, y + i, 6, 1, INK);
    for (let i = 0; i <= dy; i++) {
      p.b(at(i), y + i, 4, 1, Math.floor(i / 3) % 2 ? WHITE : '#ff4c59');
      p.b(at(i) + 3, y + i, 1, 1, Math.floor(i / 3) % 2 ? '#d9c2d6' : '#b52a58');
    }
  };
  const post = (x: number, base: number) => {
    p.b(x - 1, base - 11, 7, 12, INK);
    p.b(x, base - 10, 5, 10, '#ffcb73');
    p.b(x + 3, base - 9, 2, 9, '#db8552');
    p.b(x, base - 10, 5, 2, '#fff0a0');
  };
  post(12, 13);
  pole(10, 7, -6, 16, 5);
  post(2, 28);
  post(32, 13);
  pole(27, 12, 8, 12);
  pole(29, 9, -5, 16);
  post(22, 28);
  return p;
}

/** Rows `y` to `y + h` of a picture, `x` to `x + w` across. */
function crop(src: Pic, x: number, y: number, w: number, h: number): Pic {
  const p = new Pic(w, h);
  p.blit(src, -x, -y);
  return p;
}

const out = (name: string, art: Pic) =>
  writeFileSync(join(import.meta.dirname, `${name}.png`), encodePng(new Uint8Array(art.pixels.buffer), art.w, art.h));

out('trackside', trackside(DERBY));
out('verge', verge(DERBY));
out('trackside-beach', trackside(BEACH));
out('verge-beach', verge(BEACH));
out('trackside-night', trackside(NIGHT));
out('verge-night', verge(NIGHT));
// One lane of the straight clay road, edge to edge: 26 rows around the tile's middle.
out('clay', crop(road('clay', 10, 1), 0, 19, 64, 26));
out('sand', lane('dunes', WHITE));
out('turf', lane('moss', '#aab4e8', 0.3));
out('fence', fence());
// The finish fixture's checkerboard: four 4 px squares each way.
out('finish', crop(fixture('finish', 0), 32, 64, 16, 16));
