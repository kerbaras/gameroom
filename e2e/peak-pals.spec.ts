import { expect, test, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

const POINTER = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };

/** Puts a thumb on the left or right half of the walking surface, and leaves it there. */
async function hold(phone: Page, side: 'left' | 'right') {
  const surface = phone.getByTestId('gesture');
  const box = (await surface.boundingBox())!;
  await surface.dispatchEvent('pointerdown', {
    ...POINTER,
    clientX: box.x + box.width * (side === 'left' ? 0.25 : 0.75),
    clientY: box.y + box.height / 2,
  });
}
const lift = (phone: Page) => phone.getByTestId('gesture').dispatchEvent('pointerup', POINTER);
const jump = (phone: Page) => phone.getByRole('button', { name: 'Jump', exact: true }).dispatchEvent('pointerdown', POINTER);

/** Where a player is on the TV, in tiles: `x` is their middle and `y` their feet. */
const where = (tv: Page, i: number) =>
  tv.getByTestId('pp-pal').nth(i).evaluate((node) => {
    const style = (node as HTMLElement).style;
    return { x: Number(style.getPropertyValue('--x')), y: Number(style.getPropertyValue('--y')) };
  });

/** Walks right until the TV shows the player at `x`. */
async function walkTo(tv: Page, phone: Page, i: number, x: number) {
  await hold(phone, 'right');
  await expect.poll(async () => (await where(tv, i)).x, { intervals: [30] }).toBeGreaterThanOrEqual(x);
  await lift(phone);
}

test('Peak Pals: one player stands on the other to reach the key, and both go through the door', async ({ browser }, testInfo) => {
  test.setTimeout(90_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);
  const shot = (name: string) => tv.screenshot({ path: testInfo.outputPath(`${name}.png`) });
  const seated = await tv.getByTestId('seat').locator('.avatar').evaluateAll((seats) => seats.map((seat) => seat.getAttribute('data-avatar')));

  await chooseGame(ann, 'Peak Pals');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'peak-pals');
  await expect(tv.getByTestId('pp-pal')).toHaveCount(2);
  // Each player is the character they were seated as in the lobby.
  expect(seated[0]).not.toBe(seated[1]);
  for (const i of [0, 1]) await expect(tv.getByTestId('pp-pal').nth(i).locator('.avatar')).toHaveAttribute('data-avatar', seated[i]!);
  for (const phone of [ann, bob]) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);
  const ground = (await where(tv, 0)).y;
  await shot('1-start');

  // The arrow keys walk while they are held.
  const bobStart = (await where(tv, 1)).x;
  await bob.getByTestId('gesture').focus();
  await bob.keyboard.down('ArrowRight');
  await expect.poll(async () => (await where(tv, 1)).x).toBeGreaterThan(bobStart + 0.5);
  await bob.keyboard.up('ArrowRight');

  // Bob stops short of the ledge. Alone, Ann cannot jump high enough to get on it.
  await walkTo(tv, bob, 1, 8);
  await walkTo(tv, ann, 0, (await where(tv, 1)).x - 1.2);

  // Ann hops onto Bob's head...
  await jump(ann);
  await hold(ann, 'right');
  await expect.poll(async () => (await where(tv, 0)).x, { intervals: [30] }).toBeGreaterThan((await where(tv, 1)).x - 0.5);
  await lift(ann);
  await expect.poll(async () => (await where(tv, 0)).y).toBeCloseTo(ground - 0.9, 1);
  await shot('2-stacked');

  // ...and from there she reaches the ledge, where the key is.
  await jump(ann);
  await ann.waitForTimeout(250);
  await hold(ann, 'right');
  await expect(ann.getByTestId('pp-status')).toContainText('You have the key', { timeout: 10_000 });
  await expect(bob.getByTestId('pp-status')).toContainText('A friend has the key');
  await shot('3-key');
  await ann.screenshot({ path: testInfo.outputPath('phone-key.png') });
  await bob.screenshot({ path: testInfo.outputPath('phone-waiting.png') });

  // The key opens the door, and the level ends when both are through it.
  await expect(tv.getByTestId('pp-door')).toHaveAttribute('data-open', 'true', { timeout: 15_000 });
  await expect(ann.getByTestId('pp-status')).toContainText('You made it');
  await lift(ann);
  await expect(tv.getByTestId('pp-clear')).toHaveCount(0);
  await shot('4-door-open');
  await hold(bob, 'right');
  await expect(tv.getByTestId('pp-clear')).toBeVisible({ timeout: 15_000 });
  await lift(bob);
  await shot('5-cleared');

  await expect(tv.getByTestId('pp-world')).toHaveAttribute('data-level', '1', { timeout: 10_000 });
  await expect(tv.getByTestId('pp-pal')).toHaveCount(2);
  await shot('6-level-2');
});
