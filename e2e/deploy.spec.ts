import { spawn, type ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';
import { expect } from '@playwright/test';
import { chooseGame, expectSeats, gesture, openPhone, test } from './harness';

/**
 * A deploy restarts every room on Cloudflare. This restarts the Worker under an open room, keeping its storage, which
 * is what the room is left with. Only the Worker stores its rooms, so the test runs with playwright.worker.config.ts.
 */
const PORT = 3187;
const base = `http://localhost:${PORT}`;
const STATE = `.wrangler/e2e-${PORT}`;
let server: ChildProcess | undefined;

async function serve() {
  server = spawn(
    'node_modules/.bin/wrangler',
    ['dev', '-c', 'apps/api/wrangler.jsonc', '--port', String(PORT), '--inspector-port', String(PORT + 6000), '--persist-to', STATE],
    // wrangler runs the server in a child of its own: a group of its own lets both be stopped.
    { stdio: 'ignore', detached: true },
  );
  await expect.poll(() => fetch(`${base}/healthz`).then((r) => r.ok, () => false), { timeout: 30_000 }).toBe(true);
}
async function stop() {
  if (!server?.pid) return;
  const gone = new Promise((resolve) => server!.once('exit', resolve));
  process.kill(-server.pid);
  await gone;
  server = undefined;
}
test.afterAll(stop);

test('deploy: a game in play goes on after the server restarts, with its score and its clock', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  rmSync(STATE, { recursive: true, force: true });
  await serve();

  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const reloads: string[] = [];
  await tv.goto(base);
  tv.on('load', () => reloads.push('tv'));
  await expect(tv.getByTestId('code')).toHaveText(/^\s*([A-Z]\s*){4}$/);
  const code = (await tv.getByTestId('code').innerText()).replace(/\s/g, '');
  const ann = await openPhone(browser, `${base}/j/${code}`, 'Ann');
  const bob = await openPhone(browser, `${base}/j/${code}`, 'Bob');
  for (const phone of [ann, bob]) phone.on('load', () => reloads.push('phone'));
  await expectSeats(tv, ['Ann', 'Bob']);

  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 10_000 });
  const count = tv.getByTestId('cu-racer').nth(1).locator('.cu__count');
  for (let i = 0; i < 3; i++) await gesture(bob.getByTestId('gesture'));
  await expect(count).toHaveText('3');
  // The room saves a game that changed within a second.
  await tv.waitForTimeout(1_500);

  await stop();
  await serve();

  // The same game with the taps made before the restart, and it counts the ones made after it.
  await expect(async () => {
    await gesture(bob.getByTestId('gesture'));
    expect(Number(await count.innerText())).toBeGreaterThan(3);
  }).toPass({ timeout: 20_000 });
  await expect(ann.getByRole('heading', { name: /You're in/ })).toHaveCount(0);

  // It ends on its own clock, and the results hold both halves.
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 30_000 });
  await expect(tv.locator('.results__name')).toHaveText(['Bob', 'Ann']);
  expect(Number(await tv.locator('.results__score').first().innerText())).toBeGreaterThan(3);
  expect(reloads).toEqual([]);
});
