import { expect, test, type Browser, type Page } from '@playwright/test';
import { chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

/** Ann and Bob in a room, Bob on a link so slow that Heist's code reaches his phone only when `arrive` is called. */
async function roomWithSlowPhone(browser: Browser) {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  let arrive = () => {};
  const arrived = new Promise<void>((done) => (arrive = done));
  await bob.route(/\/assets\/heist-.*\.js$/, async (route) => {
    await arrived;
    await route.continue();
  });
  await chooseGame(ann, 'Heist');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'heist');
  return { tv, bob, arrive };
}

const onStage = (tv: Page) => tv.locator('.stage > *');

test('a game waits for a phone on a slow link, with the TV saying so and the phone showing nothing to read', async ({ browser }) => {
  const { tv, bob, arrive } = await roomWithSlowPhone(browser);

  // Well past the moment the TV takes to name the game, it has not begun: Bob would have missed its opening.
  await tv.waitForTimeout(3_000);
  await expect(onStage(tv)).toHaveCount(0);
  await expect(tv.getByTestId('launch-wait')).toBeVisible();
  await expect(bob.getByTestId('pad-starting')).toBeVisible();
  expect((await bob.locator('main').innerText()).trim()).toBe('');

  arrive();
  await expect(onStage(tv)).not.toHaveCount(0, { timeout: 1_500 });
  await expect(bob.locator('.pad__game')).toBeVisible();
});

test('a phone that never loads the game holds the room for five seconds, no longer', async ({ browser }) => {
  const { tv } = await roomWithSlowPhone(browser);
  const started = Date.now();
  await expect(onStage(tv)).not.toHaveCount(0, { timeout: 8_000 });
  expect(Date.now() - started).toBeGreaterThan(3_000);
});
