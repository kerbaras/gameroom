import { spawn, type ChildProcess } from 'node:child_process';
import { chromium, expect, type Browser, type Locator, type Page } from '@playwright/test';
import { expectSeats, openPhone, openTv, test } from './harness';

const LONG_NAMES = ['Maximiliano!', 'José María', 'WWWWWWWWWWWW'];

async function resize(tv: Page, width: number, height: number) {
  await tv.setViewportSize({ width, height });
}

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error('element is not rendered');
  return rect;
}

type Rect = Awaited<ReturnType<typeof box>>;
const overlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function fontPx(locator: Locator) {
  return locator.first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
}

for (const { width, height } of [
  { width: 1920, height: 880 },
  { width: 2560, height: 1080 },
  { width: 1280, height: 600 },
]) {
  test(`at ${width}x${height} nothing overlaps and the lobby fits the screen`, async ({ browser }) => {
    const { tv, joinUrl } = await openTv(browser);
    await resize(tv, width, height);
    for (const name of LONG_NAMES) await openPhone(browser, joinUrl, name);
    await expectSeats(tv, LONG_NAMES);

    const link = await box(tv.getByTestId('link'));
    const step = await box(tv.getByTestId('join-step'));
    const code = await box(tv.getByTestId('code'));
    const count = await box(tv.getByTestId('count'));
    const seats = await box(tv.locator('.seats'));
    expect(overlap(step, link)).toBe(false);
    expect(overlap(code, count)).toBe(false);
    expect(code.y + code.height).toBeLessThanOrEqual(count.y);
    expect(seats.y + seats.height).toBeLessThanOrEqual(height);
  });
}

test('a long join address breaks only after a dot, never inside a host label', async () => {
  const host = 'gameroom--acwmqpch.preview.devinapps.com';
  const mapped = await chromium.launch({ args: [`--host-resolver-rules=MAP ${host}:80 127.0.0.1:3190`] });
  try {
    for (const viewport of [
      { width: 1280, height: 720 },
      { width: 1920, height: 1080 },
    ]) {
      const tv = await (await mapped.newContext({ viewport })).newPage();
      await tv.goto(`http://${host}/`);
      const address = tv.getByTestId('join-address');
      await expect(address).toHaveText(`${host}/j`);
      // The line each character sits on: a label split across lines has characters on two of them.
      const lines = await address.evaluate((el) => {
        const tops: number[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          for (let i = 0; i < (node.textContent ?? '').length; i++) {
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            tops.push(Math.round(range.getBoundingClientRect().top));
          }
        }
        return tops;
      });
      let at = 0;
      for (const label of host.split('.')) {
        expect(new Set(lines.slice(at, at + label.length)).size, `"${label}" stays on one line`).toBe(1);
        at += label.length + 1;
      }
    }
  } finally {
    await mapped.close();
  }
});

/** A full room: names that need no fit, that shrink by a little or a lot, and one that wraps between its words. */
const FULL_ROOM = ['Ann', 'Guadalupe_99', 'Christopher', 'Maximilian12', 'WWWWW WWWWWW', ...LONG_NAMES];

test('player names are shown in full, centred inside their seats', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  await resize(tv, 1920, 1080);
  for (const name of FULL_ROOM) await openPhone(browser, joinUrl, name);
  await expectSeats(tv, FULL_ROOM);

  for (const seat of await tv.getByTestId('seat').all()) {
    const name = seat.locator('.seat__name');
    // The room each side of the text, inside the card's padding: never negative, and the same on both sides.
    const gap = await name.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      const card = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        left: text.left - card.left - parseFloat(style.borderLeftWidth) - parseFloat(style.paddingLeft),
        right: card.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight) - text.right,
      };
    });
    const label = await name.innerText();
    expect(gap.left, label).toBeGreaterThanOrEqual(-1);
    expect(gap.right, label).toBeGreaterThanOrEqual(-1);
    expect(Math.abs(gap.left - gap.right), label).toBeLessThanOrEqual(1);
    // A word is never broken: only a name with a space takes a second line.
    const lines = await name.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el.firstElementChild!);
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    });
    expect(lines, label).toBe(label === 'WWWWW WWWWWW' ? 2 : 1);
    const cut = await name.evaluate((el) => ({
      hidden: el.scrollWidth - el.clientWidth,
      overflow: getComputedStyle(el).overflow,
    }));
    expect(cut.hidden).toBeLessThanOrEqual(1);
    expect(cut.overflow).toBe('visible');
    const outer = await box(seat);
    const inner = await box(name);
    expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
    expect(inner.y).toBeGreaterThanOrEqual(outer.y);
    expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height);
  }
});

test.describe('server loss', () => {
  const port = 3191;
  let server: ChildProcess;

  async function start() {
    server = spawn('node', ['dist/server/index.js'], {
      env: { ...process.env, PORT: String(port), LOG_LEVEL: 'warn' },
      stdio: 'ignore',
    });
    await expect(async () => expect((await fetch(`http://localhost:${port}/`)).ok).toBe(true)).toPass();
  }

  async function stop() {
    const exited = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await exited;
  }

  test.afterEach(() => void server?.kill());

  test('a lost server is announced, and the room that replaces it says the old one closed', async ({ browser }) => {
    await start();
    const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    await tv.goto(`http://localhost:${port}/`);
    const joinUrl = await tv.getByTestId('qr').getAttribute('data-url');
    const code = (await tv.getByTestId('code').innerText()).replace(/\s/g, '');
    await openPhone(browser, joinUrl!, 'Ann');
    await expectSeats(tv, ['Ann']);
    await expect(tv.getByTestId('lost')).toHaveCount(0);

    await stop();
    await expect(tv.getByTestId('lost')).toBeVisible();
    await expect(tv.getByTestId('lost')).toContainText('Connection lost');
    await expect(tv.getByTestId('link')).toHaveText('Reconnecting…');

    await start();
    await expect(tv.getByTestId('link')).toHaveText('Connected', { timeout: 20_000 });
    await expect(tv.getByTestId('lost')).toHaveCount(0);
    await expect(tv.getByTestId('code')).not.toHaveAttribute('aria-label', `Room code ${code}`);
    await expect(tv.getByTestId('new-room')).toContainText(`Room ${code} has closed`);
  });
});

test('a first visit and a reload do not claim a room has closed', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  await expect(tv.getByTestId('hint')).toHaveText('Waiting for players');
  await expect(tv.getByTestId('new-room')).toHaveCount(0);
  await tv.reload();
  await expect(tv.getByTestId('qr')).toHaveAttribute('data-url', joinUrl);
  await expect(tv.getByTestId('new-room')).toHaveCount(0);
});

test('away players are not counted as in, and an away host loses the badge', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  await expectSeats(tv, ['Ann']);
  await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  await expect(tv.getByTestId('count')).toHaveText('2 of 8 players in');
  await expect(tv.getByTestId('seat').first().locator('.seat__tag')).toHaveText('Host');

  await ann.context().close();
  await expect(tv.getByTestId('count')).toHaveText('1 of 8 players in · 1 away');
  await expect(tv.getByTestId('seat').first().locator('.seat__tag')).toHaveText('Away');
  await expect(tv.getByTestId('seat').getByText('Host')).toHaveCount(0);
});

test('a full room says so instead of inviting more scans', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  await expect(tv.getByTestId('join-step')).toHaveText('Scan to join with your phone');
  await Promise.all(Array.from({ length: 8 }, (_, i) => openPhone(browser, joinUrl, `Player${i + 1}`)));
  await expect(tv.getByTestId('seat')).toHaveCount(8);
  await expect(tv.getByTestId('join-step')).toHaveText('Room full');
  await expect(tv.getByText('Scan to join')).toHaveCount(0);
  await expect(tv.getByTestId('join-address')).toHaveCount(0);
});

test('lobby text is at least 28 px at 1080p and the status shows no transport name', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  await resize(tv, 1920, 1080);
  for (const name of LONG_NAMES) await openPhone(browser, joinUrl, name);
  await expectSeats(tv, LONG_NAMES);

  await expect(tv.getByTestId('link')).toHaveText('Connected');
  expect(await fontPx(tv.getByTestId('link'))).toBeGreaterThanOrEqual(28);
  expect(await fontPx(tv.locator('.seat__tag'))).toBeGreaterThanOrEqual(28);
  expect(await fontPx(tv.getByTestId('count'))).toBeGreaterThanOrEqual(28);
  // A name goes below that only when one word of it is too wide for its seat at 28 px.
  for (const name of await tv.locator('.seat__name').all()) {
    if ((await name.innerText()) !== 'WWWWWWWWWWWW') expect(await fontPx(name)).toBeGreaterThanOrEqual(28);
  }
});

test('empty seats have an outline of at least 3:1 against the screen', async ({ browser }) => {
  const { tv } = await openTv(browser);
  const ratio = await tv.locator('.seat--empty').first().evaluate((seat) => {
    const luminance = (color: string) => {
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const weights = [0.2126, 0.7152, 0.0722];
      return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).reduce((sum, v, i) => {
        const c = v / 255;
        return sum + weights[i]! * (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      }, 0);
    };
    const outline = luminance(getComputedStyle(seat).borderTopColor);
    const screen = luminance(getComputedStyle(document.body).backgroundColor);
    return (Math.max(outline, screen) + 0.05) / (Math.min(outline, screen) + 0.05);
  });
  expect(ratio).toBeGreaterThanOrEqual(3);
});

test.describe('TV screen', () => {
  async function openWithWakeLock(browser: Browser) {
    const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    await tv.addInitScript(() => {
      const requests: string[] = [];
      Object.assign(window, { wakeLockRequests: requests });
      Object.defineProperty(navigator, 'wakeLock', {
        value: {
          request: async (type: string) => {
            requests.push(type);
            return { released: false, release: async () => {} };
          },
        },
      });
    });
    await tv.goto('/');
    await expect(tv.getByTestId('qr')).toBeVisible();
    return tv;
  }

  test('asks the browser to keep the screen awake', async ({ browser }) => {
    const tv = await openWithWakeLock(browser);
    await expect.poll(() => tv.evaluate(() => (window as unknown as { wakeLockRequests: string[] }).wakeLockRequests)).toEqual(['screen']);
  });

  test('goes fullscreen from the button and from the F key', async ({ browser }) => {
    const tv = await openWithWakeLock(browser);
    const isFullscreen = () => tv.evaluate(() => document.fullscreenElement !== null);

    await tv.getByTestId('fullscreen').click();
    await expect.poll(isFullscreen).toBe(true);
    await expect(tv.getByTestId('fullscreen')).toHaveCount(0);

    await tv.keyboard.press('f');
    await expect.poll(isFullscreen).toBe(false);
    await tv.keyboard.press('f');
    await expect.poll(isFullscreen).toBe(true);
  });

  test('hides the cursor after 3 s without the pointer moving, and shows it again on a move', async ({ browser }) => {
    const tv = await openWithWakeLock(browser);
    const cursors = () =>
      tv.evaluate(() => ['main', '[data-testid=fullscreen]'].map((el) => getComputedStyle(document.querySelector(el)!).cursor));
    expect(await cursors()).toEqual(['auto', 'pointer']);
    await expect.poll(cursors, { timeout: 6000 }).toEqual(['none', 'none']);
    await tv.mouse.move(200, 200);
    await expect.poll(cursors).toEqual(['auto', 'pointer']);
  });
});
