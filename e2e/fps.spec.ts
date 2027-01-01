import { expect, type Page } from '@playwright/test';
import { chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.FPS_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png` });
};

const READING = /^\d+ fps · slowest \d+ ms$/;

/** A TV with Ann and Bob in its room; `search` is what the TV's address ends in. */
async function room(browser: Parameters<typeof openTv>[0], search: string) {
  const { tv, joinUrl } = await openTv(browser);
  await tv.setViewportSize({ width: 1920, height: 1080 });
  // The same browser opening the page again comes back to its room.
  await tv.goto(`/${search}`);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  return { tv, ann };
}

async function start(tv: Page, host: Page, name: string, id: string) {
  await chooseGame(host, name);
  await gesture(host.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', id);
  // The launch card fades out once the game is drawn.
  await expect(tv.locator('.launch--out')).toHaveCSS('visibility', 'hidden');
}

test('?fps=1 shows the frame rate over the lobby, a canvas game and the page loading again', async ({ browser }) => {
  const { tv, ann } = await room(browser, '?fps=1');
  const fps = tv.getByTestId('fps');
  await expect(fps).toHaveText(READING);
  await shot(tv, 'lobby');

  await start(tv, ann, 'Paper Planes', 'paper-planes');
  await expect(tv.locator('.stage canvas').last()).toBeVisible();
  await expect(fps).toHaveText(READING);
  await shot(tv, 'canvas-game');

  // The page loads itself again for a new build, and after a blank start: the address keeps the flag.
  await tv.reload();
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'paper-planes');
  await expect(fps).toHaveText(READING);
  // The readout is one element beside the app, and no click lands on it.
  await expect(tv.locator('.fps')).toHaveCount(1);
  await expect(fps).toHaveCSS('pointer-events', 'none');
});

test('?fps=1 stays through an HTML game and its results', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, ann } = await room(browser, '?fps=1');
  const fps = tv.getByTestId('fps');
  await start(tv, ann, 'Count Up', 'count-up');
  await expect(tv.locator('.stage canvas')).toHaveCount(0);
  await expect(fps).toHaveText(READING);
  await shot(tv, 'html-game');
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 40_000 });
  await expect(fps).toHaveText(READING);
  await shot(tv, 'results');
});

test('without ?fps=1 the TV has no readout, in the lobby or in a game', async ({ browser }) => {
  const { tv, ann } = await room(browser, '');
  await expect(tv.getByTestId('fps')).toHaveCount(0);
  await start(tv, ann, 'Paper Planes', 'paper-planes');
  await expect(tv.locator('.stage canvas').last()).toBeVisible();
  await expect(tv.getByTestId('fps')).toHaveCount(0);
  await shot(tv, 'canvas-game-off');
});

test('a phone never shows the readout', async ({ browser }) => {
  const { joinUrl } = await openTv(browser);
  const phone = await openPhone(browser, `${joinUrl}?fps=1`, 'Ann');
  await expect(phone.getByRole('heading', { name: "You're in, Ann!" })).toBeVisible();
  await expect(phone.getByTestId('fps')).toHaveCount(0);
});
