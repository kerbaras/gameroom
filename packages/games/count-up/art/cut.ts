import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng } from '../../../../assets/kit/png';
import { fixture, Pic, scenery, tile } from '../../../../assets/kit/worlds/index.js';
import { FIXTURE, FIXTURES, GROUND } from '../kit';

// npx tsx packages/games/count-up/art/cut.ts: cuts this folder's sheets from the Sunset Club sprite kit (assets/kit).
const save = (name: string, art: Pic) => writeFileSync(join(import.meta.dirname, `${name}.png`), encodePng(new Uint8Array(art.bytes().buffer), art.w, art.h));

/** The top of a run of meadow ground seen from the side. A tile's mask says where the ground carries on: 2 right, 4 below, 8 left. */
function ground(masks: number[]): Pic {
  const top = new Pic(masks.length * GROUND.tile, GROUND.h);
  masks.forEach((mask, i) => top.blit(tile('meadow', mask, 'side', i % 4), i * GROUND.tile, 0));
  return top;
}

const fixtures = new Pic(FIXTURE.w * FIXTURE.frames, FIXTURE.h * FIXTURES.length);
FIXTURES.forEach((name, row) => {
  for (let i = 0; i < FIXTURE.frames; i++) fixtures.blit(fixture(name, i), i * FIXTURE.w, row * FIXTURE.h);
});

save('backdrop', scenery('morning'));
save('ground', ground(Array.from({ length: GROUND.tiles }, () => 14)));
save('ground-start', ground([6]));
save('ground-end', ground([12]));
save('fixtures', fixtures);
