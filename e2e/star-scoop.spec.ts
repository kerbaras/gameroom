import { expect, test, type Locator, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

/** The left and right halves of a phone, each a control of its own. */
const press = (phone: Page, side: 'left' | 'right') => gesture(phone.getByTestId('gesture').nth(side === 'left' ? 0 : 1));

const laneOf = (el: Locator) => el.evaluate((node) => Number((node as HTMLElement).style.getPropertyValue('--lane')));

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
  const annStart = await laneOf(annShip);
  const bobStart = await laneOf(bobShip);
  await press(ann, 'left');
  await press(bob, 'left');
  await press(bob, 'left');
  await expect.poll(() => laneOf(annShip)).toBe(annStart - 1);
  await expect.poll(() => laneOf(bobShip)).toBe(bobStart - 2);

  // The keyboard steers too.
  await ann.getByTestId('gesture').nth(1).focus();
  await ann.keyboard.press('Enter');
  await expect.poll(() => laneOf(annShip)).toBe(annStart);
  await ann.keyboard.press('ArrowLeft');
  await expect.poll(() => laneOf(annShip)).toBe(annStart - 1);
  await ann.keyboard.press('ArrowRight');
  await expect.poll(() => laneOf(annShip)).toBe(annStart);

  // The phone says which side is which; the countdown, the score and the clock are the TV's.
  await expect(ann.getByTestId('gesture')).toHaveText(['Left', 'Right']);
  await expect(ann.getByTestId('controller-big')).toHaveCount(0);
  await expect(tv.locator('.ss__count')).toBeHidden({ timeout: 10_000 });

  // Ann chases the lowest star on the TV; Bob stays parked.
  await expect(async () => {
    const target = await tv.locator('.ss__drop:not(.ss__drop--rock):not(.ss__drop--caught)').first().evaluate(
      (node) => Number((node as HTMLElement).style.getPropertyValue('--lane')),
      undefined,
      { timeout: 500 },
    );
    const lane = await laneOf(annShip);
    if (target !== lane) await press(ann, target < lane ? 'left' : 'right');
    const score = Number(await tv.locator('.ss__scores li').first().locator('.ss__score').innerText());
    expect(score).toBeGreaterThanOrEqual(3);
  }).toPass({ timeout: 45_000, intervals: [60] });
  // Each catch replaced the one before it: a ship never keeps more than its latest points and effect.
  expect(await annShip.locator('.ss__points').count()).toBeLessThanOrEqual(1);
  expect(await annShip.locator('.ss__fx').count()).toBeLessThanOrEqual(2);
  await expect(tv.locator('.ss__scores li').first()).toContainText('Ann');

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 60_000 });
});

test('a tap counts from when the thumb landed, not from when a busy phone got to it', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  // A reload before the join is out would lose it, and Bob would be the host.
  await expectSeats(tv, ['Ann']);
  await ann.addInitScript(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      const at = /"control":"left".*?"at":(\d+)/.exec(String(data));
      if (at) (window as unknown as { sentAt: number[] }).sentAt.push(Number(at[1]));
      return send.call(this, data);
    };
    (window as unknown as { sentAt: number[] }).sentAt = [];
  });
  await ann.reload();
  await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await chooseGame(ann, 'Star Scoop');
  await gesture(ann.getByTestId('gesture'));
  await expect(ann.getByTestId('gesture')).toHaveCount(2);
  const [onTime, late] = await ann.getByTestId('gesture').first().evaluate((surface) => {
    const touch = (busyMs: number) => {
      const event = (type: string) => new PointerEvent(type, { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true });
      const down = event('pointerdown');
      const from = performance.now();
      while (performance.now() - from < busyMs);
      const handled = Date.now();
      surface.dispatchEvent(down);
      surface.dispatchEvent(event('pointerup'));
      return (window as unknown as { sentAt: number[] }).sentAt.at(-1)! - handled;
    };
    return [touch(0), touch(400)];
  });
  expect(onTime! - late!).toBeGreaterThan(300);
});
