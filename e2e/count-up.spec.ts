import { expect, test, type Page } from '@playwright/test';
import { chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

/** Taps the phone every `everyMs` for as long as its surface takes touches, and returns how many taps that was. */
const tapUntilOff = (phone: Page, everyMs: number) =>
  phone.getByTestId('gesture').evaluate(async (el, every) => {
    const touch = (type: string) =>
      el.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 195, clientY: 500 }));
    let taps = 0;
    while (el.isConnected && el.getAttribute('aria-disabled') !== 'true') {
      touch('pointerdown');
      touch('pointerup');
      taps++;
      await new Promise((done) => setTimeout(done, every));
    }
    return taps;
  }, everyMs);

test('Count Up: every tap made while the phone takes touches is in the results, none twice', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  await expect(ann.getByRole('button', { name: 'Tap anywhere, fast' })).toBeEnabled({ timeout: 10_000 });

  // Right up to the finish, so the last taps are still on the phone when play ends.
  const [annTaps, bobTaps] = await Promise.all([tapUntilOff(ann, 40), tapUntilOff(bob, 90)]);
  expect(annTaps).toBeGreaterThan(bobTaps);

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 25_000 });
  await expect(tv.locator('.results__name')).toHaveText(['Ann', 'Bob']);
  await expect(tv.locator('.results__score')).toHaveText([String(annTaps), String(bobTaps)]);
});
