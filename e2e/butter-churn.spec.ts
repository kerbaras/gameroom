import { expect, test, type Locator, type Page } from '@playwright/test';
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

async function expectApart(one: Locator, other: Locator) {
  const [a, b] = await Promise.all([one, other].map(async (part) => (await part.boundingBox())!));
  const apart = a!.x + a!.width <= b!.x || b!.x + b!.width <= a!.x || a!.y + a!.height <= b!.y || b!.y + b!.height <= a!.y;
  expect(apart, JSON.stringify({ a, b })).toBe(true);
}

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

  // On its side, a phone shows the countdown clear of the cue.
  await cy.setViewportSize({ width: 740, height: 340 });
  await expectApart(cy.getByTestId('controller-big'), cy.locator('.controller__cue'));

  await expect(ann.getByText('Shake!', { exact: true })).toBeVisible({ timeout: 8_000 });
  await expect(cy.getByText('Swipe fast!')).toBeVisible();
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
  await expect(cy.getByTestId('controller-total')).toHaveText('5 g');
  // A stroke churns the same whichever way it goes.
  await gesture(pad, 'diagonal');
  await expect.poll(() => grams(tv, 2)).toBe(7);
  await expect(cy.getByTestId('controller-total')).toHaveText('7 g');
  // Even a short one, which travels 31 px but under 28 px along either axis.
  const touch = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
  await pad.dispatchEvent('pointerdown', { ...touch, clientX: 100, clientY: 300 });
  await pad.dispatchEvent('pointermove', { ...touch, clientX: 122, clientY: 322 });
  await pad.dispatchEvent('pointerup', { ...touch, clientX: 122, clientY: 322 });
  await expect.poll(() => grams(tv, 2)).toBe(9);

  // It fits everything it shows, and at the end keeps the total clear of the message.
  await expect(cy.getByText('Swipe fast!')).toBeInViewport({ ratio: 1 });
  await expect(cy.getByTestId('controller-total')).toBeInViewport({ ratio: 1 });
  await expect(cy.getByText('Finish!')).toBeVisible({ timeout: 25_000 });
  await expect(cy.getByText('Swipe fast!')).toBeHidden();
  await expectApart(cy.getByText('Finish!'), cy.getByTestId('controller-total'));

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 30_000 });
  await expect(tv.getByTestId('results')).toContainText('Ann');
});
