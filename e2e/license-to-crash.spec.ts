import { expect, type Locator } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

const pointer = { pointerType: 'touch', isPrimary: true, bubbles: true };

/** Puts a finger down on a control and leaves it there. */
async function hold(control: Locator, across = 0.5, pointerId = 1) {
  const box = (await control.boundingBox())!;
  await control.dispatchEvent('pointerdown', { ...pointer, pointerId, clientX: box.x + box.width * across, clientY: box.y + box.height / 2 });
}
const lift = (control: Locator, pointerId = 1) => control.dispatchEvent('pointerup', { ...pointer, pointerId });

const carVar = (car: Locator, name: string) => car.evaluate((node, prop) => parseFloat((node as HTMLElement).style.getPropertyValue(prop)), name);

test('License to Crash: two share a car, one steers and one has the pedals, and the race ends in results', async ({ browser }) => {
  test.setTimeout(240_000);
  const { tv, joinUrl } = await openTv(browser);
  // Motion access refused: the game is played by touch alone.
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  const cy = await openPhone(browser, joinUrl, 'Cy', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob', 'Cy']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'License to Crash');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'license-to-crash');

  // Ann and Bob share the first car; Cy, the odd one out, drives the second alone.
  const cars = tv.getByTestId('ltc-car');
  await expect(cars).toHaveCount(2);
  const riders = (car: number) => cars.nth(car).locator('.ltc__rider .avatar');
  await expect(riders(0)).toHaveCount(2);
  await expect(riders(1)).toHaveCount(1);
  // Everyone in a car is the character they built on their phone.
  await expect(riders(0).nth(0)).toHaveAttribute('data-avatar', looks[0]!);
  await expect(riders(0).nth(1)).toHaveAttribute('data-avatar', looks[1]!);
  await expect(riders(1)).toHaveAttribute('data-avatar', looks[2]!);

  const wheel = ann.getByLabel('Hold a side to steer');
  const [brake, gas] = [bob.getByLabel('Brake'), bob.getByLabel('Gas')];
  await expect(wheel).toBeVisible();
  await expect(brake).toBeVisible();
  await expect(gas).toBeVisible();
  await expect(cy.getByLabel('Hold a side to steer')).toBeVisible();
  // Nobody has the controls of a seat they are not in.
  await expect(ann.getByTestId('gesture')).toHaveCount(1);
  await expect(bob.getByTestId('gesture')).toHaveCount(2);
  for (const phone of [ann, bob, cy]) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);

  await expect(bob.getByTestId('controller-big')).toHaveText('Lap 1/3', { timeout: 10_000 });
  await expect(bob.getByText('Your mate steers. Shout!')).toBeVisible();
  const car = cars.first();
  const grid = await carVar(car, '--x');
  expect(await carVar(car, '--a')).toBe(0);

  // The wheel alone goes nowhere: the car needs Bob's foot.
  await hold(wheel, 0.85);
  await expect(wheel).toHaveAttribute('data-state', 'right');
  await tv.waitForTimeout(400);
  expect(await carVar(car, '--x')).toBe(grid);

  // Bob's gas moves it, and Ann's wheel, still held, turns it.
  await hold(gas);
  await expect.poll(() => carVar(car, '--x')).toBeGreaterThan(grid + 1);
  await expect.poll(() => carVar(car, '--a')).toBeGreaterThan(0.3);
  await lift(wheel);
  await expect(wheel).toHaveAttribute('data-state', 'centre');
  // An arrow key steers for as long as it is down.
  await wheel.focus();
  await ann.keyboard.down('ArrowRight');
  await expect(wheel).toHaveAttribute('data-state', 'right');
  await ann.keyboard.up('ArrowRight');
  await expect(wheel).toHaveAttribute('data-state', 'centre');
  // A second thumb takes over from the first without a gap.
  await hold(wheel, 0.15, 1);
  await hold(wheel, 0.85, 2);
  await expect(wheel).toHaveAttribute('data-state', 'right');
  await lift(wheel, 2);
  await expect(wheel).toHaveAttribute('data-state', 'left');
  await lift(wheel, 1);
  await lift(gas);

  // Cy's car has rolled off on its own throttle.
  expect(await carVar(cars.nth(1), '--x')).not.toBe(grid);

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 150_000 });
});
