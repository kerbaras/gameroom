import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { openTv, test } from './harness';

const SIZES = {
  'small Android': { width: 360, height: 640, keyboard: 290 },
  iPhone: { width: 390, height: 664, keyboard: 336 },
  'iPhone SE': { width: 320, height: 568, keyboard: 260 },
  'Android on its side': { width: 640, height: 360, keyboard: 200 },
  'iPhone on its side': { width: 750, height: 342, keyboard: 210 },
};

async function newPhone(browser: Browser, { width, height }: { width: number; height: number }) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
  return context.newPage();
}

async function join(phone: Page, joinUrl: string, name: string) {
  await phone.goto(joinUrl);
  await phone.getByLabel('Your name').fill(name);
  await phone.getByRole('button', { name: 'Join' }).tap();
  await expect(phone.getByRole('heading', { name: `You're in, ${name}!` })).toBeVisible();
}

/** Covers the bottom of the page the way a phone keyboard does: only the visual viewport shrinks. */
const openKeyboard = (phone: Page, keyboard: number) =>
  phone.evaluate((covered) => {
    const viewport = window.visualViewport!;
    const height = viewport.height - covered;
    Object.defineProperty(viewport, 'height', { get: () => height });
    viewport.dispatchEvent(new Event('resize'));
  }, keyboard);

const scale = (phone: Page) => phone.evaluate(() => window.visualViewport!.scale);

async function pinch(phone: Page) {
  const cdp = await phone.context().newCDPSession(phone);
  await cdp.send('Input.synthesizePinchGesture', { x: 180, y: 300, scaleFactor: 2 });
}

const bottom = (target: Locator) => target.evaluate((el) => el.getBoundingClientRect().bottom);

for (const [device, size] of Object.entries(SIZES)) {
  test(`${device}: Join stays above the keyboard`, async ({ browser }) => {
    const { joinUrl } = await openTv(browser);
    const phone = await newPhone(browser, size);
    await phone.goto(joinUrl);
    const field = phone.getByLabel('Your name');
    await expect(field).toBeVisible();
    await openKeyboard(phone, size.keyboard);

    await expect.poll(() => bottom(phone.getByRole('button', { name: 'Join' }))).toBeLessThanOrEqual(size.height - size.keyboard);
    expect(await field.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
  });
}

for (const [device, size] of Object.entries(SIZES)) {
  test(`${device}: a notice on the form leaves it and Join above the keyboard`, async ({ browser }) => {
    const { joinUrl, code } = await openTv(browser);
    const phone = await newPhone(browser, size);
    await phone.addInitScript((key) => localStorage.setItem(key, 'gone'), `gameroom.pad.${code}`);
    await phone.goto(joinUrl);
    const notice = phone.getByText('Your seat was given up while you were away. Join again.');
    await expect(notice).toBeVisible();
    await openKeyboard(phone, size.keyboard);

    for (const part of [notice, phone.getByLabel('Your name'), phone.getByRole('button', { name: 'Join' })]) {
      await expect.poll(() => bottom(part)).toBeLessThanOrEqual(size.height - size.keyboard);
      expect(await part.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
    }
  });
}

/** The host swipes the home screen to Count Up and taps to start it. */
async function startCountUp(host: Page) {
  const surface = host.getByTestId('gesture');
  while ((await host.getByTestId('remote-game').innerText()) !== 'Count Up') await surface.press('ArrowLeft');
  await surface.press('Enter');
}

for (const device of ['Android on its side', 'iPhone on its side'] as const) {
  test(`${device}: the joined screens fit without scrolling`, async ({ browser }) => {
    const { tv, joinUrl } = await openTv(browser);
    const host = await newPhone(browser, SIZES[device]);
    await join(host, joinUrl, 'Ann');
    const guest = await newPhone(browser, SIZES[device]);
    await join(guest, joinUrl, 'Bartholomew');

    for (const phone of [host, guest]) {
      expect(await bottom(phone.getByText('of 8 players'))).toBeLessThanOrEqual(SIZES[device].height);
    }

    await tv.close();
    for (const phone of [host, guest]) {
      await expect(phone.getByTestId('tv-away')).toBeVisible();
      expect(await bottom(phone.getByText('of 8 players'))).toBeLessThanOrEqual(SIZES[device].height);
    }
  });
}

test('a seated phone that reloads on a slow link never sees the name form', async ({ browser }) => {
  const { joinUrl } = await openTv(browser);
  const phone = await newPhone(browser, SIZES.iPhone);
  await join(phone, joinUrl, 'Ann');

  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await phone.routeWebSocket(/./, async (socket) => {
    const queued: (string | Buffer)[] = [];
    const server = socket.connectToServer();
    let open = false;
    server.onMessage((message) => (open ? socket.send(message) : queued.push(message)));
    await held;
    open = true;
    queued.forEach((message) => socket.send(message));
  });
  await phone.reload();
  await expect(phone.getByRole('main')).toBeVisible();
  await expect(phone.getByLabel('Your name')).toHaveCount(0);
  await expect(phone.getByText('Getting your seat back…')).toBeVisible();

  release();
  await expect(phone.getByRole('heading', { name: "You're in, Ann!" })).toBeVisible();
});

test('a phone whose seat is gone is asked for a name after a reload', async ({ browser }) => {
  const { joinUrl, code } = await openTv(browser);
  const phone = await newPhone(browser, SIZES.iPhone);
  await phone.addInitScript((key) => localStorage.setItem(key, 'gone'), `gameroom.pad.${code}`);
  await phone.goto(joinUrl);
  await expect(phone.getByRole('button', { name: 'Join' })).toBeVisible();
});

test('iPhone SE: the name placeholder is not clipped', async ({ browser }) => {
  const { joinUrl } = await openTv(browser);
  const phone = await newPhone(browser, SIZES['iPhone SE']);
  await phone.goto(joinUrl);
  const spare = await phone.getByLabel('Your name').evaluate((field: HTMLInputElement) => {
    const { font } = getComputedStyle(field, '::placeholder');
    const { paddingLeft, paddingRight } = getComputedStyle(field);
    const text = document.createElement('canvas').getContext('2d')!;
    text.font = font;
    return field.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight) - text.measureText(field.placeholder).width;
  });
  expect(spare).toBeGreaterThanOrEqual(0);
});

test('a phone can pinch to zoom, and a game starts back at 1x and stays there', async ({ browser }) => {
  const { joinUrl } = await openTv(browser);
  const host = await newPhone(browser, SIZES['small Android']);
  await join(host, joinUrl, 'Ann');
  await join(await newPhone(browser, SIZES['small Android']), joinUrl, 'Bob');

  await pinch(host);
  await expect.poll(() => scale(host)).toBeGreaterThan(1.5);

  await startCountUp(host);
  await expect(host.getByRole('button', { name: 'End game' })).toBeVisible();
  await expect.poll(() => scale(host)).toBe(1);
  await pinch(host);
  expect(await scale(host)).toBe(1);
});

test('a room that closes during a game leaves the code form free to zoom', async ({ browser }) => {
  const { joinUrl } = await openTv(browser);
  const host = await newPhone(browser, SIZES['small Android']);
  let closeRoom = () => {};
  await host.routeWebSocket(/./, (socket) => {
    socket.connectToServer();
    closeRoom = () => socket.send(JSON.stringify({ t: 'error', d: { code: 'room_closed' } }));
  });
  await join(host, joinUrl, 'Ann');
  await join(await newPhone(browser, SIZES['small Android']), joinUrl, 'Bob');
  await startCountUp(host);
  await expect(host.getByRole('button', { name: 'End game' })).toBeVisible();

  closeRoom();
  await expect(host.getByLabel('Room code')).toBeVisible();
  await pinch(host);
  await expect.poll(() => scale(host)).toBeGreaterThan(1.5);
});
