#!/usr/bin/env node
// Run between the build and the deploy: `node scripts/keep-old-assets.mjs [site]`.
//
// A deploy replaces every file of the site, and a build names its scripts, styles and pictures by their content. So a
// TV or a phone that opened the page before the deploy asks for names the new build no longer has, and gets a 404 for
// the game it is about to play. This copies the files of the builds before, from the site as it is now, into the new
// one. `builds.json` lists the files of the build it came with, and every file with the time it was last part of the
// live build (a page can have opened on it until then); a file no live build has had for `KEEP_MS` is left behind.
//
// Keeping a game's old script only helps a page that moves to the new build by itself once its game is over
// (`apps/web/src/build.ts`), which `updates` in the list says of the build it came with. A page from a build before
// that stays on its code for good, and draws a blank phone when the server side of a game has changed. The one thing
// that reloads such a page is the 404 for a script it asks for, so the files of those builds are not kept.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MANIFEST = 'builds.json';
/** Longer than any page stays open: a room is closed after hours, not days. */
export const KEEP_MS = 2 * 24 * 60 * 60 * 1000;
const NAME = /^[\w.-]+$/;

/**
 * Adds to the build in `dir` the files under `assets/` that `site` serves from earlier builds, and writes the list.
 * Returns the names it kept. A site without a list (the first deploy with this step) has nothing to keep.
 */
export async function keepOldAssets({ dir, site, now = Date.now(), keepMs = KEEP_MS, fetch = globalThis.fetch }) {
  const assets = join(dir, 'assets');
  const built = (await readdir(assets)).filter((name) => NAME.test(name));
  const files = Object.fromEntries(built.map((name) => [name, now]));

  const listed = await fetch(new URL(`/${MANIFEST}`, site));
  // A path that is no file is answered with the page itself, so a list is one only if it reads as one.
  const before = listed.ok ? await listed.json().catch(() => null) : null;
  // The build this one replaces was live until now, whenever it was made.
  const live = new Set(Array.isArray(before?.built) ? before.built : []);
  const old = Object.entries(before?.updates === true ? (before.files ?? {}) : {})
    .map(([name, at]) => [name, live.has(name) ? now : at])
    .filter(([name, at]) => NAME.test(name) && !(name in files) && typeof at === 'number' && now - at < keepMs);

  const kept = [];
  await mkdir(assets, { recursive: true });
  await Promise.all(
    old.map(async ([name, at]) => {
      const res = await fetch(new URL(`/assets/${name}`, site));
      // Listed but gone: nothing can bring it back. Anything else is a deploy that would lose files, so it stops here.
      if (res.status === 404) return;
      if (!res.ok) throw new Error(`${name}: ${site} answered ${res.status}`);
      await writeFile(join(assets, name), Buffer.from(await res.arrayBuffer()));
      files[name] = at;
      kept.push(name);
    }),
  );
  await writeFile(join(dir, MANIFEST), JSON.stringify({ built, files, updates: true }));
  return kept.sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const site = process.argv[2] ?? 'https://tapup.tv';
  const dir = fileURLToPath(new URL('../dist/client', import.meta.url));
  const kept = await keepOldAssets({ dir, site });
  const { files } = JSON.parse(await readFile(join(dir, MANIFEST), 'utf8'));
  console.log(`Kept ${kept.length} files of earlier builds from ${site}; the deploy has ${Object.keys(files).length} under assets/.`);
}
