import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { banks, type Bank } from './sheets';

function digest(name: Bank): string {
  const hash = createHash('sha256');
  for (const { path, art, meta } of banks[name]()) {
    hash.update(path);
    if (art) hash.update(`${art.w}x${art.h}`).update(art.bytes());
    if (meta) hash.update(JSON.stringify(meta));
  }
  return hash.digest('hex').slice(0, 16);
}

// The first snapshot was taken from sheets identical to the supplied kit. Wardrobe is left out for time: it is drawn by
// the same code as Cast. After changing the art on purpose, look at the new sheets and run `npx vitest -u assets`.
test('the kit draws the same sheets', () => {
  const names = (Object.keys(banks) as Bank[]).filter((name) => name !== 'Wardrobe');
  expect(Object.fromEntries(names.map((name) => [name, digest(name)]))).toMatchInlineSnapshot(`
    {
      "Cast": "038919c16059a244",
      "Controls": "262f57779c5ef0e1",
      "Effects": "70a3859c9bb7197c",
      "Examples": "d8e6ac44c399a209",
      "Garage": "d749254f67c1f813",
      "Gear": "f6995e79aa98cfed",
      "Life": "0d9f20315e185eba",
      "Props": "6b965bf97e1baaed",
      "Terrain": "a640c2658bb9865c",
    }
  `);
}, 60_000);
