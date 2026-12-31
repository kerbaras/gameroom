import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { KEEP_MS, MANIFEST, keepOldAssets } from '../../scripts/keep-old-assets.mjs';

const DAY = 24 * 60 * 60 * 1000;

/** A build with these files under assets/. */
async function build(files: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), 'build-'));
  await mkdir(join(dir, 'assets'));
  for (const [name, body] of Object.entries(files)) await writeFile(join(dir, 'assets', name), body);
  return dir;
}

/** The site as deployed from `dir`: its files, and the page itself for any other path. */
const siteOf = (dir: string, broken: string[] = []) =>
  (async (url: URL) => {
    if (broken.includes(url.pathname)) return new Response('busy', { status: 503 });
    const body = await readFile(join(dir, url.pathname)).catch(() => null);
    if (body) return new Response(body);
    return url.pathname.startsWith('/assets/') ? new Response('', { status: 404 }) : new Response('<!doctype html>');
  }) as typeof fetch;

const site = 'https://tapup.example';
const assetsOf = async (dir: string) => (await readdir(join(dir, 'assets'))).sort();

test('a deploy keeps the game scripts of the builds before it, so an open page still finds them', async () => {
  const first = await build({ 'index-A.js': 'a', 'count-up-A.js': 'count up, first build', 'pic-1.webp': 'pic' });
  expect(await keepOldAssets({ dir: first, site, now: 0, fetch: siteOf(await build({})) })).toEqual([]);

  const second = await build({ 'index-B.js': 'b', 'count-up-B.js': 'count up, second build', 'pic-1.webp': 'pic' });
  expect(await keepOldAssets({ dir: second, site, now: DAY, fetch: siteOf(first) })).toEqual(['count-up-A.js', 'index-A.js']);
  expect(await readFile(join(second, 'assets', 'count-up-A.js'), 'utf8')).toBe('count up, first build');

  // The third build finds the first one's files in the second: each deploy carries on what the one before kept.
  const third = await build({ 'index-C.js': 'c', 'count-up-B.js': 'count up, second build', 'pic-1.webp': 'pic' });
  await keepOldAssets({ dir: third, site, now: DAY + 1, fetch: siteOf(second) });
  expect(await assetsOf(third)).toEqual(['count-up-A.js', 'count-up-B.js', 'index-A.js', 'index-B.js', 'index-C.js', 'pic-1.webp']);
  expect(JSON.parse(await readFile(join(third, MANIFEST), 'utf8')).files).toEqual({
    'count-up-A.js': DAY,
    'index-A.js': DAY,
    'index-B.js': DAY + 1,
    'count-up-B.js': DAY + 1,
    'index-C.js': DAY + 1,
    'pic-1.webp': DAY + 1,
  });
});

test('a file is left behind two days after the build that replaced it, however long it was live before', async () => {
  const first = await build({ 'count-up-A.js': 'a' });
  await keepOldAssets({ dir: first, site, now: 0, fetch: siteOf(await build({})) });
  // A week without a deploy: pages opened yesterday still run the first build.
  const second = await build({ 'count-up-B.js': 'b' });
  await keepOldAssets({ dir: second, site, now: 7 * DAY, fetch: siteOf(first) });
  expect(await assetsOf(second)).toEqual(['count-up-A.js', 'count-up-B.js']);
  const third = await build({ 'count-up-C.js': 'c' });
  await keepOldAssets({ dir: third, site, now: 7 * DAY + KEEP_MS - 1, fetch: siteOf(second) });
  expect(await assetsOf(third)).toEqual(['count-up-A.js', 'count-up-B.js', 'count-up-C.js']);
  const fourth = await build({ 'count-up-D.js': 'd' });
  await keepOldAssets({ dir: fourth, site, now: 7 * DAY + KEEP_MS, fetch: siteOf(third) });
  expect(await assetsOf(fourth)).toEqual(['count-up-B.js', 'count-up-C.js', 'count-up-D.js']);
});

test('a deploy that cannot fetch an old file stops instead of losing it; a name that is no file name is not fetched', async () => {
  const first = await build({ 'count-up-A.js': 'a' });
  await writeFile(join(first, MANIFEST), JSON.stringify({ files: { 'count-up-A.js': 0, '../index.html': 0 }, updates: true }));
  const second = await build({ 'count-up-B.js': 'b' });
  await expect(keepOldAssets({ dir: second, site, now: 1, fetch: siteOf(first, ['/assets/count-up-A.js']) })).rejects.toThrow('503');
  expect(await keepOldAssets({ dir: second, site, now: 1, fetch: siteOf(first) })).toEqual(['count-up-A.js']);
});

test('the files of a build whose pages cannot update themselves are not kept: the 404 is what reloads them', async () => {
  const first = await build({ 'index-A.js': 'a', 'daydream-A.js': 'daydream, before pages updated themselves' });
  // The list as the deploy step wrote it before pages could move to a new build.
  await writeFile(join(first, MANIFEST), JSON.stringify({ built: ['index-A.js', 'daydream-A.js'], files: { 'index-A.js': 0, 'daydream-A.js': 0 } }));

  const second = await build({ 'index-B.js': 'b', 'daydream-B.js': 'daydream on the engine' });
  expect(await keepOldAssets({ dir: second, site, now: DAY, fetch: siteOf(first) })).toEqual([]);
  expect(await assetsOf(second)).toEqual(['daydream-B.js', 'index-B.js']);

  // The second build's pages do, so the deploy after it keeps their files.
  const third = await build({ 'index-C.js': 'c', 'daydream-C.js': 'daydream, changed again' });
  expect(await keepOldAssets({ dir: third, site, now: DAY + 1, fetch: siteOf(second) })).toEqual(['daydream-B.js', 'index-B.js']);
});
