import { expect, type Page } from '@playwright/test';
import { GAMES } from '@tapup/games';
import { chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

/** The ids of the games whose code a page has asked for: a game's file is `assets/<id>-<hash>.js`. */
function gamesFetched(page: Page): string[] {
  const fetched: string[] = [];
  page.on('request', (request) => {
    const file = /\/assets\/(.+)-[\w-]{8}\.js$/.exec(new URL(request.url()).pathname)?.[1];
    if (GAMES.some((game) => game.id === file)) fetched.push(file!);
  });
  return fetched;
}

test('a page starts without any game and fetches the one the room plays', async ({ browser }) => {
  let onTv: string[] = [];
  const { tv, joinUrl } = await openTv(browser, undefined, async (page) => {
    onTv = gamesFetched(page);
  });
  const phones: Page[] = [];
  for (const name of ['Ann', 'Bob']) phones.push(await openPhone(browser, joinUrl, name));
  await expectSeats(tv, ['Ann', 'Bob']);
  const [ann] = phones as [Page, Page];

  // The home screen lists every game, yet only the one under the cursor may have been fetched ahead.
  await expect(tv.getByTestId('home-tile')).toHaveCount(GAMES.length);
  expect(onTv.filter((id) => id !== GAMES[0]!.id)).toEqual([]);

  await chooseGame(ann, 'Heist');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'heist');
  await expect(tv.locator('.stage > *')).not.toHaveCount(0);
  expect(onTv).toContain('heist');
});

test('a TV that cannot fetch a game asks again, then reloads itself and shows it', async ({ browser }) => {
  // What a TV left open across a deploy meets: the file its page names is gone, and only a new page finds the game.
  let reloads = 0;
  const { tv, joinUrl } = await openTv(browser, undefined, async (page) => {
    await page.route(/\/assets\/count-up-.*\.js$/, (route) => (reloads === 0 ? route.abort() : route.continue()));
  });
  const phones: Page[] = [];
  for (const name of ['Ann', 'Bob']) phones.push(await openPhone(browser, joinUrl, name));
  await expectSeats(tv, ['Ann', 'Bob']);
  const [ann] = phones as [Page, Page];
  tv.on('load', () => reloads++);

  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'count-up');
  await expect(tv.locator('.stage > *')).not.toHaveCount(0, { timeout: 15_000 });
  expect(reloads).toBe(1);
});

test('a TV that cannot reach the site while it fetches a game stays on its page, and shows the game once the site is back', async ({ browser }) => {
  let down = true;
  let pages = 0;
  const { tv, joinUrl } = await openTv(browser, undefined, async (page) => {
    await page.route(/\/assets\/count-up-.*\.js$/, (route) => (down ? route.abort('connectionrefused') : route.continue()));
  });
  const phones: Page[] = [];
  for (const name of ['Ann', 'Bob']) phones.push(await openPhone(browser, joinUrl, name));
  await expectSeats(tv, ['Ann', 'Bob']);
  const [ann] = phones as [Page, Page];
  const home = new URL('/', tv.url()).href;
  await tv.route(home, (route) => (down ? route.abort('connectionrefused') : route.continue()));
  tv.on('request', (request) => request.isNavigationRequest() && pages++);

  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.locator('.launch')).toBeVisible();
  // Long enough for more than the two tries after which it loads its page again.
  await tv.waitForTimeout(4_000);
  expect(pages).toBe(0);
  await expect(tv.locator('.launch__title')).toHaveText('Count Up');

  down = false;
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'count-up');
  await expect(tv.locator('.stage > *')).not.toHaveCount(0, { timeout: 20_000 });
  expect(pages).toBeLessThanOrEqual(1);
});
