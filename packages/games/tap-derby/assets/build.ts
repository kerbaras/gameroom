import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng } from '../../../../assets/kit/png';
import { decor, fixture, Pic, road, scenery } from '../../../../assets/kit/worlds/index.js';

// npx tsx packages/games/tap-derby/assets/build.ts: draws this game's scenery from the sprite kit's own code.
// The pictures are the still parts of the kit's "Sunset rally" scene (`rally` in assets/kit/worlds/scene.js).
const SEED = 171;
const W = 640;
const INK = '#342050';
const WHITE = '#fff8ee';

/** The trackside: sunset sky, clouds, apple trees, hedge and the white rail the lanes start under. */
function trackside(): Pic {
  const h = 184;
  const p = new Pic(W, h);
  p.blit(scenery('sunset', SEED), 0, 0);
  [60, 250, 420, 580].forEach((x, k) => decor(p, 'cloud', x, 72 + (k % 2) * 34, 0, 0.47 + 0.17 * k));
  p.b(0, 169, W, h - 169, '#5abd5a');
  for (let i = 0; i < 9; i++) decor(p, 'oak', 30 + i * 76, 180, 0, 0.66 + (i % 4) * 0.17);
  for (let i = 0; i < 15; i++) decor(p, 'bush', 12 + i * 46, 182, 0, 0.78);
  for (let i = 0; i < 20; i++) p.b(i * 32 + 12, 171, 5, 13, INK);
  p.b(0, 173, W, 5, WHITE);
  return p;
}

/** The strip of hedge and flowers under the last lane. */
function verge(): Pic {
  const p = new Pic(W, 28);
  p.b(0, 0, W, 28, '#5abd5a');
  for (let j = 0; j < 14; j++) decor(p, j % 3 ? 'bush' : 'flower', 20 + j * 46, 26, 0, 1.1);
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

out('trackside', trackside());
out('verge', verge());
// One lane of the straight clay road, edge to edge: 26 rows around the tile's middle.
out('clay', crop(road('clay', 10, 1), 0, 19, 64, 26));
// The finish fixture's checkerboard: four 4 px squares each way.
out('finish', crop(fixture('finish', 0), 32, 64, 16, 16));
