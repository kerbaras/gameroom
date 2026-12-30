import { expect, type Browser, type Page } from '@playwright/test';
import type { RoomState, ServerMsg } from '@tapup/shared/protocol';
import { chooseGame, expectSeats, gesture, hold, openPhone, openTv, test } from './harness';

/** Plays Count Up with `names`, the first as host; `taps` phones each tap once, in order. */
async function countUp(browser: Browser, names: string[], taps = 0) {
  // A game of Count Up runs about 19 s on the server's clock, too close to the default 30 s on a busy machine.
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
  const host = phones[0]!;
  const remote = host.getByTestId('gesture');
  await chooseGame(host, 'Count Up');
  await gesture(remote);
  await expect(host.getByRole('button', { name: 'Tap anywhere, fast' })).toBeEnabled({ timeout: 10_000 });
  for (const phone of phones.slice(0, taps)) await gesture(phone.getByTestId('gesture'));
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 25_000 });
  return { tv, phones };
}

test('tied players share a place on the TV, the same one their phones tell them', async ({ browser }) => {
  // Ann taps once; Bob and Cy do not, so they tie behind her.
  const { tv, phones } = await countUp(browser, ['Ann', 'Bob', 'Cy'], 1);
  await expect(tv.locator('.results__rank')).toHaveText(['1', '2', '2']);
  await expect(phones[0]!.locator('.in__title')).toHaveText('You won!');
  await expect(phones[1]!.locator('.in__title')).toHaveText('You came 2nd');
  await expect(phones[2]!.locator('.in__title')).toHaveText('You came 2nd');
});

test('a game nobody scored in crowns nobody, on the TV or on the phones', async ({ browser }) => {
  const { tv, phones } = await countUp(browser, ['Ann', 'Bob', 'Cy']);
  await expect(tv.locator('.results__rank')).toHaveText(['–', '–', '–']);
  await expect(tv.locator('.results__row--first')).toHaveCount(0);
  for (const phone of phones) await expect(phone.locator('.in__title')).toHaveText('No winner');
});

test('players tied on the top score all win', async ({ browser }) => {
  const { tv, phones } = await countUp(browser, ['Ann', 'Bob', 'Cy'], 2);
  await expect(tv.locator('.results__rank')).toHaveText(['1', '1', '3']);
  await expect(tv.locator('.results__row--first')).toHaveCount(2);
  await expect(phones[0]!.locator('.in__title')).toHaveText('You won!');
  await expect(phones[1]!.locator('.in__title')).toHaveText('You won!');
  await expect(phones[2]!.locator('.in__title')).toHaveText('You came 3rd');
});

test('the results screen still shows how to join, so a player who dropped can scan back in', async ({ browser }) => {
  const { tv, phones } = await countUp(browser, ['Ann', 'Bob']);
  await Promise.all(phones.map((phone) => phone.context().close()));
  await expect(tv.getByTestId('results')).toBeVisible();
  await expect(tv.getByTestId('qr')).toBeVisible();
  await expect(tv.getByTestId('code')).toHaveText(/^\s*([A-Z]\s*){4}$/);
  const box = async (id: string) => (await tv.getByTestId(id).boundingBox())!;
  expect((await box('qr')).x + (await box('qr')).width).toBeLessThanOrEqual((await box('results')).x);
});

test('a host still mashing when the game ends neither restarts it nor leaves the results', async ({ browser }) => {
  const { tv, phones } = await countUp(browser, ['Ann', 'Bob']);
  const host = phones[0]!;
  // The thumb keeps tapping where it was, which is now a button: once on each, for a second and a half.
  for (const name of ['Play again', 'Home']) {
    const button = host.getByRole('button', { name });
    const box = (await button.boundingBox())!;
    for (let tap = 0; tap < 15; tap++) {
      await host.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await host.waitForTimeout(100);
    }
    await expect(button, `after mashing ${name}`).toBeVisible();
    await expect(tv.getByTestId('results'), `after mashing ${name}`).toBeVisible();
  }
  // Meaning it still works: a press that stays down starts the next game.
  await hold(host.getByRole('button', { name: 'Play again' }));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'count-up');
});

const TV_SIZES = [[960, 540], [1280, 720], [1920, 1080], [1024, 768], [2560, 1080]] as const;

test('eight players all fit on the TV results screen, clear of the hint under them', async ({ browser }) => {
  // The layout needs a full room on the results screen, not a game: eight real phones take their seats and
  // the TV is then told the room's game has ended, so the test never waits out a game's clock.
  let room: RoomState | undefined;
  let endGame = () => {};
  const { tv, joinUrl } = await openTv(browser, 'ws', (page) =>
    page.routeWebSocket(/./, (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        const msg = JSON.parse(String(message)) as ServerMsg;
        if (msg.t === 'room') room = msg.d;
        socket.send(message);
      });
      endGame = () => {
        const results = Object.fromEntries(room!.players.map((p, i) => [p.id, (i + 1) * 12]));
        const msg: ServerMsg = { t: 'room', d: { ...room!, phase: 'results', gameId: 'count-up', results } };
        socket.send(JSON.stringify(msg));
      };
    }),
  );
  const names = ['Ann', 'Bob', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal'];
  for (const name of names) await openPhone(browser, joinUrl, name);
  await expectSeats(tv, names);
  endGame();
  await expect(tv.getByTestId('result')).toHaveCount(8);
  // The screen slides up into place as it arrives: measure where it comes to rest, not a frame of the slide.
  await tv.locator('.results .tv__hint').evaluate(async (hint) => {
    const sliding = document.getAnimations().filter((a) => (a.effect as KeyframeEffect).target?.contains(hint));
    await Promise.all(sliding.map((a) => a.finished));
  });
  const box = (selector: string) => tv.locator(selector).last().evaluate((el) => el.getBoundingClientRect().toJSON());
  for (const [width, height] of TV_SIZES) {
    await tv.setViewportSize({ width, height });
    const size = `${width}x${height}`;
    const [title, lastRow, hint] = [await box('.results__title'), await box('[data-testid=result]'), await box('.results .tv__hint')];
    expect(title.top, size).toBeGreaterThanOrEqual(0);
    expect(lastRow.bottom, size).toBeLessThanOrEqual(hint.top);
    expect(hint.bottom, size).toBeLessThanOrEqual(height);
    // Squeezed rows stay readable: a name is never smaller than the hint's own text.
    const fontSize = (selector: string) =>
      tv.locator(selector).last().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(await fontSize('.results__name'), size).toBeGreaterThanOrEqual(await fontSize('.results .tv__hint'));
  }
});
