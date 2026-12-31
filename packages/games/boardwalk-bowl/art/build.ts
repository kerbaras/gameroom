import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng } from '../../../../assets/kit/png';
import { Pic, tile } from '../../../../assets/kit/worlds/index.js';

// npx tsx packages/games/boardwalk-bowl/art/build.ts: draws the ground of the two later alleys from the sprite kit's
// own tiles, and the bumper. The first alley's pictures were cut from the kit's built sheets (see CREDITS.md).
const INK = '#201439';

/** Four tiles of a material, so the floor does not show the same one over and over. */
function floor(material: string): Pic {
  const p = new Pic(64, 64);
  for (let i = 0; i < 4; i++) p.blit(tile(material, 15, 'top', i), (i % 2) * 32, i > 1 ? 32 : 0);
  return p;
}

/** An ellipse, row by row. */
function disc(p: Pic, cx: number, cy: number, rx: number, ry: number, color: string): void {
  for (let y = -ry; y <= ry; y++) {
    const half = Math.round(rx * Math.sqrt(1 - (y / (ry + 0.5)) ** 2));
    p.b(cx - half, cy + y, half * 2, 1, color);
  }
}

/** A pinball table's bumper, dark and lit, side by side: a skirt on the boards, a post, and a cap with a star. */
function bumper(): Pic {
  const p = new Pic(88, 44);
  for (const [i, { cap, shade, rim, star }] of [
    { cap: '#ff4f8b', shade: '#c22f77', rim: '#fff8ee', star: '#ffdf4d' },
    { cap: '#fff3a6', shade: '#ffb545', rim: '#ffffff', star: '#ff4f8b' },
  ].entries()) {
    const x = 22 + i * 44;
    disc(p, x, 33, 14, 7, INK);
    disc(p, x, 32, 12, 5, i ? '#ffffff' : '#57f5ce');
    disc(p, x, 31, 9, 3, i ? '#ffe98a' : '#2aa9a5');
    p.b(x - 8, 19, 16, 12, INK);
    p.b(x - 6, 19, 12, 11, '#fff8ee');
    p.b(x + 2, 19, 4, 11, '#c9b9e8');
    disc(p, x, 18, 15, 9, INK);
    disc(p, x, 18, 13, 7, shade);
    disc(p, x, 16, 13, 7, rim);
    disc(p, x, 16, 11, 5, cap);
    // The star, five points of it, as small as pixels let it be.
    for (const [dx, dy, w] of [[-1, -4, 2], [-2, -3, 4], [-6, -2, 12], [-4, -1, 8], [-3, 0, 6], [-4, 1, 3], [1, 1, 3], [-5, 2, 2], [3, 2, 2]] as const) p.b(x + dx, 16 + dy, w, 1, star);
  }
  return p;
}

const out = (name: string, art: Pic) =>
  writeFileSync(join(import.meta.dirname, `${name}.png`), encodePng(new Uint8Array(art.pixels.buffer), art.w, art.h));

out('sand', floor('dunes'));
out('stone', floor('dungeon'));
out('bumper', bumper());
