import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { deployInSteps } from '../../scripts/deploy-worker.mjs';

const site = 'https://tapup.example';
const temp = () => mkdtemp(join(tmpdir(), 'version-'));
const pageOf = (...files: string[]) =>
  `<!doctype html><link rel="stylesheet" href="/assets/${files[1]}"><script type="module" src="/assets/${files[0]}"></script>`;
const filesOf = (page: string) => [...page.matchAll(/\/assets\/([\w.-]+)/g)].map(([, name]) => name!);

/** A build whose page starts the first two of these files under assets/. */
async function build(...files: string[]) {
  const dir = await temp();
  await mkdir(join(dir, 'assets'));
  for (const name of files) await writeFile(join(dir, 'assets', name), name);
  await writeFile(join(dir, 'index.html'), pageOf(...files));
  return dir;
}

/** The site as deployed from `dir`: its files, and its page for any other path. */
const siteOf = (dir: string) =>
  (async (url: URL) => {
    const file = url.pathname.startsWith('/assets/') ? url.pathname : '/index.html';
    const body = await readFile(join(dir, file)).catch(() => null);
    return body ? new Response(body) : new Response('', { status: 404 });
  }) as typeof fetch;

/** Deploys `dir` over the site serving `live`. Returns every version the site served, the live one first. */
async function rollOut(dir: string, live: string, settled = vi.fn()) {
  const versions = [live];
  const deploy = async () => {
    const version = await temp();
    await cp(dir, version, { recursive: true });
    versions.push(version);
  };
  await deployInSteps({ dir, site, deploy, settled, fetch: siteOf(live) });
  return versions;
}

/** The files a page asks for that the site lacks while it moves from one version to the next and answers from both. */
async function missing(versions: string[]) {
  const lost: string[] = [];
  for (const [i, next] of versions.slice(1).entries()) {
    const pair = [versions[i]!, next];
    for (const from of pair) {
      for (const name of filesOf(await readFile(join(from, 'index.html'), 'utf8'))) {
        for (const asked of pair) if (!existsSync(join(asked, 'assets', name))) lost.push(name);
      }
    }
  }
  return lost;
}

test('whichever version answers during a deploy, a page finds its script and its styles', async () => {
  const live = await build('index-A.js', 'index-A.css');
  // What `keep-old-assets.mjs` leaves: the new build with the files of the one before beside its own.
  const next = await build('index-B.js', 'index-B.css', 'index-A.js', 'index-A.css');
  // The site is asked for the new files while it still hands out the page before.
  const settled = vi.fn(async () => expect(await readFile(join(next, 'index.html'), 'utf8')).toBe(pageOf('index-A.js', 'index-A.css')));

  const versions = await rollOut(next, live, settled);

  expect(versions).toHaveLength(3);

  expect(await missing(versions)).toEqual([]);
  expect(await readFile(join(versions.at(-1)!, 'index.html'), 'utf8')).toBe(pageOf('index-B.js', 'index-B.css'));
  expect(await readFile(join(next, 'index.html'), 'utf8')).toBe(pageOf('index-B.js', 'index-B.css'));
  // The new page goes out once the site has its files everywhere, and not before.
  expect(settled).toHaveBeenCalledExactlyOnceWith(['index-B.css', 'index-B.js']);
});

test('a deploy that changes no page, or has no page before to hand out, goes out at once', async () => {
  const live = await build('index-A.js', 'index-A.css');
  expect(await rollOut(await build('index-A.js', 'index-A.css'), live)).toHaveLength(2);
  // The first deploy of all.
  expect(await rollOut(await build('index-B.js', 'index-B.css'), await temp())).toHaveLength(2);
  // The files of the page before were not kept: handing it out again would be a blank page of its own.
  expect(await rollOut(await build('index-B.js', 'index-B.css', 'index-A.js'), live)).toHaveLength(2);
});

test('a deploy that fails leaves the build with its own page', async () => {
  const live = await build('index-A.js', 'index-A.css');
  const next = await build('index-B.js', 'index-B.css', 'index-A.js', 'index-A.css');
  const deploy = () => Promise.reject(new Error('no network'));
  await expect(deployInSteps({ dir: next, site, deploy, settled: vi.fn(), fetch: siteOf(live) })).rejects.toThrow('no network');
  expect(await readFile(join(next, 'index.html'), 'utf8')).toBe(pageOf('index-B.js', 'index-B.css'));
});
