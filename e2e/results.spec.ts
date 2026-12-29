import { expect, test, type Browser, type Page } from '@playwright/test';
import { chooseGame, gesture, openPhone, openTv } from './harness';

/** Plays Count Up with `names`, the first as host; `taps` phones each tap once, in order. */
async function countUp(browser: Browser, names: string[], taps = 0) {
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
  const host = phones[0]!;
  const remote = host.getByTestId('gesture');
  await chooseGame(host, 'Count Up');
  await gesture(remote);
  await expect(host.getByText('Tap anywhere, fast!')).toBeVisible({ timeout: 10_000 });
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

const TV_SIZES = [[960, 540], [1280, 720], [1920, 1080], [1024, 768], [2560, 1080]] as const;

test('eight players all fit on the TV results screen, clear of the hint under them', async ({ browser }) => {
  const { tv } = await countUp(browser, ['Ann', 'Bob', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal']);
  await expect(tv.getByTestId('result')).toHaveCount(8);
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
