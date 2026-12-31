import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng } from '../../../../assets/kit/png';
import { blend, fixture, Pic, scenery, tile } from '../../../../assets/kit/worlds/index.js';

// npx tsx packages/games/burrow-blast/assets/build.ts: draws the islands and the canyon from the sprite kit's own code.
// The hills' pictures, the gear and the shots were cut from the kit's built sheets (see ../CREDITS.md).
const [W, H] = [640, 352];

/** Whole numbers that look random and are the same every time. */
const dice = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

/** An evening in the canyon: a hot sky, the sun, and three ranges of flat-topped rocks in bands of red. */
function canyon(): Pic {
  const p = new Pic(W, H);
  const sky = ['#2c5f8f', '#5aa6b8', '#f6d9a0', '#ff9f5c'];
  for (let y = 0; y < H; y += 3) {
    const at = Math.min(2.999, (y / 230) * 3);
    p.b(0, y, W, 3, blend(sky[Math.floor(at)]!, sky[Math.floor(at) + 1]!, at % 1));
  }
  for (let j = 0; j < 5; j++) p.dot(452, 150, 66 - j * 7, blend('#ffc27a', '#fff3c4', 0.1 + j * 0.16));
  p.dot(452, 150, 30, '#fff8ee');
  // Thin clouds, drawn out by the wind.
  const roll = dice(41);
  for (let i = 0; i < 14; i++) {
    const [x, y, w] = [roll() * W, 34 + roll() * 120, 50 + roll() * 120];
    p.b(x, y, w, 3, '#ffe9c4');
    p.b(x + w * 0.2, y - 3, w * 0.5, 3, '#fff8ee');
    p.b(x + w * 0.3, y + 3, w * 0.6, 2, '#f7bf8f');
  }
  // Pale with distance, so that the gorge reads as open air against the ground the moles stand on.
  for (const [base, light, dark, seed, low, tall] of [
    [H, '#f3b98c', '#e3a083', 7, 60, 70],
    [H, '#dd9a86', '#c58283', 19, 90, 60],
    [H, '#b98291', '#9c6c86', 31, 120, 40],
  ] as const) {
    const next = dice(seed * 997);
    for (let x = -40; x < W; ) {
      const wide = 54 + Math.floor(next() * 90);
      const top = base - (H - 150 - low) - Math.floor(next() * tall);
      for (let y = top; y < H; y += 4) {
        // A step out every so often on the way down, and a band of another colour.
        const out = Math.floor((y - top) / 28) * 6 + ((y >> 2) % 5 === 0 ? 2 : 0);
        const band = Math.floor((y - top) / 12) % 3;
        const face = band === 1 ? blend(light, dark, 0.35) : light;
        p.b(x - out, y, wide + out * 2, 4, face);
        p.b(x + wide * 0.62 + out * 0.4, y, wide * 0.38 + out * 0.6, 4, band === 1 ? blend(dark, '#6b4470', 0.18) : dark);
      }
      p.b(x, top, wide, 3, blend(light, '#fff3c4', 0.45));
      x += wide + 10 + Math.floor(next() * 60);
    }
  }
  return p;
}

const strip = (name: string): Pic => {
  const p = new Pic(640, 96);
  for (let i = 0; i < 8; i++) p.blit(fixture(name, i), i * 80, 0);
  return p;
};
/** The top 16 rows of a tile open to the sky. */
const turf = (material: string): Pic => {
  const p = new Pic(32, 16);
  p.blit(tile(material, 14, 'side', 1), 0, 0);
  return p;
};

const out = (name: string, art: Pic) =>
  writeFileSync(join(import.meta.dirname, `${name}.png`), encodePng(new Uint8Array(art.pixels.buffer), art.w, art.h));

for (const [look, material, sky] of [['islands', 'dunes', scenery('lagoon', 171)], ['canyon', 'copper', canyon()]] as const) {
  out(`background-${look}`, sky);
  out(`ground-${look}`, tile(material, 15, 'side', 1));
  out(`turf-${look}`, turf(material));
}
for (const name of ['palm', 'coral', 'reed', 'cactus', 'oreVein']) out(`fixture-${name}`, strip(name));
