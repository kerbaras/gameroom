import { expect, test, type Locator, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

const POINTER = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };

/** Puts a thumb down on one half of the phone, which steers that way until it lifts. */
async function hold(phone: Page, side: 'left' | 'right') {
  const surface = phone.getByTestId('gesture');
  const box = (await surface.boundingBox())!;
  await surface.dispatchEvent('pointerdown', { ...POINTER, clientX: box.x + box.width * (side === 'left' ? 0.25 : 0.75), clientY: box.y + box.height / 2 });
}
const lift = (phone: Page) => phone.getByTestId('gesture').dispatchEvent('pointerup', POINTER);

/** Where something in the field is across it, in the art pixels the game measures in. */
const xOf = (el: Locator) => el.evaluate((node) => Number((node as HTMLElement).style.getPropertyValue('--x')));

test('Star Scoop: holding a side flies the ship smoothly, and touching a star scoops it', async ({ browser }) => {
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
  // One touch area says how to steer; the countdown, the score and the clock are the TV's.
  await expect(ann.getByTestId('gesture')).toContainText('Hold a side to steer');
  await expect(ann.getByTestId('controller-big')).toHaveCount(0);
  await expect(tv.locator('.ss__count')).toBeHidden({ timeout: 10_000 });

  const [annShip, bobShip] = [tv.locator('.ss__ship').nth(0), tv.locator('.ss__ship').nth(1)];
  const bobStart = await xOf(bobShip);

  // A held side moves the ship a little each time it is drawn, not a column at a time.
  // Ann starts a quarter of the way across, with room to her right.
  await hold(ann, 'right');
  const seen = await annShip.evaluate(
    (node) =>
      new Promise<number[]>((resolve) => {
        const x = () => Number((node as HTMLElement).style.getPropertyValue('--x'));
        const xs = [x()];
        const done = () => {
          watch.disconnect();
          resolve(xs);
        };
        // Until it has flown a column and a half, however long a busy machine takes to draw that.
        const watch = new MutationObserver(() => {
          if (x() !== xs.at(-1)) xs.push(x());
          if (x() - xs[0]! > 150) done();
        });
        watch.observe(node, { attributes: true, attributeFilter: ['style'] });
        setTimeout(done, 5_000);
      }),
  );
  await lift(ann);
  const steps = seen.slice(1).map((x, i) => x - seen[i]!);
  expect(seen.at(-1)! - seen[0]!).toBeGreaterThan(150);
  // However late a frame is on a busy machine, the ship is never drawn a column further on at once: 38.4 px is the most
  // one frame shows, and only a picture more than 200 px behind its ship is let past that.
  expect(Math.max(...steps)).toBeLessThan(40);
  expect(steps.length).toBeGreaterThanOrEqual(5);
  expect(Math.min(...steps)).toBeGreaterThan(0);
  // Lifted, it stays where it stopped.
  const stopped = await xOf(annShip);
  await tv.waitForTimeout(300);
  expect(Math.abs((await xOf(annShip)) - stopped)).toBeLessThan(30);

  // The keyboard steers too, for as long as an arrow is down.
  await ann.getByTestId('gesture').focus();
  await ann.keyboard.down('ArrowRight');
  await expect.poll(() => xOf(annShip)).toBeGreaterThan(stopped + 60);
  await ann.keyboard.up('ArrowRight');

  // Ann chases the lowest star on the TV; Bob stays parked.
  let held: 'left' | 'right' | null = null;
  await expect(async () => {
    const target = await xOf(tv.locator('.ss__drop:not(.ss__drop--rock)').first());
    const x = await xOf(annShip);
    const want = Math.abs(target - x) < 25 ? null : target < x ? 'left' : 'right';
    if (want !== held) {
      if (held) await lift(ann);
      if (want) await hold(ann, want);
      held = want;
    }
    const score = Number(await tv.locator('.ss__scores li').first().locator('.ss__score').innerText());
    expect(score).toBeGreaterThanOrEqual(3);
  }).toPass({ timeout: 45_000, intervals: [30] });
  if (held) await lift(ann);
  await expect(tv.locator('.ss__scores li').first()).toContainText('Ann');
  expect(await xOf(bobShip)).toBe(bobStart);

  // What is caught is taken off the screen at the touch: its effect plays there, above the ground, and no drop is left faded behind.
  await expect(tv.locator('.ss__drop--caught')).toHaveCount(0);

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 60_000 });
});

test('a steer counts from when the thumb landed, not from when a busy phone got to it', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  // A reload before the join is out would lose it, and Bob would be the host.
  await expectSeats(tv, ['Ann']);
  await ann.addInitScript(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      const at = /"control":"steer".*?"at":(\d+)/.exec(String(data));
      if (at) (window as unknown as { sentAt: number[] }).sentAt.push(Number(at[1]));
      return send.call(this, data);
    };
    (window as unknown as { sentAt: number[] }).sentAt = [];
  });
  await ann.reload();
  await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await chooseGame(ann, 'Star Scoop');
  await gesture(ann.getByTestId('gesture'));
  await expect(ann.getByTestId('gesture')).toContainText('Hold a side to steer');
  const [onTime, late] = await ann.getByTestId('gesture').first().evaluate((surface) => {
    const touch = (busyMs: number) => {
      const event = (type: string) => new PointerEvent(type, { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true });
      const down = event('pointerdown');
      const from = performance.now();
      while (performance.now() - from < busyMs);
      const handled = Date.now();
      surface.dispatchEvent(down);
      surface.dispatchEvent(event('pointerup'));
      // The press, not the release after it.
      return (window as unknown as { sentAt: number[] }).sentAt.at(-2)! - handled;
    };
    return [touch(0), touch(400)];
  });
  expect(onTime! - late!).toBeGreaterThan(300);
});
