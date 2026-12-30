import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import net, { type AddressInfo } from 'node:net';
import { expect } from '@playwright/test';
import { PHONE, chooseGame, expectSeats, gesture, openPhone, test } from './harness';

/** A port nothing listens on: a fixed one may still be held by a server an interrupted run left, or by this test running twice at once. */
async function freePort(): Promise<number> {
  const probe = net.createServer();
  await once(probe.listen(0), 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return port;
}

/** These tests need seats and rooms that expire in seconds, so each starts its own server, stopped when the test ends. */
const servers: ChildProcess[] = [];
async function startServer(env: Record<string, string>): Promise<string> {
  const port = await freePort();
  // The suite also runs against the Cloudflare Worker (playwright.worker.config.ts), where the same settings are Worker variables.
  const server =
    process.env.E2E_SERVER === 'worker'
      ? spawn(
          'node_modules/.bin/wrangler',
          ['dev', '-c', 'apps/api/wrangler.jsonc', '--port', String(port), '--inspector-port', String(await freePort()), '--persist-to', `.wrangler/e2e-away-${test.info().parallelIndex}`]
            .concat(Object.entries(env).flatMap(([name, value]) => ['--var', `${name}:${value}`])),
          // wrangler runs the server in a child of its own: a group of its own lets both be stopped.
          { stdio: 'ignore', detached: true },
        )
      : spawn('node', ['dist/server/index.js'], {
          env: { ...process.env, PORT: String(port), LOG_LEVEL: 'warn', ...env },
          stdio: 'ignore',
        });
  servers.push(server);
  const base = `http://localhost:${port}`;
  await expect.poll(() => fetch(`${base}/healthz`).then((r) => r.ok, () => false), { timeout: 30_000 }).toBe(true);
  return base;
}
test.afterEach(async () => {
  // Waits for each to exit, so that none outlives the run.
  await Promise.all(
    servers.splice(0).map(async (server) => {
      const exited = server.exitCode !== null || server.signalCode !== null || once(server, 'exit');
      if (!server.spawnargs.includes('dev') || !server.pid) server.kill();
      else
        try {
          // wrangler runs workerd under it, so the whole group is stopped.
          process.kill(-server.pid);
        } catch (error) {
          // A wrangler that exited by itself took its group with it.
          if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
        }
      await exited;
    }),
  );
});

/** A TCP relay in front of the server whose link can be cut, the way a phone loses its network. */
async function startRelay(server: string) {
  const target = Number(new URL(server).port);
  const sockets = new Set<net.Socket>();
  let up = true;
  const relay = net.createServer((client) => {
    if (!up) return client.destroy();
    const upstream = net.connect(target, 'localhost');
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on('error', () => {});
      socket.on('close', () => sockets.delete(socket));
    }
    client.pipe(upstream).pipe(client);
  });
  await once(relay.listen(0), 'listening');
  return {
    base: `http://localhost:${(relay.address() as AddressInfo).port}`,
    cut: () => {
      up = false;
      sockets.forEach((socket) => socket.destroy());
    },
    restore: () => (up = true),
    close: () => relay.close(),
  };
}

async function tvAndPhone(browser: import('@playwright/test').Browser, base: string, phoneBase = base) {
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto(base);
  await expect(tv.getByTestId('code')).toHaveText(/^\s*([A-Z]\s*){4}$/);
  const code = (await tv.getByTestId('code').innerText()).replace(/\s/g, '');
  const context = await browser.newContext(PHONE);
  const phone = await context.newPage();
  await phone.goto(`${phoneBase}/j/${code}`);
  await phone.getByLabel('Your name').fill('Ana');
  await phone.getByRole('button', { name: 'Join' }).tap();
  await expect(phone.getByRole('heading', { name: "You're in, Ana!" })).toBeVisible();
  return { tv, phone, context, code };
}

test.setTimeout(60_000);

test('a phone that was away past its seat grace is told so and can join again with its name kept', async ({ browser }) => {
  const base = await startServer({ SEAT_GRACE_SEC: '1' });
  const relay = await startRelay(base);
  const { tv, phone } = await tvAndPhone(browser, base, relay.base);

  relay.cut();
  await expect(tv.getByText('Waiting for players')).toBeVisible({ timeout: 20_000 });
  relay.restore();

  await expect(phone.getByRole('alert')).toContainText('Your seat was given up', { timeout: 20_000 });
  await expect(phone.getByRole('heading', { name: "You're in, Ana!" })).toBeHidden();
  await expect(phone.getByLabel('Your name')).toHaveValue('Ana');
  await phone.getByRole('button', { name: 'Join' }).tap();
  await expect(phone.getByRole('heading', { name: "You're in, Ana!" })).toBeVisible();
  await expect(tv.getByText('1 of 8 players in')).toBeVisible();
  relay.close();
});

test('a phone says so while the TV is away', async ({ browser }) => {
  const base = await startServer({});
  const { tv, phone } = await tvAndPhone(browser, base);
  await expect(phone.getByTestId('tv-away')).toBeHidden();
  await tv.close();
  await expect(phone.getByTestId('tv-away')).toContainText('The TV is not connected');
});

test('a phone whose room expired is told the room has closed', async ({ browser }) => {
  const base = await startServer({ ROOM_TTL_MIN: '0.15' });
  const { phone, code } = await tvAndPhone(browser, base);
  await expect(phone.getByText(`Room ${code} has closed.`)).toBeVisible({ timeout: 20_000 });
  await phone.waitForTimeout(3000);
  await expect(phone.getByText(`Room ${code} has closed.`)).toBeVisible();
});

test('a phone with storage blocked keeps its seat through a reconnect', async ({ browser }) => {
  const base = await startServer({});
  const relay = await startRelay(base);
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto(base);
  await expect(tv.getByTestId('code')).toHaveText(/^\s*([A-Z]\s*){4}$/);
  const code = (await tv.getByTestId('code').innerText()).replace(/\s/g, '');
  const context = await browser.newContext(PHONE);
  await context.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('blocked');
      },
    });
  });
  const phone = await context.newPage();
  await phone.goto(`${relay.base}/j/${code}`);
  await phone.getByLabel('Your name').fill('Ana');
  await phone.getByRole('button', { name: 'Join' }).tap();
  await expect(phone.getByRole('heading', { name: "You're in, Ana!" })).toBeVisible();

  relay.cut();
  await expect(tv.locator('.seat--away')).toHaveCount(1);
  relay.restore();

  await expect(tv.locator('.seat--away')).toHaveCount(0, { timeout: 20_000 });
  await expect(phone.getByRole('heading', { name: "You're in, Ana!" })).toBeVisible();
  await expect(tv.getByTestId('seat')).toHaveCount(1);
  relay.close();
});

test('a seated player whose phone is offline when the host starts is in the game and gets the controller once back', async ({ browser }) => {
  const base = await startServer({});
  const relay = await startRelay(base);
  const { tv, phone: ana, code } = await tvAndPhone(browser, base);
  await openPhone(browser, `${base}/j/${code}`, 'Bob');
  const cat = await openPhone(browser, `${relay.base}/j/${code}`, 'Cat');
  await expectSeats(tv, ['Ana', 'Bob', 'Cat']);

  relay.cut();
  await expect(tv.locator('.seat--away')).toHaveCount(1);
  await chooseGame(ana, 'Star Scoop');
  await gesture(ana.getByTestId('gesture'));
  await expect(tv.locator('.ss__ship')).toHaveCount(3);
  relay.restore();

  await expect(cat.getByTestId('gesture')).toContainText('Hold a side to steer', { timeout: 20_000 });
  await expect(cat.getByTestId('pad-starting')).toBeHidden();
  relay.close();
});

test('a game everyone walked away from stops, and the TV goes back to the lobby with its QR code', async ({ browser }) => {
  const base = await startServer({ SEAT_GRACE_SEC: '2' });
  const { tv, phone, context, code } = await tvAndPhone(browser, base);
  const guest = await openPhone(browser, `${base}/j/${code}`, 'Bob');
  await chooseGame(phone, 'Count Up');
  await gesture(phone.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toBeVisible();

  await Promise.all([context.close(), guest.context().close()]);

  // Count Up runs for longer than this: the game is ended for the empty room, not played out.
  await expect(tv.getByTestId('hint')).toHaveText('Waiting for players', { timeout: 8_000 });
  await expect(tv.getByTestId('results')).toBeHidden();
  await expect(tv.getByTestId('qr')).toHaveAttribute('data-url', `${base}/j/${code}`);
  await expect(tv.getByTestId('seat')).toHaveCount(0);
});

test('a player who left mid-game is in the results with the score they had', async ({ browser }) => {
  const base = await startServer({ SEAT_GRACE_SEC: '1' });
  const { tv, phone: ana, code } = await tvAndPhone(browser, base);
  const bob = await openPhone(browser, `${base}/j/${code}`, 'Bob');
  await openPhone(browser, `${base}/j/${code}`, 'Cy');
  await expectSeats(tv, ['Ana', 'Bob', 'Cy']);
  await chooseGame(ana, 'Count Up');
  await gesture(ana.getByTestId('gesture'));
  await expect(bob.getByRole('button', { name: 'Tap anywhere, fast' })).toBeEnabled({ timeout: 10_000 });
  await gesture(bob.getByTestId('gesture'));
  await bob.waitForTimeout(500);

  // Bob's seat is gone seconds later, long before Count Up ends.
  await bob.context().close();

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 25_000 });
  await expect(tv.locator('.results__name')).toHaveText(['Bob', 'Ana', 'Cy']);
  await expect(tv.locator('.results__rank')).toHaveText(['1', '2', '2']);
  await expect(tv.locator('.results__score')).toHaveText(['1', '0', '0']);
  await expect(ana.locator('.in__title')).toHaveText('You came 2nd');
});

test('a player whose phone drops mid-game is shown away on the TV until it is back', async ({ browser }) => {
  const base = await startServer({});
  const relay = await startRelay(base);
  const { tv, phone: ana, code } = await tvAndPhone(browser, base);
  const bob = await (await browser.newContext(PHONE)).newPage();
  await bob.goto(`${relay.base}/j/${code}`);
  await bob.getByLabel('Your name').fill('Bob');
  await bob.getByRole('button', { name: 'Join' }).tap();
  await expect(bob.getByRole('heading', { name: "You're in, Bob!" })).toBeVisible();

  await chooseGame(ana, 'Updraft');
  await gesture(ana.getByTestId('gesture'));
  await expect(tv.getByTestId('ud-banner')).toHaveText('Go!', { timeout: 15_000 });
  const faces = tv.locator('[data-testid="ud-flyer"] .avatar');
  await expect(faces).toHaveCount(2);
  await expect(tv.locator('.avatar[data-away]')).toHaveCount(0);

  const pad = bob.getByTestId('gesture');
  await pad.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true });
  await expect(pad).toHaveAttribute('data-state', 'on');

  relay.cut();
  await expect(tv.locator('[data-testid="ud-flyer"] .avatar[data-away]')).toHaveCount(1, { timeout: 20_000 });
  if (process.env.AWAY_SHOT) await tv.screenshot({ path: process.env.AWAY_SHOT });

  relay.restore();
  await expect(tv.locator('.avatar[data-away]')).toHaveCount(0, { timeout: 20_000 });
  relay.close();
});
