import { expect, test } from '@playwright/test';
import { chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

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
