import { expect, test, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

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
    await expect(lane(tv, seat).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  }

  await expect(ann.getByText('Hold, swing, let go!')).toBeVisible({ timeout: 8_000 });
  await expect(bob.getByText('Flick up to bowl!')).toBeVisible();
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
  await expect(ann.getByTestId('bwl-big')).toHaveText('Strike!');
  await expect(ann.getByText('Frame bowled. Watch the lanes!')).toBeVisible({ timeout: 8_000 });
  await expect.poll(() => score(tv, 0)).toBe(10);

  await expect(bob.getByTestId('gesture')).toHaveAttribute('data-state', 'open', { timeout: 8_000 });
  await flick(bob, 0);
  await expect.poll(() => score(tv, 1), { timeout: 8_000 }).toBeGreaterThan(0);
  const bobs = await score(tv, 1);
  expect(bobs).toBeLessThan(10);
  await expect(bob.getByTestId('bwl-score')).toContainText(`${bobs} pins · 2nd`);
  await expect(ann.getByTestId('bwl-score')).toContainText('1st');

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
  }
  await expect(tv.getByText('Final scores!')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => score(tv, 0)).toBe(150);
  // The last frame's three marks fit their box.
  const last = lane(tv, 0).getByTestId('bwl-box').last();
  await expect(last).toHaveText('XXX');
  expect(await last.evaluate((box) => box.scrollWidth <= box.clientWidth)).toBe(true);
  expect(await score(tv, 1)).toBe(bobs);
  await expect(ann.getByTestId('bwl-big')).toHaveText('1st');

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 15_000 });
  await expect(tv.getByTestId('results')).toContainText('Ann');
});
