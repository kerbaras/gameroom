import { expect, type Browser, type Page } from '@playwright/test';
import { PHONE, buttonCount, chooseGame, endGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

/**
 * Bowls by motion: a thumb goes down, the gyroscope reports a swing of `dps` degrees a second that
 * twists `twist` degrees a second sideways, and the thumb lifts.
 */
async function swing(phone: Page, dps: number, twist: number) {
  const pad = phone.getByTestId('gesture');
  const touch = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 195, clientY: 500 };
  await pad.dispatchEvent('pointerdown', touch);
  await phone.evaluate(
    async ([rate, roll]) => {
      for (let i = 0; i < 12; i++) {
        const event = new Event('devicemotion');
        Object.assign(event, { rotationRate: { alpha: rate, beta: roll, gamma: 0 } });
        window.dispatchEvent(event);
        await new Promise((done) => setTimeout(done, 16));
      }
    },
    [dps, twist],
  );
  await pad.dispatchEvent('pointerup', touch);
}

/** Flicks a finger up the screen, `dx` px to the side over the way. */
async function flick(phone: Page, dx: number) {
  const pad = phone.getByTestId('gesture');
  const touch = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
  await pad.dispatchEvent('pointerdown', { ...touch, clientX: 195, clientY: 600 });
  for (let i = 1; i <= 4; i++) {
    await pad.dispatchEvent('pointermove', { ...touch, clientX: 195 + (dx * i) / 4, clientY: 600 - i * 75 });
  }
  await pad.dispatchEvent('pointerup', { ...touch, clientX: 195 + dx, clientY: 300 });
}

/** Joins on a phone whose every message, either way, takes `ms` to arrive, and which notes each buzz it gives. */
async function laggyPhone(browser: Browser, joinUrl: string, name: string, ms: number) {
  const context = await browser.newContext(PHONE);
  await context.addInitScript(() => {
    const buzzes: unknown[] = [];
    Object.assign(window, { buzzes });
    Object.assign(DeviceMotionEvent, { requestPermission: () => Promise.resolve('granted') });
    navigator.vibrate = (pattern) => buzzes.push(pattern) > 0;
  });
  const phone = await context.newPage();
  await phone.routeWebSocket(/./, (route) => {
    const server = route.connectToServer();
    route.onMessage((message) => void setTimeout(() => server.send(message), ms));
    server.onMessage((message) => void setTimeout(() => route.send(message), ms));
  });
  await phone.goto(joinUrl);
  await phone.getByLabel('Your name').fill(name);
  await phone.getByRole('button', { name: 'Join' }).tap();
  return phone;
}

/** How many throws the phone has buzzed for: a throw is one short buzz, a swing too soft to count is two. */
const throwBuzzes = (phone: Page) => phone.evaluate(() => (window as unknown as { buzzes: unknown[] }).buzzes.filter((buzz) => buzz === 30).length);

const lane = (tv: Page, seat: number) => tv.getByTestId('bwl-lane').nth(seat);
const score = (tv: Page, seat: number) => lane(tv, seat).getAttribute('data-score').then(Number);

test('Boardwalk Bowl: a swing of the phone bowls, a phone without motion flicks, and the best bowler wins', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  // Bob refused motion access.
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((all) => all.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'Boardwalk Bowl');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'boardwalk-bowl');
  await expect(tv.getByTestId('bwl-lane')).toHaveCount(2);
  // Each player bowls as the character they built, in seat order.
  for (const [seat, look] of looks.entries()) {
    await expect(lane(tv, seat)).toHaveAttribute('data-avatar', look!);
  }

  await expect(ann.getByText('Hold, swing, let go!')).toBeVisible({ timeout: 8_000 });
  await expect(ann.getByTestId('gesture')).toHaveAccessibleName('Hold, swing, let go! Flick up to bowl!');
  await expect(bob.getByRole('button', { name: 'Flick up to bowl!' })).toBeVisible();
  // The host's End game is the only button on any phone.
  expect(await buttonCount(ann)).toBeLessThanOrEqual(1);
  expect(await buttonCount(bob)).toBe(0);

  // Bob's phone feels a swing and bowls nothing: he was not asked to swing.
  await swing(bob, 500, 10);
  // A thumb lifted with no swing behind it is not a throw either.
  await gesture(ann.getByTestId('gesture'));
  await expect(ann.getByText('Swing harder, or flick up!')).toBeVisible();
  await expect(lane(tv, 0)).toHaveAttribute('data-standing', '10');
  await expect(lane(tv, 1)).toHaveAttribute('data-standing', '10');

  // Ann swings into the pocket for a strike; Bob flicks wide, into the gutter, then down the middle.
  await swing(ann, 480, 12);
  await flick(bob, 400);
  await expect(lane(tv, 0).getByText('Strike!')).toBeVisible({ timeout: 8_000 });
  await expect(lane(tv, 1).getByText('Miss')).toBeVisible({ timeout: 8_000 });
  await expect(ann.getByText('Watch the TV')).toBeVisible({ timeout: 8_000 });
  await expect.poll(() => score(tv, 0)).toBe(10);

  await expect(bob.getByTestId('gesture')).toHaveAttribute('data-state', 'open', { timeout: 8_000 });
  await flick(bob, 0);
  await expect.poll(() => score(tv, 1), { timeout: 8_000 }).toBeGreaterThan(0);
  const bobs = await score(tv, 1);
  expect(bobs).toBeLessThan(10);
  // Scores stay on the TV: the phone carries the cue and one line.
  await expect(bob.getByText(/pins|2nd/)).toHaveCount(0);

  // The frame is bowled on both lanes, so the next one starts without waiting for the clock.
  await expect(tv.getByText('Frame 2 of 5')).toBeVisible({ timeout: 10_000 });
  await expect(lane(tv, 1)).toHaveAttribute('data-standing', '10');

  // Ann strikes out, with two bonus balls in the last frame; Bob finds the gutter with every ball.
  const open = (phone: Page) => expect(phone.getByTestId('gesture')).toHaveAttribute('data-state', 'open', { timeout: 15_000 });
  for (let frame = 2; frame <= 5; frame++) {
    await expect(tv.getByText(`Frame ${frame} of 5`)).toBeVisible({ timeout: 15_000 });
    for (let ball = 0; ball < 2; ball++) {
      await open(bob);
      await Promise.all([flick(bob, 400), ball === 0 && swing(ann, 480, 12)]);
    }
  }
  for (let bonus = 0; bonus < 2; bonus++) {
    await open(ann);
    await swing(ann, 480, 12);
    // Until the lane has her ball, the phone still looks open.
    await expect(ann.getByText('Watch the TV')).toBeVisible();
  }
  await expect(tv.getByText('Final scores!')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => score(tv, 0)).toBe(150);
  // The last frame's three marks fit their box.
  const last = lane(tv, 0).getByTestId('bwl-box').last();
  await expect(last).toHaveText('XXX');
  expect(await last.evaluate((box) => box.scrollWidth <= box.clientWidth)).toBe(true);
  expect(await score(tv, 1)).toBe(bobs);

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 15_000 });
  await expect(tv.getByTestId('results')).toContainText('Ann');
});

test('Boardwalk Bowl: on a slow link a second throw made before the first is answered neither buzzes nor bowls', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await laggyPhone(browser, joinUrl, 'Ann', 200);
  await expectSeats(tv, ['Ann']);
  await chooseGame(ann, 'Boardwalk Bowl');
  await gesture(ann.getByTestId('gesture'));
  const pad = ann.getByTestId('gesture');
  const box = lane(tv, 0).getByTestId('bwl-box').first();
  await expect(ann.getByText('Hold, swing, let go!')).toBeVisible({ timeout: 8_000 });
  const before = await throwBuzzes(ann);

  // Two flicks down the middle, the second before the phone can have heard that the first is rolling.
  await flick(ann, 0);
  await flick(ann, 0);
  await expect(ann.getByText('Watch the TV')).toBeVisible();
  await expect(pad).toHaveAttribute('data-state', 'open', { timeout: 15_000 });
  // The hand felt one throw, and one ball is on the sheet.
  expect(await throwBuzzes(ann) - before).toBe(1);
  await expect(box).toHaveText(/^[1-9]$/);

  // The lane is set again: the next throw is the second ball.
  await flick(ann, 0);
  await expect(box).toHaveText(/^[1-9][-1-9/]$/, { timeout: 15_000 });
  expect(await throwBuzzes(ann) - before).toBe(2);
});

/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png` });
};

const RACK_NAMES = ['The Diamond', 'The Wall', 'The Ring', 'The Tramlines', 'The Big Split'];

for (const [ups, level] of ['Ten Pins', 'Trick Racks', 'Bumper Lane'].entries()) {
  test(`Boardwalk Bowl: ${level} is bowled from the TV's menu to the results`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { tv, joinUrl } = await openTv(browser);
    const names = ['Ann', 'Bob', 'Cy', 'Dee'];
    const phones: Page[] = [];
    for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
    await expectSeats(tv, names);
    await chooseGame(phones[0]!, 'Boardwalk Bowl');
    for (let i = 0; i < ups; i++) await gesture(phones[0]!.getByTestId('gesture'), 'up');
    await expect(tv.locator('.home__tile--focus [data-testid="home-level"][aria-current="true"]')).toHaveText(level);
    const tag = ['pins', 'racks', 'bumpers'][ups]!;
    await shot(tv, `${tag}-picked`);
    await gesture(phones[0]!.getByTestId('gesture'));
    await expect(tv.getByTestId('launch-level')).toHaveText(level);
    await expect(tv.getByTestId('bwl-lane').first()).toHaveAttribute('data-bumpers', level === 'Bumper Lane' ? '2' : '0');

    for (let frame = 1; frame <= 5; frame++) {
      const headline = tv.getByText(`Frame ${frame} of 5`);
      await expect(headline).toHaveText(`Frame ${frame} of 5${level === 'Trick Racks' ? RACK_NAMES[frame - 1] : ''}`, { timeout: 25_000 });
      await tv.waitForTimeout(400);
      await shot(tv, `${tag}-frame-${frame}`);
      // Everyone bowls whenever their phone offers a ball, each their own way, until the frame is over.
      const bowling = phones.map(async (phone, i) => {
        for (let ball = 0; (await headline.count()) > 0; ) {
          if ((await phone.locator('[data-testid="gesture"][data-state="open"]').count()) === 0) {
            await tv.waitForTimeout(100);
            continue;
          }
          await flick(phone, [30, 0, -40, 90][i]! * (ball++ % 2 ? -1 : 1));
          if (i === 0 && ball === 1) {
            await tv.waitForTimeout(650);
            await shot(tv, `${tag}-rolling-${frame}`);
            await tv.waitForTimeout(500);
            await shot(tv, `${tag}-hit-${frame}`);
          }
          await expect(phone.getByText('Watch the TV')).toBeVisible();
        }
      });
      await Promise.all(bowling);
    }
    await expect(tv.getByText('Final scores!')).toBeVisible({ timeout: 40_000 });
    await shot(tv, `${tag}-final`);
    for (let seat = 0; seat < 4; seat++) expect(await score(tv, seat)).toBeGreaterThan(0);
    await expect(tv.getByTestId('results')).toBeVisible({ timeout: 15_000 });
  });
}

test('Boardwalk Bowl: the longest name fits its lane’s name plate in full, in a room of two and of eight', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const names = ['Maximiliano!', 'Christopher1', 'Cyd', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal'];
  const plates = tv.getByTestId('bwl-lane').locator('.bwl__name');
  const cut = () => plates.evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));

  const host = await openPhone(browser, joinUrl, names[0]!, undefined, true);
  await openPhone(browser, joinUrl, names[1]!, undefined, true);
  await chooseGame(host, 'Boardwalk Bowl');
  await gesture(host.getByTestId('gesture'));
  await expect(plates).toHaveText(names.slice(0, 2));
  expect(await cut()).toEqual([]);

  await endGame(host);
  for (const name of names.slice(2)) await openPhone(browser, joinUrl, name, undefined, true);
  await expectSeats(tv, names);
  await chooseGame(host, 'Boardwalk Bowl');
  await gesture(host.getByTestId('gesture'));
  await expect(plates).toHaveText(names);
  expect(await cut()).toEqual([]);
});

test('Boardwalk Bowl: the TV draws no frame after the game is taken off it', async ({ browser }) => {
  test.setTimeout(90_000);
  const { tv, joinUrl } = await openTv(browser);
  const errors: string[] = [];
  tv.on('pageerror', (error) => errors.push(error.message));
  const host = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  await openPhone(browser, joinUrl, 'Bob', undefined, true);
  // A frame lands between the boardwalk leaving the page and its stage stopping most times, not every time.
  for (let round = 0; round < 6; round++) {
    await chooseGame(host, 'Boardwalk Bowl');
    await gesture(host.getByTestId('gesture'));
    await expect(tv.locator('.bwl__stage[data-renderer]')).toBeVisible();
    await endGame(host);
    await expect(tv.getByTestId('bwl')).toHaveCount(0);
  }
  await tv.waitForTimeout(300);
  expect(errors).toEqual([]);
});
