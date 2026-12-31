import { expect, type Browser, type Page } from '@playwright/test';
import { chooseGame, endGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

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
  return { tv, ann, bob, arrive, joinUrl };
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

test('a seated player who reloads while the game is starting is still in it, and is not told to wait for the next one', async ({ browser }) => {
  const { tv, bob, arrive } = await roomWithSlowPhone(browser);
  await expect(tv.getByTestId('launch-wait')).toBeVisible();
  await bob.reload();

  await expect(bob.getByTestId('pad-starting')).toBeVisible();
  expect((await bob.locator('main').innerText()).trim()).toBe('');
  // The room stops waiting for Bob's phone and begins: he is in the game, so his phone still has nothing to read.
  await expect(onStage(tv)).not.toHaveCount(0, { timeout: 8_000 });
  await expect(bob.getByTestId('pad-starting')).toBeVisible();
  expect((await bob.locator('main').innerText()).trim()).toBe('');

  arrive();
  await expect(bob.locator('.pad__game')).toBeVisible();
});

test('a phone that joins once the game has begun is told it plays the next one', async ({ browser }) => {
  const { tv, arrive, joinUrl } = await roomWithSlowPhone(browser);
  arrive();
  await expect(onStage(tv)).not.toHaveCount(0);
  const cat = await openPhone(browser, joinUrl, 'Cat');

  await expect(cat.getByText('A game is running. You are in the next one.')).toBeVisible();
  // The seat it took looks like one: its room, its character and its name, as in the lobby it will wait in next.
  await expect(cat.getByText(/^Room [A-Z]{4}$/)).toBeVisible();
  await expect(cat.getByTestId('in')).toContainText("You're in, Cat!");
  await expect(cat.getByTestId('in').locator('svg, canvas, img').first()).toBeVisible();
  await cat.reload();
  await expect(cat.getByText('A game is running. You are in the next one.')).toBeVisible();
  await expect(cat.getByTestId('in')).toContainText("You're in, Cat!");
  await expect(cat.getByTestId('pad-starting')).toHaveCount(0);
});

test('a phone that joined mid game and is left as the host can still end it', async ({ browser }) => {
  const { tv, ann, bob, arrive, joinUrl } = await roomWithSlowPhone(browser);
  arrive();
  await expect(onStage(tv)).not.toHaveCount(0);
  const cat = await openPhone(browser, joinUrl, 'Cat');
  await expect(cat.getByText('A game is running. You are in the next one.')).toBeVisible();
  await expect(cat.getByRole('button', { name: 'End game' })).toHaveCount(0);

  // Everyone who was playing leaves, so once the host's grace runs out the room is Cat's to run.
  await ann.close();
  await bob.close();
  await expect(cat.getByRole('button', { name: 'End game' })).toBeVisible({ timeout: 15_000 });
  await endGame(cat);
  await expect(tv.getByTestId('stage')).toHaveCount(0);
});
