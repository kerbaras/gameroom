#!/usr/bin/env node
// Run after the build and `keep-old-assets.mjs`: `node scripts/deploy-worker.mjs [site]`.
//
// Cloudflare takes some seconds to move to a new version, and until then answers each request from the old one or the
// new one. A page from the new version that asks the old one for its script and its styles gets a 404 and stays blank.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Deploys the build in `dir` over `site`; `deploy` puts what `dir` holds live. */
export async function deployInSteps({ deploy }) {
  await deploy();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = fileURLToPath(new URL('../apps/api/wrangler.jsonc', import.meta.url));
  const deploy = () => {
    const { status } = spawnSync('npx', ['wrangler', 'deploy', '-c', config], { stdio: 'inherit' });
    if (status !== 0) throw new Error(`wrangler deploy exited with ${status}`);
  };
  await deployInSteps({ deploy });
}
