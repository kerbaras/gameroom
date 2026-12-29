import { expect, test, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

const surface = (phone: Page) => phone.getByTestId('gesture');
const isTurn = async (phone: Page) => (await surface(phone).getAttribute('data-state')) === 'turn';

test('Toybox Tussle: teams take turns dropping toys by swipe and tap, or drawing', async ({ browser }) => {
  test.setTimeout(90_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  const cy = await openPhone(browser, joinUrl, 'Cy', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob', 'Cy']);

  await chooseGame(ann, 'Toybox Tussle');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'toybox-tussle');
  for (const phone of [ann, bob, cy]) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);

  // Ann and Cy are Red Box, Bob is Blue Box. Ann opens.
  await expect(surface(ann)).toHaveAttribute('data-state', 'turn');
  await expect(surface(bob)).toHaveAttribute('data-state', 'wait');
  await expect(tv.locator('.tt-toy')).toHaveCount(0);

  // Swiping down moves the aim to another spot, and the TV follows it.
  const first = await ann.getByTestId('tt-pad-aim').getAttribute('data-node');
  await gesture(surface(ann), 'down');
  const aimed = await ann.getByTestId('tt-pad-aim').getAttribute('data-node');
  expect(aimed).not.toBe(first);
  await expect(tv.getByTestId('tt-cursor')).toHaveAttribute('data-node', aimed!);

  // A tap drops the picked toy there. A Duck brings a fresh toy with it.
  const duck = (await ann.locator('.tt-pad__card--pick').getAttribute('data-toy')) === '2';
  await gesture(surface(ann));
  await expect(tv.locator(`.tt__node[data-node="${aimed}"] .tt-toy--0`)).toBeVisible();
  await expect(ann.getByTestId('tt-pad-card')).toHaveCount(duck ? 3 : 2);

  // A waiting player's taps do nothing; the turn went to the other team (or stayed with Ann after a Rabbit).
  if (await isTurn(bob)) {
    await gesture(surface(ann));
    await expect(tv.locator('.tt-toy')).toHaveCount(1);
    // Bob draws with the one button instead.
    await bob.getByTestId('tt-pad-draw').click();
    await expect(bob.getByTestId('tt-pad-card')).toHaveCount(5);
    await expect(tv.getByTestId('tt-news')).toContainText('Bob drew toys');
    await expect(surface(cy)).toHaveAttribute('data-state', 'turn');
  }

  // The arrow keys and Enter work too.
  const mover = (await isTurn(ann)) ? ann : cy;
  const toys = await tv.locator('.tt-toy--0').count();
  await surface(mover).focus();
  await mover.keyboard.press('ArrowRight');
  await mover.keyboard.press('Enter');
  await expect(tv.locator('.tt-toy--0')).toHaveCount(toys + 1);
});
