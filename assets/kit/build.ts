import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { encodePng } from './png';
import { banks, type Bank } from './sheets';

// npm run assets [-- <bank> ...]: writes the kit's sprite sheets to dist/kit, all of them or only the named banks.
const OUT = 'dist/kit';
const all = Object.keys(banks) as Bank[];
const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !all.includes(name as Bank));
if (unknown.length) {
  console.error(`No such bank: ${unknown.join(', ')}. Choose from ${all.join(', ')}.`);
  process.exit(1);
}

for (const name of wanted.length ? (wanted as Bank[]) : all) {
  rmSync(join(OUT, name), { recursive: true, force: true });
  let files = 0;
  for (const { path, art, meta } of banks[name]()) {
    const file = join(OUT, path);
    mkdirSync(dirname(file), { recursive: true });
    if (art) writeFileSync(`${file}.png`, encodePng(art.bytes() as Uint8Array, art.w, art.h));
    if (meta) writeFileSync(`${file}.json`, JSON.stringify(meta));
    files += Number(!!art) + Number(!!meta);
  }
  console.log(`${name.padEnd(9)} ${files} files`);
}
console.log(`Written to ${OUT}/`);
