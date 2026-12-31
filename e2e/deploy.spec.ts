import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { chooseGame, expectSeats, gesture, openPhone, test } from './harness';

/**
 * A deploy restarts every room on Cloudflare. This restarts the Worker under an open room, keeping its storage, which
 * is what the room is left with. Only the Worker stores its rooms, so the test runs with playwright.worker.config.ts.
 */
const PORT = 3187;
const base = `http://localhost:${PORT}`;
const STATE = `.wrangler/e2e-${PORT}`;
const BUILT = 'dist/client';
const NEXT_BUILD = `${STATE}-next-build`;
let server: ChildProcess | undefined;

// Each test runs the one server on the one port.
test.describe.configure({ mode: 'serial' });

async function serve(assets = BUILT) {
  server = spawn(
    'node_modules/.bin/wrangler',
    ['dev', '-c', 'apps/api/wrangler.jsonc', '--assets', assets, '--port', String(PORT), '--inspector-port', String(PORT + 6000), '--persist-to', STATE],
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
test.afterEach(stop);

const ENTRY = /assets\/(index-[\w-]+)\.js/;
const entryOf = (html: string) => ENTRY.exec(html)![1]!;
/** The build a page is running: the script its HTML started. */
const buildOf = (page: Page) => page.evaluate(() => document.querySelector('script[type="module"]')!.getAttribute('src')!);

/**
 * The next deploy's files: a build names its scripts by their content, so the same code with its first script under a
 * new name is one. The script before stays beside it, as `scripts/keep-old-assets.mjs` leaves it. The game scripts
 * import the first one by name, so they follow it: a page still on the build before must not fetch one after this.
 * Returns the new script's name.
 */
function nextBuild(): string {
  rmSync(NEXT_BUILD, { recursive: true, force: true });
  cpSync(BUILT, NEXT_BUILD, { recursive: true });
  const html = readFileSync(`${NEXT_BUILD}/index.html`, 'utf8');
  const entry = entryOf(html);
  const next = `${entry}-next`;
  const renamed = (text: string) => text.replaceAll(`${entry}.js`, `${next}.js`);
  for (const name of readdirSync(`${NEXT_BUILD}/assets`).filter((file) => file.endsWith('.js'))) {
    const file = `${NEXT_BUILD}/assets/${name}`;
    if (name !== `${entry}.js`) writeFileSync(file, renamed(readFileSync(file, 'utf8')));
  }
  cpSync(`${NEXT_BUILD}/assets/${entry}.js`, `${NEXT_BUILD}/assets/${next}.js`);
  writeFileSync(`${NEXT_BUILD}/index.html`, renamed(html));
  return next;
}

async function openRoom(browser: Browser) {
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto(base);
  await expect(tv.getByTestId('code')).toHaveText(/^\s*([A-Z]\s*){4}$/);
  const code = (await tv.getByTestId('code').innerText()).replace(/\s/g, '');
  const ann = await openPhone(browser, `${base}/j/${code}`, 'Ann');
  const bob = await openPhone(browser, `${base}/j/${code}`, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  return { tv, ann, bob, code };
}

test('deploy: a TV and phones in the lobby move to the new build by themselves, and keep their room and seats', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  rmSync(STATE, { recursive: true, force: true });
  await serve();
  const { tv, ann, bob, code } = await openRoom(browser);
  const screens = [tv, ann, bob];
  const before = await buildOf(tv);

  const next = nextBuild();
  await stop();
  await serve(NEXT_BUILD);

  for (const screen of screens) await expect.poll(() => buildOf(screen), { timeout: 20_000 }).toContain(next);
  expect(before).not.toContain(next);
  // The same room, the same seats, the same host: nobody typed a name or a code again.
  await expect(tv.getByTestId('code')).toHaveText(new RegExp(`^\\s*${[...code].join('\\s*')}\\s*$`));
  await expectSeats(tv, ['Ann', 'Bob']);
  await expect(bob.getByRole('heading', { name: "You're in, Bob!" })).toBeVisible();

  // And the room plays on the new build, without loading the page again.
  const reloads: string[] = [];
  for (const screen of screens) screen.on('load', () => reloads.push(screen.url()));
  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 10_000 });
  await gesture(bob.getByTestId('gesture'));
  await expect(tv.getByTestId('cu-racer').nth(1).locator('.cu__count')).toHaveText('1');
  expect(reloads).toEqual([]);
});

test('deploy: a game in play is left alone, and its screens move to the new build once it is over', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(120_000);
  rmSync(STATE, { recursive: true, force: true });
  await serve();
  const { tv, ann, bob } = await openRoom(browser);
  const screens = [tv, ann, bob];

  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 10_000 });
  const count = tv.getByTestId('cu-racer').nth(1).locator('.cu__count');
  for (let i = 0; i < 3; i++) await gesture(bob.getByTestId('gesture'));
  await expect(count).toHaveText('3');
  await tv.waitForTimeout(1_500);

  const next = nextBuild();
  let playing = true;
  const reloadsInPlay: string[] = [];
  for (const screen of screens) screen.on('load', () => playing && reloadsInPlay.push(screen.url()));
  await stop();
  await serve(NEXT_BUILD);

  await expect(async () => {
    await gesture(bob.getByTestId('gesture'));
    expect(Number(await count.innerText())).toBeGreaterThan(3);
  }).toPass({ timeout: 20_000 });
  // Long enough for a screen that was going to reload in the game to have done it.
  await tv.waitForTimeout(3_000);
  await expect(tv.getByText(/^Tap!/)).toBeVisible();
  expect(reloadsInPlay).toEqual([]);
  playing = false;

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 30_000 });
  for (const screen of screens) await expect.poll(() => buildOf(screen), { timeout: 20_000 }).toContain(next);
  // The results are still up after the reload, with the taps from both sides of the deploy.
  await expect(tv.getByTestId('results')).toBeVisible();
  await expect(tv.locator('.results__name')).toHaveText(['Bob', 'Ann']);
  expect(Number(await tv.locator('.results__score').first().innerText())).toBeGreaterThan(3);
  await expect(bob.getByText('You won!')).toBeVisible();
});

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
