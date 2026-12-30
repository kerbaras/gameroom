import { expect, test, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

/** Jolts the phone `times` times; `swing` is how far each reading is from the last, in m/s². */
const shake = (phone: Page, times: number, swing: number) =>
  phone.evaluate(
    async ([n, by]) => {
      for (let i = 0; i < n!; i++) {
        const event = new Event('devicemotion');
        Object.assign(event, { accelerationIncludingGravity: { x: i % 2 ? by! / 2 : -by! / 2, y: 0, z: 9.8 } });
        window.dispatchEvent(event);
        await new Promise((done) => setTimeout(done, 100));
      }
    },
    [times, swing],
  );

const grams = (tv: Page, seat: number) =>
  tv.getByTestId('bc-seat').nth(seat).getAttribute('data-grams').then(Number);

test('Butter Churn: the hardest shaker makes the most butter, and a phone without motion churns by swiping', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  // Cy refused motion access.
  const cy = await openPhone(browser, joinUrl, 'Cy', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob', 'Cy']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((all) => all.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'Butter Churn');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'butter-churn');
  await expect(tv.getByTestId('bc-seat')).toHaveCount(3);
  // Each player churns as the character they built, in seat order.
  for (const [seat, look] of looks.entries()) {
    await expect(tv.getByTestId('bc-seat').nth(seat).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  }

  // The countdown is on the TV: a phone, here on its side, shows the cue alone.
  await cy.setViewportSize({ width: 740, height: 340 });
  await expect(cy.locator('[data-sprite="swipeUp"]')).toBeInViewport({ ratio: 1 });
  await expect(cy.locator('.controller')).toHaveText('');

  // A screen reader names the button after the way each phone can play.
  await expect(ann.getByTestId('gesture')).not.toHaveAttribute('aria-disabled', 'true', { timeout: 8_000 });
  await expect(bob.getByTestId('gesture')).not.toHaveAttribute('aria-disabled', 'true', { timeout: 8_000 });
  await expect(ann.getByTestId('gesture')).toHaveAccessibleName('Shake!');
  await expect(cy.getByTestId('gesture')).toHaveAccessibleName('Swipe fast!');
  // The host's End game is the only button on any phone.
  expect(await buttonCount(ann)).toBeLessThanOrEqual(1);
  for (const phone of [bob, cy]) expect(await buttonCount(phone)).toBe(0);

  // The same number of jolts: Ann's are three times as hard as Bob's. Cy's phone feels them and counts none.
  await Promise.all([shake(ann, 10, 30), shake(bob, 10, 10), shake(cy, 10, 30)]);
  await expect.poll(() => grams(tv, 0)).toBe(27);
  await expect.poll(() => grams(tv, 1)).toBe(9);
  expect(await grams(tv, 2)).toBe(0);
  await expect(tv.getByTestId('bc-seat').nth(0).locator('.bc__trophy')).toBeVisible();

  // A swipe is a press and a stroke; a tap is a press.
  const pad = cy.getByTestId('gesture');
  await gesture(pad, 'up');
  await gesture(pad, 'down');
  await gesture(pad);
  await expect.poll(() => grams(tv, 2)).toBe(5);
  // A stroke churns the same whichever way it goes.
  await gesture(pad, 'diagonal');
  await expect.poll(() => grams(tv, 2)).toBe(7);
  // Even a short one, which travels 31 px but under 28 px along either axis.
  const touch = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
  await pad.dispatchEvent('pointerdown', { ...touch, clientX: 100, clientY: 300 });
  await pad.dispatchEvent('pointermove', { ...touch, clientX: 122, clientY: 322 });
  await pad.dispatchEvent('pointerup', { ...touch, clientX: 122, clientY: 322 });
  await expect.poll(() => grams(tv, 2)).toBe(9);

  // The total is the TV's to show: the phone has no words while churning, and none once it is over.
  await expect(cy.locator('.controller')).toHaveText('');
  await expect(pad).toHaveAttribute('aria-disabled', 'true', { timeout: 25_000 });
  await expect(cy.locator('.controller')).toHaveText('');

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 30_000 });
  await expect(tv.getByTestId('results')).toContainText('Ann');
});
