import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { chooseGame, endGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

/**
 * Taps the phone every `everyMs`, on the phone's own timer so the beat does not wait on the test runner: `times` taps,
 * or for as long as its surface takes touches. Returns how many taps that was.
 */
const tapEvery = (phone: Page, everyMs: number, times = Infinity) =>
  phone.getByTestId('gesture').evaluate(
    async (el, [every, most]) => {
      const touch = (type: string) =>
        el.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 195, clientY: 500 }));
      let taps = 0;
      // `most` is null for no limit: Infinity does not cross into the page.
      while (taps < (most ?? Infinity) && el.isConnected && el.getAttribute('aria-disabled') !== 'true') {
        touch('pointerdown');
        touch('pointerup');
        taps++;
        await new Promise((done) => setTimeout(done, every));
      }
      return taps;
    },
    [everyMs, Number.isFinite(times) ? times : null] as const,
  );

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
  const [annTaps, bobTaps] = await Promise.all([tapEvery(ann, 40), tapEvery(bob, 90)]);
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

/** A room of Ann and Bob, in play: the TV and both phones. */
async function race(browser: Browser, names: [string, string] = ['Ann', 'Bob']) {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, names[0]);
  const bob = await openPhone(browser, joinUrl, names[1]);
  await expectSeats(tv, names);
  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  return { tv, ann, bob };
}

/** Where a lane's runner stands along its course, 0 at the start and 1 at the post, once it has stopped sliding. */
const standsAt = (lane: Locator) =>
  lane.locator('.cu__runner').evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((sliding) => sliding.finished));
    const course = el.parentElement!.getBoundingClientRect();
    const runner = el.getBoundingClientRect();
    return (runner.x + runner.width / 2 - course.x) / course.width;
  });

test('Count Up: a runner covers ground tap by tap and never slides back', async ({ browser }) => {
  const { tv, ann, bob } = await race(browser);
  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 8_000 });
  const [annLane, bobLane] = [tv.getByTestId('cu-racer').nth(0), tv.getByTestId('cu-racer').nth(1)];

  // The first tap of the round is one step, not the whole track.
  await gesture(bob.getByTestId('gesture'));
  await expect(bobLane.locator('.cu__count')).toHaveText('1');
  expect(await standsAt(bobLane)).toBeLessThan(0.05);

  for (let i = 0; i < 4; i++) await gesture(bob.getByTestId('gesture'));
  await expect(bobLane.locator('.cu__count')).toHaveText('5');
  const before = await standsAt(bobLane);
  expect(before).toBeGreaterThan(0);

  // Ann pulls far ahead: Bob keeps the ground he made.
  for (let i = 0; i < 30; i++) await gesture(ann.getByTestId('gesture'));
  await expect(annLane.locator('.cu__count')).toHaveText('30');
  expect(await standsAt(bobLane)).toBeCloseTo(before, 3);
  expect(await standsAt(annLane)).toBeGreaterThan(before);
  await expect(annLane.getByTestId('cu-flag')).toBeVisible();
});

test('Count Up: a slow, steady tapper keeps running, and nobody runs after the TV reloads', async ({ browser }) => {
  const { tv, bob } = await race(browser);
  await expect(tv.getByText(/^Tap!/)).toBeVisible({ timeout: 8_000 });
  const bobLane = tv.getByTestId('cu-racer').nth(1);
  await gesture(bob.getByTestId('gesture'));
  await expect(bobLane).toHaveAttribute('data-running', 'true');

  // Two taps a second for three seconds, watched on every frame of the TV.
  const stops = bobLane.evaluate(async (lane) => {
    let stopped = 0;
    for (const until = performance.now() + 3_000; performance.now() < until; await new Promise(requestAnimationFrame))
      if (lane.getAttribute('data-running') !== 'true') stopped++;
    return stopped;
  });
  expect(await tapEvery(bob, 500, 6)).toBe(6);
  expect(await stops).toBe(0);
  await expect(bobLane).toHaveAttribute('data-running', 'false');

  await tv.reload();
  await expect(tv.getByTestId('cu-racer').nth(1).locator('.cu__count')).toHaveText('7');
  await expect(tv.getByTestId('cu-racer').nth(1)).toHaveAttribute('data-running', 'false');
  await expect(tv.locator('.cu__dust')).toHaveCount(0);
});

test('Count Up: the longest names fit their pills, with eight players too', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const names = ['WWWWWWWWWWWW', 'Maximiliano', 'Sebastián', 'Bob', 'Christopher', 'Guillermina', 'Ed', 'MMMMMMMMMMMM'];
  const phones = [];
  for (const name of names.slice(0, 4)) phones.push(await openPhone(browser, joinUrl, name));
  await chooseGame(phones[0]!, 'Count Up');
  await gesture(phones[0]!.getByTestId('gesture'));
  const cut = () => tv.locator('.cu__name').evaluateAll((pills) => pills.filter((pill) => pill.scrollWidth > pill.clientWidth).map((pill) => pill.textContent));
  await expect(tv.locator('.cu__name')).toHaveCount(4);
  await expect.poll(cut).toEqual([]);
  await endGame(phones[0]!);

  for (const name of names.slice(4)) phones.push(await openPhone(browser, joinUrl, name));
  await expectSeats(tv, names);
  await chooseGame(phones[0]!, 'Count Up');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.locator('.cu__name')).toHaveCount(8);
  await expect.poll(cut).toEqual([]);
});
