import { expect, test, type Locator, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

/** Touches the left or right half of a phone's controller. */
async function press(phone: Page, side: 'left' | 'right') {
  const surface = phone.getByTestId('gesture');
  const box = (await surface.boundingBox())!;
  const at = { clientX: box.x + box.width * (side === 'left' ? 0.2 : 0.8), clientY: box.y + box.height / 2 };
  const pointer = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
  await surface.dispatchEvent('pointerdown', { ...pointer, ...at });
  await surface.dispatchEvent('pointerup', { ...pointer, ...at });
}

/** Any letter or digit: what a controller must not ask its player to read. */
const WORDS = /[\p{L}\p{N}]/u;
const laneVar = (el: Locator) => el.evaluate((node) => Number((node as HTMLElement).style.getPropertyValue('--lane')));
const padLane = async (phone: Page) => Number(await phone.getByTestId('ss-lane').getAttribute('data-lane'));

test('Star Scoop: each half of the phone steers its own ship, and scooping stars scores', async ({ browser }) => {
  test.setTimeout(90_000);
  const { tv, joinUrl } = await openTv(browser);
  // Motion access refused: the game is played by touch alone.
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  const remote = ann.getByTestId('gesture');
  await chooseGame(ann, 'Star Scoop');
  await gesture(remote);
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'star-scoop');
  await expect(tv.locator('.ss__ship')).toHaveCount(2);
  // Each pilot and each score is the character that player built on their phone.
  for (const spot of ['.ss__ship', '.ss__scores li']) {
    for (const [i, look] of looks.entries()) await expect(tv.locator(spot).nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  }
  for (const phone of [ann, bob]) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);

  const [annShip, bobShip] = [tv.locator('.ss__ship').nth(0), tv.locator('.ss__ship').nth(1)];
  const annStart = await padLane(ann);
  const bobStart = await padLane(bob);
  await press(ann, 'left');
  await press(bob, 'left');
  await press(bob, 'left');
  await expect.poll(() => laneVar(annShip)).toBe(annStart - 1);
  await expect.poll(() => laneVar(bobShip)).toBe(bobStart - 2);
  expect(await padLane(ann)).toBe(annStart - 1);

  // The arrow keys steer too.
  await ann.getByTestId('gesture').focus();
  await ann.keyboard.press('ArrowRight');
  await expect.poll(() => laneVar(annShip)).toBe(annStart);

  // Ann chases the lowest star on the TV; Bob stays parked.
  // The phone is played without looking: before lift off it has no countdown to read.
  const padText = () => ann.getByTestId('gesture').innerText();
  expect(await padText()).not.toMatch(WORDS);
  await expect(ann.getByTestId('gesture')).toHaveAttribute('data-state', 'playing', { timeout: 10_000 });
  expect(await padText()).not.toMatch(WORDS);
  await expect(async () => {
    const target = await tv.locator('.ss__drop:not(.ss__drop--rock):not(.ss__drop--caught)').first().evaluate(
      (node) => Number((node as HTMLElement).style.getPropertyValue('--lane')),
      undefined,
      { timeout: 500 },
    );
    const lane = await padLane(ann);
    if (target !== lane) await press(ann, target < lane ? 'left' : 'right');
    const score = Number(await tv.locator('.ss__scores li').first().locator('.ss__score').innerText());
    expect(score).toBeGreaterThanOrEqual(3);
  }).toPass({ timeout: 45_000, intervals: [60] });
  // The catch is on the TV alone: the phone shows no score, clock or message for it.
  expect(await padText()).not.toMatch(WORDS);
  // Each catch replaced the one before it: a ship never keeps more than its latest points and effect.
  expect(await annShip.locator('.ss__points').count()).toBeLessThanOrEqual(1);
  expect(await annShip.locator('.ss__fx').count()).toBeLessThanOrEqual(2);
  await expect(tv.locator('.ss__scores li').first()).toContainText('Ann');

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 60_000 });
});
