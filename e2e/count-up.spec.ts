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

test('Count Up: the leader stands short of the flag post, in full view', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);

  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 8_000 });
  for (let i = 0; i < 3; i++) await gesture(ann.getByTestId('gesture'));
  await gesture(bob.getByTestId('gesture'));

  const lane = tv.getByTestId('cu-racer').first();
  await expect(lane.locator('.cu__count')).toHaveText('3');
  await expect(lane.getByTestId('cu-flag')).toBeVisible();
  // The runner slides to where they stand: measure once they are there.
  const runner = lane.locator('.cu__runner');
  await runner.evaluate((el) => Promise.all(el.getAnimations().map((sliding) => sliding.finished)));
  const avatar = (await lane.locator('.cu__avatar').boundingBox())!;
  const post = (await lane.locator('.cu__decor[data-fixture="checkpoint"]').boundingBox())!;
  // The post is the middle of its fixture, as wide as a twentieth of it.
  expect(avatar.x + avatar.width).toBeLessThanOrEqual(post.x + post.width * 0.475);
});
