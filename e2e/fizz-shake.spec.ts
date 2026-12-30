import { expect, test, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

/** Feeds the phone `readings` motion readings, each `swing` m/s² from the last: one jolt fewer than readings. */
const shake = (phone: Page, readings: number, swing: number) =>
  phone.evaluate(
    async ([n, by]) => {
      for (let i = 0; i < n!; i++) {
        const event = new Event('devicemotion');
        Object.assign(event, { accelerationIncludingGravity: { x: i % 2 ? by! / 2 : -by! / 2, y: 0, z: 9.8 } });
        window.dispatchEvent(event);
        await new Promise((done) => setTimeout(done, 100));
      }
    },
    [readings, swing],
  );

const seatNumber = (tv: Page, seat: number, what: 'pops' | 'fizz') =>
  tv.getByTestId('fz-seat').nth(seat).getAttribute(`data-${what}`).then(Number);

test('Fizz Shake: hard shakes pop bottles, and a phone without motion pops them by swiping', async ({ browser }) => {
  test.setTimeout(90_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  // Cy refused motion access.
  const cy = await openPhone(browser, joinUrl, 'Cy', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob', 'Cy']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((all) => all.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'Fizz Shake');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'fizz-shake');
  await expect(tv.getByTestId('fz-seat')).toHaveCount(3);
  // Each player shakes as the character they built, in seat order.
  for (const [seat, look] of looks.entries()) {
    await expect(tv.getByTestId('fz-seat').nth(seat).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  }

  // A screen reader names the button after the way each phone can play: the phone shows the cue alone.
  await expect(ann.getByTestId('gesture')).not.toHaveAttribute('aria-disabled', 'true', { timeout: 8_000 });
  await expect(ann.getByTestId('gesture')).toHaveAccessibleName('Shake!');
  await expect(cy.getByTestId('gesture')).toHaveAccessibleName('Swipe fast!');
  await expect(cy.getByTestId('gesture')).toHaveText('');
  // The host's End game is the only button on any phone.
  expect(await buttonCount(ann)).toBeLessThanOrEqual(1);
  for (const phone of [bob, cy]) expect(await buttonCount(phone)).toBe(0);

  // The same 27 jolts: Ann's are three times as hard as Bob's and pop two bottles. Cy's phone feels them and counts none.
  await Promise.all([shake(ann, 28, 30), shake(bob, 28, 10), shake(cy, 28, 30)]);
  await expect.poll(() => seatNumber(tv, 0, 'fizz')).toBe(81);
  expect(await seatNumber(tv, 0, 'pops')).toBe(2);
  await expect.poll(() => seatNumber(tv, 1, 'fizz')).toBe(27);
  expect(await seatNumber(tv, 1, 'pops')).toBe(0);
  expect(await seatNumber(tv, 2, 'fizz')).toBe(0);
  await expect(ann.getByTestId('controller-bar')).toHaveAttribute('data-filled', '2');
  await expect(tv.getByTestId('fz-seat').nth(0).locator('.fz__crown')).toHaveAttribute('data-on', 'true');

  // A swipe is a press and a stroke, two fizz; a tap is one. Twenty swipes fill Cy's first bottle.
  const pad = cy.getByTestId('gesture');
  for (let i = 0; i < 19; i++) await gesture(pad, i % 2 ? 'down' : 'up');
  await expect.poll(() => seatNumber(tv, 2, 'fizz')).toBe(38);
  await expect(cy.getByTestId('controller-bar')).toHaveAttribute('data-filled', '0');
  await expect(cy.getByTestId('controller-bar')).toHaveAttribute('data-percent', '95');
  await gesture(pad, 'diagonal');
  await expect.poll(() => seatNumber(tv, 2, 'pops')).toBe(1);
  await expect(cy.getByTestId('controller-bar')).toHaveAttribute('data-filled', '1');
  await expect(cy.getByTestId('controller-bar')).toHaveAttribute('data-percent', '0');
  await gesture(pad);
  await expect.poll(() => seatNumber(tv, 2, 'fizz')).toBe(41);

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 40_000 });
  await expect(tv.getByTestId('results')).toContainText('Ann');
});
