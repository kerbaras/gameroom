import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { GAMES } from '@tapup/games';

export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

export type Transport = 'ws' | 'sse';
const query = (transport?: Transport) => (transport ? `?transport=${transport}` : '');

/** Opens the TV and returns it with the join URL its QR code encodes; `prepare` runs on the page before it loads. */
export async function openTv(browser: Browser, transport?: Transport, prepare?: (tv: Page) => Promise<void>) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const tv = await context.newPage();
  await prepare?.(tv);
  await tv.goto(`/${query(transport)}`);
  const joinUrl = await tv.getByTestId('qr').getAttribute('data-url');
  if (!joinUrl) throw new Error('TV shows no QR code');
  const code = (await tv.getByTestId('code').innerText()).replace(/\s/g, '');
  return { tv, joinUrl, code };
}

/** Opens a phone on the join URL and submits a name. */
export async function openPhone(
  browser: Browser,
  joinUrl: string,
  name: string,
  transport?: Transport,
  denyMotion = false,
): Promise<Page> {
  const context = await browser.newContext(PHONE);
  // Motion is asked for once, on the Join tap, the way an iPhone requires; the test decides the answer.
  await context.addInitScript((answer) => {
    Object.assign(DeviceMotionEvent, { requestPermission: () => Promise.resolve(answer) });
  }, denyMotion ? 'denied' : 'granted');
  const phone = await context.newPage();
  await phone.goto(joinUrl + query(transport));
  await phone.getByLabel('Your name').fill(name);
  await phone.getByRole('button', { name: 'Join' }).tap();
  return phone;
}

export async function expectSeats(tv: Page, names: string[]) {
  await expect(tv.getByTestId('seat').locator('.seat__name')).toHaveText(names);
}

/** `diagonal` is a stroke at 45 degrees, which reads as no direction. */
const STEPS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1], diagonal: [1, 1] } as const;

/** Drags one finger across a gesture surface, or with no direction touches and lifts it. */
export async function gesture(surface: Locator, dir?: keyof typeof STEPS) {
  const box = (await surface.boundingBox())!;
  const from = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  const pointer = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
  await surface.dispatchEvent('pointerdown', { ...pointer, ...from });
  const to = dir ? { clientX: from.clientX + STEPS[dir][0] * 80, clientY: from.clientY + STEPS[dir][1] * 80 } : from;
  if (dir) await surface.dispatchEvent('pointermove', { ...pointer, ...to });
  await surface.dispatchEvent('pointerup', { ...pointer, ...to });
}

/** How many buttons a phone shows; the controller never shows more than two. */
/** Swipes the host's remote until the home screen has `name` selected, however long the menu is. */
export async function chooseGame(host: Page, name: string) {
  const remote = host.getByTestId('gesture');
  for (let i = 0; i < GAMES.length && (await host.getByTestId('remote-game').innerText()) !== name; i++) {
    await gesture(remote, 'left');
  }
  await expect(host.getByTestId('remote-game')).toHaveText(name);
}

export const buttonCount = (phone: Page) => phone.locator('button:visible').count();

/** The host ends the game: a hold, since a stray tap must not end it for the room. */
export async function endGame(host: Page): Promise<void> {
  const end = host.getByRole('button', { name: 'End game' });
  await end.dispatchEvent('pointerdown', { pointerId: 9, pointerType: 'touch', bubbles: true });
  await expect(end).toHaveCount(0);
}

/** Neither covers any of the other. */
export async function expectApart(one: Locator, other: Locator) {
  const [a, b] = await Promise.all([one, other].map(async (part) => (await part.boundingBox())!));
  const apart = a!.x + a!.width <= b!.x || b!.x + b!.width <= a!.x || a!.y + a!.height <= b!.y || b!.y + b!.height <= a!.y;
  expect(apart, JSON.stringify({ a, b })).toBe(true);
}
