import { expect, type Locator } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

const tileOf = async (skater: Locator) => [Number(await skater.getAttribute('data-x')), Number(await skater.getAttribute('data-y'))];

test('Thin Ice: swipes hop, a tap stomps, standing still sinks, and three rounds reach the results', async ({ browser }) => {
  test.setTimeout(120_000);
  const { tv, joinUrl } = await openTv(browser);
  // Motion access refused: the game is played by touch alone.
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'Thin Ice');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'thin-ice');
  const skaters = tv.getByTestId('ti-skater');
  await expect(skaters).toHaveCount(2);
  for (const [i, look] of looks.entries()) {
    await expect(skaters.nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  }
  for (const phone of [ann, bob]) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);

  const pad = ann.getByTestId('gesture');
  // A swipe and a tap share the whole phone.
  await expect(pad).toHaveCount(1);
  await expect(pad).toHaveAccessibleName('Swipe to hop. Tap to stomp');
  // The countdown is the TV's alone.
  await expect(ann.getByTestId('controller-big')).toHaveCount(0);
  await expect(tv.getByTestId('ti-banner')).toHaveText('Go!', { timeout: 10_000 });
  const [x, y] = await tileOf(skaters.first());
  await gesture(pad, 'left');
  await expect.poll(() => tileOf(skaters.first())).toEqual([x! - 1, y]);
  // The arrow keys hop too.
  await pad.focus();
  await ann.keyboard.press('ArrowRight');
  await expect.poll(() => tileOf(skaters.first())).toEqual([x, y]);
  // The bar is full while a stomp is ready.
  const full = () => ann.getByTestId('controller-fill').evaluate((bar) => bar.firstElementChild!.clientWidth === bar.clientWidth);
  expect(await full()).toBe(true);
  await gesture(pad);
  await expect.poll(full).toBe(false);

  // Bob never moves, so the ice under him goes first. Ann keeps to ice nobody has cracked, which holds however slowly
  // she hops: the tile to her left, stepped on once and stomped beside, would break under her 900 ms after she landed.
  // Bob is only shown in the water until the next round, so watch for it while she moves, not after.
  const sinks = (async () => {
    await expect(skaters.nth(1)).toHaveAttribute('data-wet', 'true', { timeout: 15_000 });
    // That ends the round, and how it ended is on the TV alone.
    await expect(bob.getByTestId('controller-big')).toHaveCount(0);
  })();
  const moves = (async () => {
    for (const dir of ['down', 'left', 'left', 'left', 'up', 'up', 'right', 'right'] as const) {
      await gesture(pad, dir);
      await ann.waitForTimeout(700);
    }
  })();
  await Promise.all([sinks, moves]);
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 90_000 });
});

test('Thin Ice with a full room: every score pill shows its whole name, and the countdown stays clear of the pills', async ({ browser }) => {
  test.setTimeout(90_000);
  // Long names, and twelve of the widest letters: the longest name the join form takes.
  const names = ['Maximiliano', 'Guillermina', 'WWWWWWWWWWWW', 'Christopher', 'Bartholomew', 'Ana Sofia', 'Bob', 'Q'];
  const { tv, joinUrl } = await openTv(browser);
  const first = await openPhone(browser, joinUrl, names[0]!, undefined, true);
  for (const name of names.slice(1)) await openPhone(browser, joinUrl, name, undefined, true);
  await expectSeats(tv, names);
  await chooseGame(first, 'Thin Ice');
  await gesture(first.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'thin-ice');

  const shown = tv.locator('[data-testid="ti-name"]');
  await expect(shown).toHaveText(names);
  const cut = await shown.evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth || el.clientWidth === 0).map((el) => el.textContent));
  expect(cut).toEqual([]);
  const pills = await tv.getByTestId('ti-skater').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map(({ left, right, bottom }) => ({ left, right, bottom })));
  expect(pills[0]!.left).toBeGreaterThanOrEqual(0);
  expect(pills[7]!.right).toBeLessThanOrEqual(1280);
  const banner = await tv.getByTestId('ti-banner').boundingBox();
  expect(banner!.y).toBeGreaterThanOrEqual(Math.max(...pills.map((pill) => pill.bottom)));
});
