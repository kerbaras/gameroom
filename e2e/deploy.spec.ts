import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { connect } from 'node:net';
import { extname } from 'node:path';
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

async function serve(assets = BUILT, script = 'apps/api/worker/index.ts') {
  server = spawn(
    'node_modules/.bin/wrangler',
    ['dev', script, '-c', 'apps/api/wrangler.jsonc', '--assets', assets, '--port', String(PORT), '--inspector-port', String(PORT + 6000), '--persist-to', STATE],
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
/** The build a page is running: the script its HTML started. A page that is loading itself again is waited for. */
const buildOf = async (page: Page) => (await page.locator('script[type="module"][src]').first().getAttribute('src')) ?? '';

/**
 * The next deploy's files: a build names its scripts by their content, so the same code with its first script under a
 * new name is one. The game scripts import it by name, so each has a new name too, as in a real build: the browser keeps
 * the ones it has fetched, and one of the build before would start that build's page inside this one. The scripts before
 * stay beside them, as `scripts/keep-old-assets.mjs` leaves them. Returns the new page script's name.
 */
function nextBuild(): string {
  rmSync(NEXT_BUILD, { recursive: true, force: true });
  cpSync(BUILT, NEXT_BUILD, { recursive: true });
  const assets = `${NEXT_BUILD}/assets`;
  const scripts = readdirSync(assets).filter((file) => file.endsWith('.js'));
  const nextOf = (script: string) => script.replace(/\.js$/, '-next.js');
  const renamed = (text: string) => scripts.reduce((all, script) => all.replaceAll(script, nextOf(script)), text);
  for (const script of scripts) writeFileSync(`${assets}/${nextOf(script)}`, renamed(readFileSync(`${assets}/${script}`, 'utf8')));
  const html = readFileSync(`${NEXT_BUILD}/index.html`, 'utf8');
  const next = `${entryOf(html)}-next`;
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

/**
 * A deploy as Cloudflare does it leaves the open connections as they are, which a restart cannot show. So here the
 * server is on the next build from the start, and the pages are kept on the one before: they reach the server through
 * `front`, which hands a `pinned` page the old files, until `deployed` lets it have what the server serves. Everything
 * else, the sockets too, goes through untouched, so nothing reaches a page but what it asks for.
 */
const FRONT_PORT = 3186;
const front = `http://localhost:${FRONT_PORT}`;
const OLD = 'x-build-before';
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
let proxy: Server | undefined;
/** Where the files of the build before are. */
let before = BUILT;
/** The files the site answers 404 for: a deploy that is still rolling out asks some of a version that lacks them. */
let lost: RegExp | undefined;

async function serveFront() {
  proxy = createServer((req, res) => {
    const { pathname } = new URL(req.url!, front);
    if (lost?.test(pathname)) {
      res.writeHead(404, { 'cache-control': 'no-store' }).end();
      return;
    }
    const file = pathname.startsWith('/assets/') ? pathname : pathname === '/' || pathname.startsWith('/j/') ? '/index.html' : undefined;
    if (req.headers[OLD] && file && existsSync(`${before}${file}`)) {
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(readFileSync(`${before}${file}`));
      return;
    }
    const to = request({ port: PORT, path: req.url, method: req.method, headers: req.headers }, (from) => {
      res.writeHead(from.statusCode!, from.headers);
      from.pipe(res);
    });
    to.on('error', () => res.destroy());
    req.pipe(to);
  });
  proxy.on('upgrade', (req, socket, head) => {
    const to = connect(PORT, 'localhost', () => {
      const headers = req.rawHeaders.reduce((all, part, i) => all + part + (i % 2 ? '\r\n' : ': '), '');
      to.write(`GET ${req.url} HTTP/1.1\r\n${headers}\r\n`);
      to.write(head);
      socket.pipe(to).pipe(socket);
    });
    to.on('error', () => socket.destroy());
    socket.on('error', () => to.destroy());
  });
  await new Promise<void>((resolve) => proxy!.listen(FRONT_PORT, resolve));
}
test.afterEach(async () => {
  proxy?.closeAllConnections();
  await new Promise((resolve) => (proxy ? proxy.close(resolve) : resolve(undefined)));
  proxy = undefined;
  before = BUILT;
  lost = undefined;
});

/** The build before as it was when Updraft had no Quake, so that Quake is a level the deploy adds. Returns where its files are. */
function buildWithoutQuake(): string {
  const dir = `${STATE}-build-before`;
  rmSync(dir, { recursive: true, force: true });
  cpSync(BUILT, dir, { recursive: true });
  let cut = 0;
  for (const name of readdirSync(`${dir}/assets`).filter((file) => file.endsWith('.js'))) {
    const text = readFileSync(`${dir}/assets/${name}`, 'utf8');
    const without = text.replace(/,\{id:[`"]quake[`"],name:[`"]Quake[`"](,is:\{[^}]*\})?\}/g, () => (cut++, ''));
    if (without !== text) writeFileSync(`${dir}/assets/${name}`, without);
  }
  // The list the home screen shows, and the one the game is flown by.
  expect(cut).toBe(2);
  return dir;
}
const pinned = (page: Page) => page.setExtraHTTPHeaders({ [OLD]: '1' });
const deployed = (...pages: Page[]) => Promise.all(pages.map((page) => page.setExtraHTTPHeaders({})));

/** A room whose server is already on the next build, named `next`, with its screens still on the one before. */
async function openOldRoom(browser: Browser, script?: string) {
  rmSync(STATE, { recursive: true, force: true });
  const next = nextBuild();
  await serve(NEXT_BUILD, script);
  await serveFront();
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await pinned(tv);
  await tv.goto(front);
  await expect(tv.getByTestId('code')).toHaveText(/^\s*([A-Z]\s*){4}$/);
  const code = (await tv.getByTestId('code').innerText()).replace(/\s/g, '');
  const ann = await openPhone(browser, `${front}/j/${code}`, 'Ann', undefined, false, pinned);
  const bob = await openPhone(browser, `${front}/j/${code}`, 'Bob', undefined, false, pinned);
  await expectSeats(tv, ['Ann', 'Bob']);
  const screens = [tv, ann, bob];
  for (const screen of screens) expect(await buildOf(screen)).not.toContain(next);
  return { tv, ann, bob, code, screens, next };
}

/** The page of the new build takes `ms` to get its script; what a page asks the site about that script is answered at once. */
const slowScript = (page: Page, next: string, ms: number) =>
  page.route(`${front}/assets/${next}.js`, async (route) => {
    if (route.request().resourceType() !== 'script') return route.fallback();
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.continue();
  });

/** The connections each screen opens on the page it has now: none, when nothing closed the ones it had. */
function reconnectsOf(screens: Page[]): string[] {
  const reconnects: string[] = [];
  for (const screen of screens) {
    let reloaded = false;
    screen.on('framenavigated', () => (reloaded = true));
    screen.on('websocket', (socket) => reloaded || reconnects.push(socket.url()));
  }
  return reconnects;
}

/** A phone still on the join screen: it has no seat to keep, and is not to be loaded again under the player's thumbs. */
async function openJoinScreen(browser: Browser, code: string) {
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })).newPage();
  await pinned(phone);
  await phone.goto(`${front}/j/${code}`);
  await expect(phone.getByLabel('Your name')).toBeVisible();
  const loads: string[] = [];
  phone.on('load', () => loads.push(phone.url()));
  return { phone, loads };
}

async function startCountUp(tv: Page, ann: Page, bob: Page) {
  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  // Screens that stay on the page before hold the start for as long as the room waits at most.
  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 25_000 });
  for (let i = 0; i < 3; i++) await gesture(bob.getByTestId('gesture'));
  await expect(tv.getByTestId('cu-racer').nth(1).locator('.cu__count')).toHaveText('3');
}

test('deploy: a room resting in the lobby moves to the new build though its connections stay open', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, bob, code, screens, next } = await openOldRoom(browser);
  const joining = await openJoinScreen(browser, code);
  const reconnects = reconnectsOf(screens);

  await deployed(...screens, joining.phone);

  // Nobody touches anything: the screens ask again while the room rests.
  for (const screen of screens) await expect.poll(() => buildOf(screen), { timeout: 20_000 }).toContain(next);
  expect(reconnects).toEqual([]);
  await expect(tv.getByTestId('code')).toHaveText(new RegExp(`^\\s*${[...code].join('\\s*')}\\s*$`));
  await expectSeats(tv, ['Ann', 'Bob']);
  await expect(bob.getByRole('heading', { name: "You're in, Bob!" })).toBeVisible();
  expect(joining.loads).toEqual([]);
  expect(await buildOf(joining.phone)).not.toContain(next);
});

// For the first seconds after a deploy the site answers some requests from the new files and some from the old ones.
test('deploy: a resting screen waits for the new script itself to be there before it moves', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, code, next } = await openOldRoom(browser);
  // The site hands out the new page, and still has no script for it.
  let missing = true;
  await tv.route(`${front}/assets/${next}.js`, (route) => (missing ? route.fulfill({ status: 404, body: 'Not found' }) : route.fallback()));
  const loads: string[] = [];
  tv.on('load', () => loads.push(tv.url()));

  await deployed(tv);
  // Longer than a resting screen waits before it asks again: it has asked, and stayed.
  await tv.waitForTimeout(12_000);
  expect(loads).toEqual([]);
  await expect(tv.getByTestId('code')).toBeVisible();
  await expectSeats(tv, ['Ann', 'Bob']);

  missing = false;
  await expect.poll(() => buildOf(tv), { timeout: 20_000 }).toContain(next);
  await expect(tv.getByTestId('code')).toHaveText(new RegExp(`^\\s*${[...code].join('\\s*')}\\s*$`));
  await expectSeats(tv, ['Ann', 'Bob']);
});

test('deploy: a screen that loads the new page while its script is missing comes back by itself', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, bob, code, next } = await openOldRoom(browser);
  // The script is there when a screen asks for it, and missing for the first two pages that load it.
  for (const screen of [tv, bob]) {
    let missing = 2;
    await screen.route(`${front}/assets/${next}.js`, (route) =>
      route.request().resourceType() === 'script' && missing-- > 0 ? route.fulfill({ status: 404, body: 'Not found' }) : route.fallback(),
    );
  }

  await deployed(tv, bob);

  for (const screen of [tv, bob]) await expect.poll(() => buildOf(screen), { timeout: 20_000 }).toContain(next);
  await expect(tv.getByTestId('code')).toHaveText(new RegExp(`^\\s*${[...code].join('\\s*')}\\s*$`), { timeout: 20_000 });
  await expectSeats(tv, ['Ann', 'Bob']);
  await expect(bob.getByRole('heading', { name: "You're in, Bob!" })).toBeVisible();
});

test('deploy: a screen that is handed the page before again when it loads tries again later', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, bob, code, next } = await openOldRoom(browser);
  // The site names the new build when a screen asks, and hands the first page each screen loads from the old files.
  const loads = new Map<Page, number>();
  for (const screen of [tv, bob]) {
    let stale = 1;
    await screen.route(/^[^?]*\/(j\/[A-Z]+)?$/, (route) =>
      route.request().isNavigationRequest() && stale-- > 0
        ? route.continue({ headers: { ...route.request().headers(), [OLD]: '1' } })
        : route.fallback(),
    );
    loads.set(screen, 0);
    screen.on('load', () => loads.set(screen, loads.get(screen)! + 1));
  }
  const stale = Promise.all([tv, bob].map((screen) => screen.waitForEvent('load')));

  await deployed(tv, bob);

  // A couple of seconds after the old page came back, not a whole round of asking the site: a start is held meanwhile.
  await stale;
  for (const screen of [tv, bob]) await expect.poll(() => buildOf(screen), { timeout: 4_000 }).toContain(next);
  // Once on the old page, once on the new one, and no more.
  await tv.waitForTimeout(12_000);
  expect([...loads.values()]).toEqual([2, 2]);
  await expect(tv.getByTestId('code')).toHaveText(new RegExp(`^\\s*${[...code].join('\\s*')}\\s*$`));
  await expectSeats(tv, ['Ann', 'Bob']);
  await expect(bob.getByRole('heading', { name: "You're in, Bob!" })).toBeVisible();
});

test('deploy: a screen back on the page before keeps asking while the site answers from the old files and the new by turns', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, bob, next } = await openOldRoom(browser);
  // The first page the phone loads is from the old files, and so is the answer to the second time that page asks.
  let pages = 1;
  let asks = -1;
  await bob.route(/^[^?]*\/(j\/[A-Z]+)?$/, (route) => {
    const old = route.request().isNavigationRequest() ? pages-- > 0 : asks >= 0 && asks++ === 1;
    return old ? route.continue({ headers: { ...route.request().headers(), [OLD]: '1' } }) : route.fallback();
  });
  const stale = bob.waitForEvent('load').then(() => (asks = 0));

  await deployed(tv, bob);

  await stale;
  await expect.poll(() => buildOf(bob), { timeout: 5_000 }).toContain(next);
  await expectSeats(tv, ['Ann', 'Bob']);
});

test('deploy: a screen back on the page before asks again soon though the first answer is from the old files too', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, bob, next } = await openOldRoom(browser);
  // The first page the phone loads is from the old files, and so are the answers to the first two times that page asks.
  let pages = 1;
  let asks = -1;
  await bob.route(/^[^?]*\/(j\/[A-Z]+)?$/, (route) => {
    const old = route.request().isNavigationRequest() ? pages-- > 0 : asks >= 0 && asks++ < 2;
    return old ? route.continue({ headers: { ...route.request().headers(), [OLD]: '1' } }) : route.fallback();
  });
  const stale = bob.waitForEvent('load').then(() => (asks = 0));

  await deployed(tv, bob);

  await stale;
  // A few asks a second apart, not the ten seconds a page on the site's own build waits.
  await expect.poll(() => buildOf(bob), { timeout: 6_000 }).toContain(next);
  await expectSeats(tv, ['Ann', 'Bob']);
});

test('deploy: a start is not held ten seconds for a screen back on the page before whose socket the room closed', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, ann, bob, screens, next } = await openOldRoom(browser);
  await chooseGame(ann, 'Count Up');
  // The site is not settled: the page Bob's phone loads is the old one, and the site names the old build to it, until
  // the room has closed its socket for the start and it has asked once more.
  let pages = 1;
  let old = false;
  let pressed = false;
  let reconnected = false;
  await bob.route(/^[^?]*\/(j\/[A-Z]+)?$/, (route) => {
    const stale = route.request().isNavigationRequest() ? pages-- > 0 : old;
    if (stale && reconnected && !route.request().isNavigationRequest()) old = false;
    return stale ? route.continue({ headers: { ...route.request().headers(), [OLD]: '1' } }) : route.fallback();
  });
  bob.on('websocket', () => (reconnected = pressed));
  const stale = bob.waitForEvent('load').then(() => (old = true));

  await deployed(...screens);
  await stale;
  await expect(bob.getByRole('heading', { name: "You're in, Bob!" })).toBeVisible();
  expect(await buildOf(bob)).not.toContain(next);
  for (const screen of [tv, ann]) await expect.poll(() => buildOf(screen), { timeout: 20_000 }).toContain(next);
  await expect(ann.getByTestId('gesture')).toBeVisible();

  pressed = true;
  const at = Date.now();
  await gesture(ann.getByTestId('gesture'));

  // Two asks a second apart after the socket came back, not the ten seconds a page on the site's own build waits.
  await expect.poll(() => buildOf(bob), { timeout: 5_000 }).toContain(next);
  console.log(`Bob's phone on the new build ${Date.now() - at} ms after the press`);
  expect(reconnected).toBe(true);
  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 10_000 });
  console.log(`Tap! on the TV ${Date.now() - at} ms after the press`);
  for (const screen of screens) expect(await buildOf(screen)).toContain(next);
});

test('deploy: a room resting on the results moves to the new build though its connections stay open', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(120_000);
  const { tv, ann, bob, screens, next } = await openOldRoom(browser);
  // The server sends each screen for the new build once; these come back on the old one, as before a deploy.
  await startCountUp(tv, ann, bob);
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 40_000 });
  for (const screen of screens) expect(await buildOf(screen)).not.toContain(next);
  const reconnects = reconnectsOf(screens);

  await deployed(...screens);

  for (const screen of screens) await expect.poll(() => buildOf(screen), { timeout: 20_000 }).toContain(next);
  expect(reconnects).toEqual([]);
  await expect(tv.getByTestId('results')).toBeVisible();
  await expect(tv.locator('.results__name')).toHaveText(['Bob', 'Ann']);
  await expect(bob.getByText('You won!')).toBeVisible();
});

test('deploy: a game in play with its connections left open is left alone, and its screens move once it is over', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(120_000);
  const { tv, ann, bob, screens, next } = await openOldRoom(browser);
  await startCountUp(tv, ann, bob);
  let playing = true;
  const reloadsInPlay: string[] = [];
  for (const screen of screens) screen.on('load', () => playing && reloadsInPlay.push(screen.url()));
  const reconnects = reconnectsOf(screens);

  await deployed(...screens);

  // Longer than a resting room waits before it asks again.
  await tv.waitForTimeout(12_000);
  await expect(tv.getByText(/^Tap!/)).toBeVisible();
  await gesture(bob.getByTestId('gesture'));
  await expect(tv.getByTestId('cu-racer').nth(1).locator('.cu__count')).toHaveText('4');
  expect(reloadsInPlay).toEqual([]);
  playing = false;

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 30_000 });
  for (const screen of screens) await expect.poll(() => buildOf(screen), { timeout: 20_000 }).toContain(next);
  expect(reconnects).toEqual([]);
  await expect(tv.locator('.results__name')).toHaveText(['Bob', 'Ann']);
});

test('deploy: a room still on the version before, whose screens moved after its game, starts the next one without sending them away', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(120_000);
  // A deploy does not restart a room with a game in play: the site is on the next build, the room on the one before.
  const { tv, ann, bob, screens, next } = await openOldRoom(browser, 'apps/api/worker/behind.e2e.ts');
  await startCountUp(tv, ann, bob);
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 40_000 });
  await deployed(...screens);
  for (const screen of screens) await expect.poll(() => buildOf(screen), { timeout: 20_000 }).toContain(next);
  const again = ann.getByRole('button', { name: 'Play again' });
  await expect(again).toBeEnabled({ timeout: 20_000 });
  const reconnects = reconnectsOf(screens);

  const pressed = Date.now();
  await again.dispatchEvent('pointerdown', { pointerId: 9, pointerType: 'touch', bubbles: true });

  // Well inside the 15 s a start is held for screens that do not move.
  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 10_000 });
  console.log(`next game in play ${((Date.now() - pressed) / 1000).toFixed(1)} s after Play again, ${reconnects.length} sockets reopened`);
  expect(reconnects).toEqual([]);
  for (const screen of screens) expect(await buildOf(screen)).toContain(next);
});

test('deploy: a game the host starts before the screens have moved waits for them, and starts by itself on the new build', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, ann, bob, code, screens, next } = await openOldRoom(browser);
  const joining = await openJoinScreen(browser, code);
  await chooseGame(ann, 'Count Up');
  // No game ever shows on a page of the build before.
  const behind: string[] = [];
  for (const screen of screens) {
    await screen.exposeFunction('sawGame', () => behind.push(screen.url()));
    await screen.evaluate(() => {
      new MutationObserver(() => {
        if (document.querySelector('.pad__game, [data-testid="stage"]')) void (window as unknown as { sawGame(): void }).sawGame();
      }).observe(document, { childList: true, subtree: true });
    });
  }

  await deployed(...screens, joining.phone);
  // One press, at once: well inside the time a resting screen waits before it asks again.
  await gesture(ann.getByTestId('gesture'));

  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 15_000 });
  for (const screen of screens) expect(await buildOf(screen)).toContain(next);
  await gesture(bob.getByTestId('gesture'));
  await expect(tv.getByTestId('cu-racer').nth(1).locator('.cu__count')).toHaveText('1');
  // Both kept their seats: the game has them both.
  await expect(tv.getByTestId('cu-racer')).toHaveCount(2);
  expect(behind).toEqual([]);
  expect(joining.loads).toEqual([]);
});

test('deploy: a screen that cannot move to the new build does not hold the game for long', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, ann, bob, next } = await openOldRoom(browser);
  await chooseGame(ann, 'Count Up');

  // Bob's phone keeps getting the old page, as behind a cache that will not let go.
  await deployed(tv, ann);
  await gesture(ann.getByTestId('gesture'));

  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 30_000 });
  expect(await buildOf(tv)).toContain(next);
  expect(await buildOf(ann)).toContain(next);
  expect(await buildOf(bob)).not.toContain(next);
  await gesture(bob.getByTestId('gesture'));
  await expect(tv.getByTestId('cu-racer').nth(1).locator('.cu__count')).toHaveText('1');
});

test('deploy: a game started on a TV that could not move to the new build is played on its first level', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, ann, bob, next } = await openOldRoom(browser);
  await chooseGame(ann, 'Updraft');
  await gesture(ann.getByTestId('gesture'), 'up');
  await expect(tv.locator('.home__tile--focus [data-testid="home-level"][aria-current="true"]')).toHaveText('Narrows');

  // The TV keeps getting the old page: a level the new build added is one it has nothing to draw with.
  await deployed(ann, bob);
  await gesture(ann.getByTestId('gesture'));

  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'updraft', { timeout: 30_000 });
  expect(await buildOf(tv)).not.toContain(next);
  await expect(tv.getByTestId('ud-sky')).toHaveAttribute('data-gates', '18', { timeout: 15_000 });
});

test('deploy: a level the new build adds is not played on a TV that could not move to it: the game is on its first level', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(120_000);
  before = buildWithoutQuake();
  const { tv, ann, bob, next } = await openOldRoom(browser);

  // The TV keeps getting the old page, which says it draws levels and has never heard of Quake; the phones move.
  await deployed(ann, bob);
  for (const phone of [ann, bob]) await expect.poll(() => buildOf(phone), { timeout: 20_000 }).toContain(next);
  await chooseGame(ann, 'Updraft');
  await expect(tv.locator('.home__tile--focus [data-testid="home-level"]')).toHaveText(['Breeze', 'Narrows']);
  // The host's page has Quake, two levels up.
  for (let i = 0; i < 2; i++) await gesture(ann.getByTestId('gesture'), 'up');
  await gesture(ann.getByTestId('gesture'));

  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'updraft', { timeout: 30_000 });
  expect(await buildOf(tv)).not.toContain(next);
  await expect(tv.getByTestId('ud-sky')).toHaveAttribute('data-gates', '18', { timeout: 15_000 });
});

test('deploy: a start waits for a screen that came back on the page before, until it has moved', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, ann, bob, screens, next } = await openOldRoom(browser);
  await chooseGame(ann, 'Count Up');
  // The site is not settled: the first page Bob's phone loads is still the old one, so it is back in the room behind.
  let stale = 1;
  await bob.route(/^[^?]*\/(j\/[A-Z]+)?$/, (route) =>
    route.request().isNavigationRequest() && stale-- > 0
      ? route.continue({ headers: { ...route.request().headers(), [OLD]: '1' } })
      : route.fallback(),
  );
  // No game ever shows on Bob's old page.
  const behind: string[] = [];
  await bob.exposeFunction('sawGame', () => behind.push(bob.url()));
  await bob.addInitScript((old) => {
    addEventListener('DOMContentLoaded', () => {
      if (!document.querySelector(`script[src$="${old}"]`)) return;
      new MutationObserver(() => {
        if (document.querySelector('.pad__game')) void (window as unknown as { sawGame(): void }).sawGame();
      }).observe(document, { childList: true, subtree: true });
    });
  }, (await buildOf(bob)).split('/').pop()!);

  await deployed(...screens);
  await gesture(ann.getByTestId('gesture'));

  // Longer than the room waits for a screen that is away, and within the longest it holds a start.
  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 25_000 });
  for (const screen of screens) expect(await buildOf(screen)).toContain(next);
  expect(behind).toEqual([]);
  await gesture(bob.getByTestId('gesture'));
  await expect(tv.getByTestId('cu-racer').nth(1).locator('.cu__count')).toHaveText('1');
});

test('deploy: a start held for a host whose phone is slow to load the new page still goes ahead by itself', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, ann, bob, screens, next } = await openOldRoom(browser);
  await chooseGame(ann, 'Count Up');

  // Ann's phone takes longer over the new page's script than the room waits the first time, and is away meanwhile.
  await slowScript(ann, next, 7_000);
  await deployed(...screens);
  await gesture(ann.getByTestId('gesture'));

  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 25_000 });
  for (const screen of screens) expect(await buildOf(screen)).toContain(next);
  await gesture(bob.getByTestId('gesture'));
  await expect(tv.getByTestId('cu-racer').nth(1).locator('.cu__count')).toHaveText('1');
});

test('deploy: a start whose host is still away when the last wait is over is dropped, and the host starts again once back', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(120_000);
  const { tv, ann, bob, screens, next } = await openOldRoom(browser);
  // A game Bob could play alone, so only Ann being away keeps it from starting.
  await chooseGame(ann, 'Jetski Dash');

  await slowScript(ann, next, 20_000);
  await deployed(...screens);
  await gesture(ann.getByTestId('gesture'));

  // Ann is back after the 15 seconds a start is held at most: no game began under Bob, the host meanwhile.
  await expect(ann.locator(`script[src*="${next}"]`)).toBeAttached({ timeout: 40_000 });
  await expect(ann.getByTestId('remote-game')).toHaveText('Jetski Dash', { timeout: 40_000 });
  await expect(tv.getByTestId('stage')).toHaveCount(0);
  for (const screen of screens) expect(await buildOf(screen)).toContain(next);

  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'jetski-dash');
  await expect(bob.getByTestId('gesture')).toBeVisible();
});

test('deploy: a start held for a TV that is slow to load the new page waits for it', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, ann, screens, next } = await openOldRoom(browser);
  await chooseGame(ann, 'Count Up');

  // The TV takes longer over the new page's script than the room waits the first time, and is away meanwhile.
  await slowScript(tv, next, 8_000);
  // When the game began, and whether the TV was in the room then, as Ann's phone heard it.
  let began: { tvConnected: boolean } | undefined;
  ann.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => {
      const msg = JSON.parse(String(payload)) as { t: string; d: { phase?: string; tvConnected: boolean } };
      if (msg.t === 'room' && msg.d.phase === 'playing') began ??= msg.d;
    }),
  );
  await deployed(...screens);
  await gesture(ann.getByTestId('gesture'));

  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 25_000 });
  expect(began).toEqual(expect.objectContaining({ tvConnected: true }));
  for (const screen of screens) expect(await buildOf(screen)).toContain(next);
});

test('deploy: the TV and the host phone say a held start is on its way, and the phone sends no second one', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, ann, bob, screens, next } = await openOldRoom(browser);
  await chooseGame(ann, 'Count Up');

  // Ann's phone is away over the new page's script for longer than a host is waited for, so Bob becomes the host.
  await slowScript(ann, next, 12_000);
  // The starts Bob's phone sends, on whichever socket.
  const starts: string[] = [];
  bob.on('websocket', (ws) =>
    ws.on('framesent', ({ payload }) => {
      const msg = JSON.parse(String(payload)) as { t: string; d: { action?: string; gameId?: string } };
      if (msg.t === 'menu' && msg.d.action === 'start') starts.push(msg.d.gameId!);
    }),
  );
  await deployed(...screens);
  await gesture(ann.getByTestId('gesture'));

  // Back on the new page, the TV names the game on its way, and so does the remote, now Bob's.
  await expect(tv.getByTestId('starting')).toContainText('Count Up', { timeout: 10_000 });
  await expect(tv.getByTestId('starting')).toContainText('Updating the room');
  await expect(bob.getByTestId('remote-hint')).toHaveText('Starting Count Up…', { timeout: 10_000 });
  await gesture(bob.getByTestId('gesture'));
  await tv.waitForTimeout(500);
  expect(starts).toEqual([]);

  // A swipe to another game calls the start off, and the next tap is a start again.
  await chooseGame(bob, 'Jetski Dash');
  await expect(tv.getByTestId('starting')).toHaveCount(0);
  await expect(bob.getByTestId('remote-hint')).toHaveText('Swipe to choose. Tap to start.');
  await gesture(bob.getByTestId('gesture'));
  await expect(tv.getByTestId('starting')).toContainText('Jetski Dash');
  expect(starts).toEqual(['jetski-dash']);

  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'jetski-dash', { timeout: 25_000 });
  await expect(tv.getByTestId('starting')).toHaveCount(0);
});

test('deploy: the host phone on the results says a held start is on its way, and its Play again sends no second one', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(150_000);
  const { tv, ann, bob, screens, next } = await openOldRoom(browser);
  await startCountUp(tv, ann, bob);
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 40_000 });
  // The server sent each screen for the new build once, before that game. One started again has sent none.
  await stop();
  await serve(NEXT_BUILD);
  const again = ann.getByRole('button', { name: 'Play again' });
  await expect(again).toBeEnabled({ timeout: 20_000 });
  for (const screen of screens) expect(await buildOf(screen)).not.toContain(next);

  // The TV is slow over the new page's script, so the start waits while both phones are back on the results:
  // nothing but the start on its way keeps Ann's button from sending another.
  await slowScript(tv, next, 8_000);
  const starts: string[] = [];
  ann.on('websocket', (ws) =>
    ws.on('framesent', ({ payload }) => {
      const msg = JSON.parse(String(payload)) as { t: string; d: { action?: string; gameId?: string } };
      if (msg.t === 'menu' && msg.d.action === 'start') starts.push(msg.d.gameId!);
    }),
  );
  await deployed(...screens);
  await again.dispatchEvent('pointerdown', { pointerId: 9, pointerType: 'touch', bubbles: true });

  const waiting = ann.getByRole('button', { name: 'Starting Count Up…' });
  await expect(waiting).toBeDisabled({ timeout: 10_000 });
  expect(await buildOf(ann)).toContain(next);
  await expect.poll(() => buildOf(bob)).toContain(next);
  await expect(bob.getByText('You won!')).toBeVisible();
  await expect(ann.getByRole('button', { name: 'Home' })).toBeEnabled();
  // A finger held on it for longer than a hold takes sends nothing.
  await waiting.dispatchEvent('pointerdown', { pointerId: 9, pointerType: 'touch', bubbles: true });
  await ann.waitForTimeout(1_500);
  await expect(waiting).toBeDisabled();
  expect(starts).toEqual([]);

  // The one start she asked for goes ahead by itself once the TV is back.
  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 25_000 });
  await expect(tv.getByTestId('starting')).toHaveCount(0);
  for (const screen of screens) expect(await buildOf(screen)).toContain(next);
  expect(starts).toEqual([]);
});

test('deploy: a start held while the host hands over is the new host\'s to change, and still goes ahead by itself', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, ann, bob, screens, next } = await openOldRoom(browser);
  await chooseGame(ann, 'Count Up');

  // Ann's phone is away over the new page's script for longer than a host is waited for, so Bob becomes the host.
  await slowScript(ann, next, 12_000);
  await deployed(...screens);
  await gesture(ann.getByTestId('gesture'));

  // The remote is Bob's once he is the host.
  await expect(bob.getByTestId('remote-game')).toBeVisible({ timeout: 10_000 });
  await chooseGame(bob, 'Jetski Dash');
  await gesture(bob.getByTestId('gesture'));

  // Bob's start waits for Ann's phone as hers did.
  await tv.waitForTimeout(3_000);
  await expect(tv.getByTestId('stage')).toHaveCount(0);
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'jetski-dash', { timeout: 25_000 });
  for (const screen of [tv, bob]) expect(await buildOf(screen)).toContain(next);
});

test('deploy: a start held while the host hands over is dropped when the new host picks something else', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, ann, bob, screens, next } = await openOldRoom(browser);
  await chooseGame(ann, 'Count Up');

  await slowScript(ann, next, 12_000);
  await deployed(...screens);
  await gesture(ann.getByTestId('gesture'));

  // Bob, the host meanwhile, moves on to another game and does not start it.
  await expect(bob.getByTestId('remote-game')).toBeVisible({ timeout: 10_000 });
  await chooseGame(bob, 'Updraft');

  // Ann is back, on the new build and the host again, and the last wait for her start has run out.
  await expect(ann.getByTestId('remote-game')).toHaveText('Updraft', { timeout: 20_000 });
  expect(await buildOf(ann)).toContain(next);
  await tv.waitForTimeout(5_000);
  await expect(tv.getByTestId('stage')).toHaveCount(0);
});

test('deploy: a phone on the page before that takes a seat while a start is held moves too, before the game starts', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  const { tv, ann, code, screens, next } = await openOldRoom(browser);
  const { phone: cy } = await openJoinScreen(browser, code);
  await chooseGame(ann, 'Count Up');

  // The start stays held while Ann's phone is slow over the new page's script.
  await slowScript(ann, next, 7_000);
  // Cy's page does not hear of the new build by itself in time: what it asks the site comes late, until the room has
  // closed its connection and it is on another.
  let sent = false;
  cy.on('websocket', () => (sent = true));
  await cy.route(`${front}/`, async (route) => {
    if (!sent) await new Promise((resolve) => setTimeout(resolve, 30_000));
    await route.continue().catch(() => undefined);
  });
  const behind: string[] = [];
  await cy.exposeFunction('sawGame', () => behind.push(cy.url()));
  await cy.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector('.pad__game')) void (window as unknown as { sawGame(): void }).sawGame();
    }).observe(document, { childList: true, subtree: true });
  });

  await deployed(...screens, cy);
  await gesture(ann.getByTestId('gesture'));
  await cy.getByLabel('Your name').fill('Cy');
  await cy.getByRole('button', { name: 'Join' }).tap();

  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 25_000 });
  for (const screen of [...screens, cy]) expect(await buildOf(screen)).toContain(next);
  await expect(tv.getByTestId('cu-racer')).toHaveCount(3);
  await gesture(cy.getByTestId('gesture'));
  await expect(tv.getByTestId('cu-racer').nth(2).locator('.cu__count')).toHaveText('1');
  expect(behind).toEqual([]);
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

for (const game of ['Daydream', 'Toybox Tussle', 'Bluff It']) {
  test(`deploy: a match of ${game} the new build cannot go on with ends in the lobby, where every screen moves and the host starts again`, async ({ browser }) => {
    test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
    test.setTimeout(120_000);
    rmSync(STATE, { recursive: true, force: true });
    await serve(BUILT, 'apps/api/worker/before.e2e.ts');
    const { tv, ann, bob, code } = await openRoom(browser);
    const cy = await openPhone(browser, `${base}/j/${code}`, 'Cy');
    await expectSeats(tv, ['Ann', 'Bob', 'Cy']);
    const phones = [ann, bob, cy];
    const start = async () => {
      await chooseGame(ann, game);
      await gesture(ann.getByTestId('gesture'));
      // The match itself, not the screen that names it before it begins: there is nothing to save until then.
      await expect(tv.locator('.launch--out')).toBeAttached({ timeout: 20_000 });
      for (const phone of phones) await expect(phone.locator('.pad__game')).toBeVisible({ timeout: 15_000 });
    };
    await start();
    // The room saves a game that changed within a second.
    await tv.waitForTimeout(1_500);

    const next = nextBuild();
    await stop();
    await serve(NEXT_BUILD);

    for (const screen of [tv, ...phones]) await expect.poll(() => buildOf(screen), { timeout: 30_000 }).toContain(next);
    // The same room, seats and host, and nobody typed anything.
    await expect(tv.getByTestId('code')).toHaveText(new RegExp(`^\\s*${[...code].join('\\s*')}\\s*$`));
    await expectSeats(tv, ['Ann', 'Bob', 'Cy']);
    for (const [i, name] of ['Ann', 'Bob', 'Cy'].entries()) {
      await expect(phones[i]!.getByRole('heading', { name: `You're in, ${name}!` })).toBeVisible();
    }

    await start();
  });
}

test('deploy: a game cut short while the TV was still naming it ends in the lobby, where every screen moves and the host starts again', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  rmSync(STATE, { recursive: true, force: true });
  await serve();
  const { tv, ann, bob, code } = await openRoom(browser);
  // The TV never gets the game's code, so the game is still being named when the server goes.
  await tv.route(/\/assets\/count-up-.*\.js$/, () => {});
  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.locator('.launch')).toBeVisible();

  const next = nextBuild();
  await stop();
  await tv.unrouteAll();
  await serve(NEXT_BUILD);

  for (const screen of [tv, ann, bob]) await expect.poll(() => buildOf(screen), { timeout: 30_000 }).toContain(next);
  await expect(tv.getByTestId('code')).toHaveText(new RegExp(`^\\s*${[...code].join('\\s*')}\\s*$`));
  await expectSeats(tv, ['Ann', 'Bob']);

  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 20_000 });
});

test('deploy: a game that has only just begun goes on after the server restarts', async ({ browser }) => {
  test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
  test.setTimeout(90_000);
  rmSync(STATE, { recursive: true, force: true });
  await serve();
  const { tv, ann } = await openRoom(browser);
  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.locator('.launch--out')).toBeAttached({ timeout: 10_000 });

  await stop();
  await serve();

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 60_000 });
});

for (const [what, files, blocked] of [['script', /-next\.js$/], ['styles', /\.css$/], ['styles, in a browser that blocks storage,', /\.css$/, true]] as const) {
  test(`deploy: a page whose ${what} the site does not have yet shows the loading screen, then the room`, async ({ browser }, testInfo) => {
    test.skip(process.env.E2E_SERVER !== 'worker', 'the Node server keeps its rooms in memory only');
    test.setTimeout(90_000);
    rmSync(STATE, { recursive: true, force: true });
    nextBuild();
    await serve(NEXT_BUILD);
    await serveFront();
    lost = files;

    const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    if (blocked) {
      await tv.addInitScript(() =>
        Object.defineProperty(window, 'sessionStorage', {
          get() {
            throw new DOMException('blocked', 'SecurityError');
          },
        }),
      );
    }
    await tv.goto(front);
    const loading = tv.getByTestId('loading');
    // Held for longer than a second, so a page that loads itself again meanwhile is seen too.
    for (let i = 0; i < 6; i++) {
      await expect(loading).toBeVisible();
      await expect(loading.getByRole('img', { name: 'TapUp' })).toBeVisible();
      await tv.waitForTimeout(400);
    }
    await tv.screenshot({ path: testInfo.outputPath('rollout.png') });

    lost = undefined;
    await expect(tv.getByTestId('code')).toHaveText(/^\s*([A-Z]\s*){4}$/, { timeout: blocked ? 5_000 : 2_000 });
    await expect(loading).toBeHidden();
    await expect(tv.locator('.tv')).toHaveCSS('display', 'grid');
  });
}
