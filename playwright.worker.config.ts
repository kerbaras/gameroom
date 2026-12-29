import { defineConfig } from '@playwright/test';
import base from './playwright.config';

const PORT = 3180;
// Tests that start a server of their own (e2e/away.spec.ts) start the Worker too.
process.env.E2E_SERVER = 'worker';

/**
 * The same suite against the Cloudflare Worker, run locally by `wrangler dev`. The Worker has no
 * SSE fallback, so tests that force it are left out, with the two that start or address the Node server themselves.
 */
export default defineConfig({
  ...base,
  grepInvert: /sse|server loss|long join address/,
  use: { baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `wrangler dev -c apps/api/wrangler.jsonc --port ${PORT} --persist-to .wrangler/e2e`,
    port: PORT,
    reuseExistingServer: false,
  },
});
