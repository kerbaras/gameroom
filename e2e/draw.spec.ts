import { expect, type Browser, type CDPSession, type Page } from '@playwright/test';
import { chooseGame, gesture, openTv, test } from './harness';

type Spot = { x: number; y: number };

/**
 * Real touches, sent the way the browser gets them from a screen: several fingers at once, and the taps
 * and flings the browser reads into them. `fingers` is every finger on the glass after the event.
 */
async function touches(phone: Page) {
  const cdp: CDPSession = await phone.context().newCDPSession(phone);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', fingers: Record<number, Spot>) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: Object.entries(fingers).map(([id, at]) => ({ id: Number(id), ...at })) });
  return {
    down: (fingers: Record<number, Spot>) => send('touchStart', fingers),
    move: (fingers: Record<number, Spot>) => send('touchMove', fingers),
    up: (fingers: Record<number, Spot> = {}) => send('touchEnd', fingers),
  };
}

/** A TV and two phones in Sketch and Guess, with the drawer's phone, of the size given, on its sheet of paper. */
async function drawer(browser: Browser, viewport = { width: 390, height: 844 }) {
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of ['Ann', 'Bob']) {
    const phone = await (await browser.newContext({ viewport, hasTouch: true, isMobile: true })).newPage();
    await phone.goto(joinUrl);
    await phone.getByLabel('Your name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).tap();
    await expect(phone.locator('.me')).toBeVisible();
    phones.push(phone);
  }
  await chooseGame(phones[0]!, 'Sketch and Guess');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('sg-status')).toContainText('is picking a word', { timeout: 15_000 });
  const phone = phones[(await tv.getByTestId('sg-status').innerText()).includes('Ann') ? 0 : 1]!;
  await gesture(phone.getByTestId('gesture'), 'up');
  const paper = phone.getByTestId('controller-paper');
  await expect(paper).toBeVisible();
  return { tv, phone, paper, box: (await paper.boundingBox())! };
}

/** Every stroke on the TV, as its points on the 256 x 256 grid. */
const strokesOn = (tv: Page) =>
  tv.locator('.drawing polyline').evaluateAll((lines) =>
    lines.map((line) => (line.getAttribute('points') ?? '').split(' ').map((point) => point.split(',').map(Number) as [number, number])),
  );

test('a second finger on the paper leaves the line the first is drawing alone', async ({ browser }) => {
  const { tv, phone, box } = await drawer(browser);
  const finger = await touches(phone);
  const y = box.y + box.height * 0.2;
  const first = (part: number): Spot => ({ x: box.x + box.width * part, y });
  const palm = (dx: number): Spot => ({ x: box.x + box.width * 0.8 + dx, y: box.y + box.height * 0.9 });

  await finger.down({ 0: first(0.2) });
  await finger.move({ 0: first(0.4) });
  await finger.down({ 0: first(0.4), 1: palm(0) });
  await finger.move({ 0: first(0.5), 1: palm(12) });
  await finger.move({ 0: first(0.6), 1: palm(24) });
  await finger.up({ 1: palm(24) });
  await finger.move({ 0: first(0.8) });
  await finger.up();

  // One straight line across the top, on the TV as on the phone.
  await expect.poll(async () => (await strokesOn(tv)).flat().length).toBe(5);
  const strokes = await strokesOn(tv);
  expect(strokes).toHaveLength(1);
  expect(strokes[0]!.map(([x]) => x)).toEqual([51, 102, 128, 153, 204]);
  expect(new Set(strokes[0]!.map(([, y]) => y)).size).toBe(1);
  expect(await phone.locator('.controller__paper polyline').count()).toBe(1);
});

test('a stroke dragged off the paper stops at its edge, and starts again where the finger comes back', async ({ browser }) => {
  const { tv, phone, box } = await drawer(browser);
  const finger = await touches(phone);
  const at = (x: number, y: number): Spot => ({ x: box.x + box.width * x, y: box.y + box.height * y });

  // From the middle, out through the bottom, round the corner and back in through the right side.
  await finger.down({ 0: at(0.5, 0.5) });
  for (const [x, y] of [[0.5, 0.8], [0.5, 1.1], [0.8, 1.15], [1.1, 1.1], [1.1, 0.5], [0.8, 0.5], [0.6, 0.5]] as const) {
    await finger.move({ 0: at(x, y) });
  }
  await finger.up();

  await expect.poll(async () => (await strokesOn(tv)).flat().length).toBe(6);
  const [out, back] = await strokesOn(tv);
  // Nothing along the bottom or the right edge: each stroke touches the edge once, where the finger crossed it.
  expect(out).toEqual([[128, 128], [128, 204], [128, 255]]);
  expect(back).toEqual([[255, 128], [204, 128], [153, 128]]);
});

test('Undo takes the tap that follows a quick flick', async ({ browser }) => {
  const { tv, phone, box } = await drawer(browser);
  const finger = await touches(phone);
  const undo = (await phone.getByRole('button', { name: 'Undo' }).boundingBox())!;

  for (let round = 0; round < 3; round++) {
    // About 245 px in about 80 ms.
    for (let i = 0; i <= 5; i++) {
      const at = { x: box.x + 40 + i * 49, y: box.y + 60 };
      await (i ? finger.move({ 0: at }) : finger.down({ 0: at }));
      await phone.waitForTimeout(16);
    }
    await finger.up();
    await expect(tv.locator('.drawing polyline')).toHaveCount(1);
    await phone.waitForTimeout(300);
    await finger.down({ 0: { x: undo.x + undo.width / 2, y: undo.y + undo.height / 2 } });
    await finger.up();
    await expect(tv.locator('.drawing polyline')).toHaveCount(0, { timeout: 3_000 });
  }
});

test('tapping a pen picks it', async ({ browser }) => {
  const { tv, phone, box } = await drawer(browser);
  const pens = phone.locator('.controller__tray i');
  await expect(pens.nth(0)).toHaveClass('on');
  await pens.nth(3).tap();
  await expect(pens.nth(3)).toHaveClass('on');
  await expect(pens.nth(0)).not.toHaveClass('on');

  // A swipe still steps to the next pen, and the line is drawn in the pen that is up.
  await gesture(phone.getByTestId('controller-tray'), 'left');
  await expect(pens.nth(4)).toHaveClass('on');
  const finger = await touches(phone);
  await finger.down({ 0: { x: box.x + 50, y: box.y + 50 } });
  await finger.move({ 0: { x: box.x + 150, y: box.y + 150 } });
  await finger.up();
  await expect(tv.locator('.drawing polyline')).toHaveAttribute('stroke', '#f08c1a');
});

for (const viewport of [{ width: 320, height: 480 }, { width: 320, height: 568 }, { width: 360, height: 640 }, { width: 390, height: 844 }, { width: 667, height: 375 }, { width: 932, height: 430 }]) {
  test(`${viewport.width} x ${viewport.height}: the paper is big enough to draw on, with the pens and Undo on the screen`, async ({ browser }) => {
    const { phone, box } = await drawer(browser, viewport);
    expect(box.width).toBeGreaterThanOrEqual(150);
    expect(box.height).toBe(box.width);
    for (const part of [phone.getByTestId('controller-paper'), phone.getByTestId('controller-tray'), phone.getByRole('button', { name: 'Undo' })]) {
      const { x, y, width, height } = (await part.boundingBox())!;
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + width).toBeLessThanOrEqual(viewport.width);
      expect(y + height).toBeLessThanOrEqual(viewport.height);
    }
  });
}
