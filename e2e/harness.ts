import { expect, test as base, type Browser, type Locator, type Page } from '@playwright/test';
import { GAMES } from '@tapup/games';

export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

/** Playwright's `test`, which also closes every TV and phone a test opened: left open, they slow the tests after it. */
export const test = base.extend<{ closePages: void }>({
  closePages: [
    async ({ browser }, use) => {
      await use();
      await Promise.all(browser.contexts().map((context) => context.close()));
    },
    { auto: true },
  ],
});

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
  prepare?: (phone: Page) => Promise<void>,
): Promise<Page> {
  const context = await browser.newContext(PHONE);
  // Motion is asked for once, on the Join tap, the way an iPhone requires; the test decides the answer.
  await context.addInitScript((answer) => {
    Object.assign(DeviceMotionEvent, { requestPermission: () => Promise.resolve(answer) });
  }, denyMotion ? 'denied' : 'granted');
  const phone = await context.newPage();
  await prepare?.(phone);
  await phone.goto(joinUrl + query(transport));
  await phone.getByLabel('Your name').fill(name);
  await phone.getByRole('button', { name: 'Join' }).tap();
  return phone;
}

export async function expectSeats(tv: Page, names: string[]) {
  await expect(tv.getByTestId('seat').locator('.seat__name')).toHaveText(names);
}

/**
 * Records every text an element shows from now on, and returns a function that gives them so far. For a line
 * that is only up for a moment: the page sees each change, where a test asking again and again can look
 * just before and just after it.
 */
export async function textsOf(el: Locator): Promise<() => Promise<string[]>> {
  const seen = await el.evaluateHandle((node) => {
    const texts = [node.textContent ?? ''];
    new MutationObserver(() => texts.push(node.textContent ?? '')).observe(node, { childList: true, characterData: true, subtree: true });
    return texts;
  });
  return () => seen.jsonValue();
}

/** `diagonal` is a stroke at 45 degrees, which reads as no direction. */
const STEPS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1], diagonal: [1, 1] } as const;

/**
 * Drags one finger across a gesture surface, or with no direction touches and lifts it. The whole touch
 * runs inside the page, so how long the finger stays down does not depend on how busy the machine running
 * the test is: a touch held too long is no tap. After the finger goes down the page gets one turn to react,
 * not a frame, since a busy machine can take longer over a frame than a tap may last. A drag is painted
 * before the finger lifts, for surfaces that follow the finger; by then it is already a drag, however long that takes.
 * With `when`, the finger goes down the moment the surface matches that selector, for a touch the game
 * only accepts within a short window: start it before the action that opens the window.
 */
export async function gesture(surface: Locator, dir?: keyof typeof STEPS, when?: string, px = 80) {
  const [dx, dy] = dir ? STEPS[dir] : [0, 0];
  await surface.evaluate(async (el, { dx, dy, when }) => {
    const turn = () => new Promise((resolve) => setTimeout(resolve));
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    while (when && !el.matches(when)) await turn();
    const box = el.getBoundingClientRect();
    const from = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
    const to = { clientX: from.clientX + dx, clientY: from.clientY + dy };
    const touch = (type: string, at: typeof from) =>
      el.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, ...at }));
    touch('pointerdown', from);
    await turn();
    if (dx || dy) {
      touch('pointermove', to);
      await frame();
    }
    touch('pointerup', to);
    await frame();
  }, { dx: dx * px, dy: dy * px, when });
}

/** Swipes the host's remote until the home screen has `name` selected, however long the menu is. */
export async function chooseGame(host: Page, name: string) {
  const remote = host.getByTestId('gesture');
  for (let i = 0; i < GAMES.length && (await host.getByTestId('remote-game').innerText()) !== name; i++) {
    await gesture(remote, 'left');
  }
  await expect(host.getByTestId('remote-game')).toHaveText(name);
}

/**
 * The buttons a phone shows; the controller never shows more than two. A phone hears of a new screen on its own
 * connection, so after a step the TV confirmed, wait for the count with `expect(buttons(phone)).toHaveCount(n)`.
 */
export const buttons = (phone: Page) => phone.locator('button:visible');
export const buttonCount = (phone: Page) => buttons(phone).count();

/** Presses a hold button and keeps the finger down until the hold has done its work and the button is gone. */
export async function hold(button: Locator): Promise<void> {
  await button.dispatchEvent('pointerdown', { pointerId: 9, pointerType: 'touch', bubbles: true });
  await expect(button).toHaveCount(0);
}

/** The host ends the game: a hold, since a stray tap must not end it for the room. */
export const endGame = (host: Page) => hold(host.getByRole('button', { name: 'End game' }));

/** Neither covers any of the other, once the page has settled: a phone that was just turned lays out twice. */
export async function expectApart(one: Locator, other: Locator) {
  await expect(async () => {
    const [a, b] = await Promise.all([one, other].map(async (part) => (await part.boundingBox())!));
    const apart = a!.x + a!.width <= b!.x || b!.x + b!.width <= a!.x || a!.y + a!.height <= b!.y || b!.y + b!.height <= a!.y;
    expect(apart, JSON.stringify({ a, b })).toBe(true);
  }).toPass({ timeout: 5_000 });
}
