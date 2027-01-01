#!/usr/bin/env node
// Run after the build and `keep-old-assets.mjs`: `node scripts/deploy-worker.mjs [site]`.
//
// Cloudflare takes some seconds to move to a new version, and until then answers each request from the old one or the
// new one. A page from the new version that asks the old one for its script and its styles gets a 404 and stays blank.
// So the new build goes out twice. First with the page the site hands out now, whose files `keep-old-assets.mjs` left
// in the build: both versions hand out the same page, and both have its files. Then, once the site has the new files
// wherever it is asked, with its own page: both versions have the files of either page.
import { spawnSync } from 'node:child_process';
import { access, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

/** Longer than the site was seen to answer from two versions (20 s), and how long it may take to get there. */
const SETTLED_MS = 30_000;
const GIVE_UP_MS = 5 * 60_000;

/** The files under `assets/` a page asks for by name. */
const filesOf = (page) => [...new Set([...page.matchAll(/\/assets\/([\w.-]+)/g)].map(([, name]) => name))];
const has = (dir, name) => access(join(dir, 'assets', name)).then(() => true, () => false);

/**
 * Deploys the build in `dir` over `site`; `deploy` puts what `dir` holds live, and `settled` resolves once the site
 * has the files it is given on every version that still answers. Returns how many deploys it took: one when the page
 * is the one the site has, or when the site's page cannot be handed out from this build (there is none yet, or its
 * files were not kept).
 */
export async function deployInSteps({ dir, site, deploy, settled = (files) => untilSettled(site, files), fetch = globalThis.fetch }) {
  const index = join(dir, 'index.html');
  const page = await readFile(index, 'utf8');
  const live = await fetch(new URL('/', site));
  const before = live.ok ? await live.text() : null;
  const asked = filesOf(before ?? '');
  const kept = asked.length > 0 && (await Promise.all(asked.map((name) => has(dir, name)))).every(Boolean);
  if (before === page || !kept) {
    await deploy();
    return 1;
  }
  try {
    await writeFile(index, before);
    await deploy();
    await settled(filesOf(page));
  } finally {
    await writeFile(index, page);
  }
  await deploy();
  return 2;
}

/** Resolves once `site` has answered for each of `files` every second for `SETTLED_MS` on end. */
async function untilSettled(site, files) {
  const start = Date.now();
  let since = start;
  while (Date.now() - since < SETTLED_MS) {
    if (Date.now() - start > GIVE_UP_MS) throw new Error(`${site} still answers without ${files.join(', ')}: the new page was not deployed`);
    const found = await Promise.all(
      files.map((name) => fetch(new URL(`/assets/${name}`, site), { method: 'HEAD', cache: 'no-store' }).then((res) => res.ok, () => false)),
    );
    if (!found.every(Boolean)) since = Date.now();
    await sleep(1000);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const site = process.argv[2] ?? 'https://tapup.tv';
  const dir = fileURLToPath(new URL('../dist/client', import.meta.url));
  const config = fileURLToPath(new URL('../apps/api/wrangler.jsonc', import.meta.url));
  const deploy = () => {
    const { status } = spawnSync('npx', ['wrangler', 'deploy', '-c', config], { stdio: 'inherit' });
    if (status !== 0) throw new Error(`wrangler deploy exited with ${status}`);
  };
  const steps = await deployInSteps({ dir, site, deploy });
  console.log(steps === 2 ? `Deployed in two steps: the page ${site} had, then the new one.` : 'Deployed in one step: no page to hand out in between.');
}
