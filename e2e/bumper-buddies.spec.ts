import { expect, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

const pointer = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };

/** Holds a finger on the phone for `ms`, then lifts it. */
async function ram(phone: Page, ms: number) {
  const surface = phone.getByTestId('gesture');
  const box = (await surface.boundingBox())!;
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  await surface.dispatchEvent('pointerdown', { ...pointer, ...at });
  await phone.waitForTimeout(ms);
  await surface.dispatchEvent('pointerup', { ...pointer, ...at });
}

/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png` });
};
const FLOATS = ['Float', 'Ice Floe', 'Donut'];

for (const [ups, level] of FLOATS.entries()) test(`Bumper Buddies on the ${level}: holding charges, letting go launches, and the game plays to results`, async ({ browser }) => {
  test.setTimeout(240_000);
  const { tv, joinUrl } = await openTv(browser);
  // Motion access refused: the game is played by touch alone.
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'Bumper Buddies');
  await expect(tv.locator('.home__tile--focus [data-testid="home-level"]')).toHaveText(FLOATS);
  for (let i = 0; i < ups; i++) await gesture(ann.getByTestId('gesture'), 'up');
  await expect(tv.locator('.home__tile--focus [data-testid="home-level"][aria-current="true"]')).toHaveText(level);
  await shot(tv, `${ups + 1}-picked`);
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('launch-level')).toHaveText(level);
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'bumper-buddies');
  await expect(tv.getByTestId('bump')).toHaveAttribute('data-float', FLOATS[ups]!.toLowerCase().replace(' ', '-'));
  const buddies = tv.getByTestId('bump-buddy');
  await expect(buddies).toHaveCount(2);
  // Each score chip is the character that player built on their phone.
  for (const [i, look] of looks.entries()) await expect(buddies.nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  for (const phone of [ann, bob]) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);

  const spot = async (i: number) => {
    const at = await buddies.nth(i).evaluate((el) => [Number(el.getAttribute('data-x')), Number(el.getAttribute('data-y'))]);
    return at as [number, number];
  };
  await expect(tv.getByTestId('bump')).toHaveAttribute('data-phase', 'play', { timeout: 10_000 });
  await shot(tv, `${ups + 1}-play`);
  const annFrom = await spot(0);
  await ann.getByTestId('gesture').dispatchEvent('pointerdown', pointer);
  await expect(ann.getByTestId('controller-fill').locator('span')).toHaveAttribute('style', /width: ?100%/, { timeout: 5_000 });
  await ann.getByTestId('gesture').dispatchEvent('pointerup', pointer);
  // Ann shot off.
  await expect.poll(async () => Math.hypot((await spot(0))[0] - annFrom[0], (await spot(0))[1] - annFrom[1])).toBeGreaterThan(0.2);

  // Ann keeps ramming; Bob stays parked until the float shrinks from under him.
  for (let round = 1; round <= 3; round++) {
    await expect(tv.getByTestId('bump')).toHaveAttribute('data-round', String(round), { timeout: 20_000 });
    await expect(async () => {
      if ((await ann.getByTestId('gesture').getAttribute('aria-disabled')) === null) await ram(ann, 300);
      await expect(tv.getByTestId('bump')).toHaveAttribute('data-phase', 'over', { timeout: 200 });
    }).toPass({ timeout: 70_000, intervals: [400] });
    await expect(tv.getByTestId('bump-banner')).toContainText(/wins|tie/);
  }
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 15_000 });
});

test('a short hold stays short when a busy phone gets to the press and the lift together', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  // A reload before the join is out would lose it, and Bob would be the host.
  await expectSeats(tv, ['Ann']);
  await ann.addInitScript(() => {
    const sent: { down: boolean; at: number }[] = ((window as unknown as { sent: unknown[] }).sent = []);
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      const input = /"control":"charge","value":(true|false),"at":(\d+)/.exec(String(data));
      if (input) sent.push({ down: input[1] === 'true', at: Number(input[2]) });
      return send.call(this, data);
    };
  });
  await ann.reload();
  await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await chooseGame(ann, 'Bumper Buddies');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('bump')).toHaveAttribute('data-phase', 'play', { timeout: 10_000 });
  const heldMs = await ann.getByTestId('gesture').evaluate((surface) => {
    const event = (type: string) => new PointerEvent(type, { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true });
    const busy = (ms: number) => {
      const from = performance.now();
      while (performance.now() - from < ms);
    };
    const down = event('pointerdown');
    busy(100);
    const up = event('pointerup');
    busy(500);
    surface.dispatchEvent(down);
    surface.dispatchEvent(up);
    const [lift, press] = (window as unknown as { sent: { down: boolean; at: number }[] }).sent.slice(-2).reverse();
    if (!press!.down || lift!.down) throw new Error('expected a press, then a lift');
    return lift!.at - press!.at;
  });
  expect(heldMs).toBeGreaterThan(80);
  expect(heldMs).toBeLessThan(300);
});

test('a charge held too long goes by itself, and the phone starts over with the thumb still down', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);
  await chooseGame(ann, 'Bumper Buddies');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('bump')).toHaveAttribute('data-phase', 'play', { timeout: 10_000 });
  const pad = ann.getByTestId('gesture');
  await pad.dispatchEvent('pointerdown', pointer);
  await expect(pad).toHaveAttribute('data-state', 'on');
  await expect(pad).toHaveText('');
  // Read on every frame: the ram may send her off the float, which ends the round.
  await ann.waitForFunction(() => {
    const pad = document.querySelector('[data-testid="gesture"]')!;
    return pad.getAttribute('data-state') === 'off' && pad.querySelector<HTMLElement>('.controller__fill')?.style.width === '0%';
  }, undefined, { timeout: 5_000 });
});
