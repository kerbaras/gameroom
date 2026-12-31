import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng } from '../../../../assets/kit/png';
import { blend, decor, fixture, life, Pic, scenery, tile } from '../../../../assets/kit/worlds/index.js';

// npx tsx packages/games/tug-of-war/art/build.ts: draws the winter lake and the volcano from the sprite kit's own code.
// The lagoon's pictures were cut from the kit's built sheets (see CREDITS).
const W = 640;
/** The gap between the banks, in the middle of the ground. */
const GAP = { from: 256, to: 384 };
const INK = '#201439';

/** The banks and what lies between them, 640 by 64, as `ground.png` is for the lagoon. */
function ground(bank: string, pool: string): Pic {
  const p = new Pic(W, 64);
  for (let x = GAP.from; x < GAP.to; x += 32) {
    p.blit(tile(pool, 14, 'top', x / 32), x, 2);
    p.blit(tile(pool, 15, 'top', x / 32 + 1), x, 34);
  }
  p.b(GAP.from, 0, GAP.to - GAP.from, 2, INK);
  for (let x = 0; x < W; x += 32) {
    if (x >= GAP.from && x < GAP.to) continue;
    const edge = x + 32 === GAP.from ? 13 : x === GAP.to ? 7 : 15;
    p.blit(tile(bank, edge & 14, 'side', x / 32), x, 0);
    p.blit(tile(bank, edge, 'side', x / 32 + 1), x, 32);
  }
  p.b(GAP.from - 2, 0, 2, 64, INK);
  p.b(GAP.to, 0, 2, 64, INK);
  return p;
}

/** A lake in the mountains: the kit's winter sky, with snowed-in pines at both ends. */
function frost(): Pic {
  const p = new Pic(W, 360);
  p.blit(scenery('winter', 41), 0, 0);
  for (const [x, y, s] of [[40, 306, 1.5], [118, 302, 1.1], [180, 300, 0.8], [470, 300, 0.8], [532, 302, 1.2], [606, 306, 1.6]] as const) decor(p, 'snowPine', x, y, 0, s);
  return p;
}

/** The volcano: the kit's night sky lit red from below, and a cone with lava down its sides. */
function volcano(): Pic {
  const p = new Pic(W, 360);
  p.blit(scenery('night', 41), 0, 0);
  // The glow climbs the sky from the ground.
  const rgba = new Uint8ClampedArray(p.pixels.buffer);
  for (let y = 0; y < p.h; y++) {
    const glow = Math.min(0.62, Math.max(0, (Math.floor(y / 6) * 6 - 60) / 340));
    for (let at = y * W * 4; at < (y + 1) * W * 4; at += 4) [0xd8, 0x3a, 0x3a].forEach((c, k) => (rgba[at + k] = rgba[at + k]! * (1 - glow) + c * glow));
  }
  const [cx, top, foot] = [320, 118, 356];
  const half = (y: number) => 34 + Math.round(((y - top) / 3) ** 1.13 * 2.1);
  for (let y = top; y < foot; y += 2) {
    const w = half(y);
    const wobble = Math.round(Math.sin(Math.floor((y - top) / 10) * 1.9) * 4);
    p.b(cx - w + wobble - 2, y, w * 2 + 4, 2, INK);
    p.b(cx - w + wobble, y, w * 2, 2, '#4a2350');
    p.b(cx - w + wobble, y, Math.round(w * 0.5), 2, '#6d2f58');
    p.b(cx + Math.round(w * 0.45), y, Math.round(w * 0.55) + wobble, 2, '#35193f');
  }
  // The crater, and the lava that runs over its rim.
  p.b(cx - 36, top - 4, 72, 8, INK);
  p.b(cx - 32, top - 4, 64, 6, '#ff772a');
  p.b(cx - 26, top - 4, 52, 3, '#fffa63');
  for (const [from, sway, long, wide] of [[-22, -0.62, 150, 9], [2, 0.12, 196, 11], [24, 0.7, 112, 7]] as const) {
    for (let j = 0; j < long; j += 2) {
      const x = cx + from + Math.round(sway * j * 0.62 + Math.sin(j * 0.13) * 4);
      const w = Math.max(3, Math.round(wide * (1 - (j / long) * 0.6)));
      p.b(x - w / 2 - 2, top + 2 + j, w + 4, 2, '#bc3550');
      p.b(x - w / 2, top + 2 + j, w, 2, '#ff772a');
      if (w > 5) p.b(x - w / 4, top + 2 + j, w / 2, 2, j % 14 < 9 ? '#fffa63' : '#ffb545');
    }
  }
  // Smoke over the crater, lit from below.
  for (let i = 0; i < 9; i++) p.dot(cx - 14 + i * 7 + Math.round(Math.sin(i) * 12), top - 22 - i * 11, 20 + i * 2, blend('#8a3352', '#3a2150', i / 9));
  for (let i = 0; i < 26; i++) p.b((i * 89 + 40) % W, 70 + ((i * 53) % 230), 2, 2, i % 3 ? '#ffb545' : '#ff772a');
  return p;
}

const out = (name: string, art: Pic) =>
  writeFileSync(join(import.meta.dirname, `${name}.png`), encodePng(new Uint8Array(art.pixels.buffer), art.w, art.h));
/** A creature of the kit stood on the foot of a fixture's box, so the two are placed alike. */
const standing = (name: string): Pic => {
  const p = new Pic(80, 96);
  life(p, name, 'idle', 0, 40, 80);
  return p;
};

out('ground-frost', ground('frost', 'lagoon'));
out('ground-volcano', ground('copper', 'magma'));
out('frost', frost());
out('volcano', volcano());
out('snow-pine', fixture('snowPine'));
out('ice-block', standing('iceBlock'));
out('crystal', standing('crystal'));
out('ore', fixture('oreVein'));
out('boulder', standing('boulder'));
