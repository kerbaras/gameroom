import { expect, type Locator, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

const SHOTS = process.env.SARDINES_SHOTS;

const tileOf = async (player: Locator) => `${await player.getAttribute('data-x')},${await player.getAttribute('data-y')}`;

test('Sardines: the hider hides on their phone, seekers walk the dark TV, and finders squeeze in until the results', async ({ browser }) => {
  test.setTimeout(150_000);
  const { tv, joinUrl } = await openTv(browser);
  const names = ['Ann', 'Bob', 'Cy'];
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name, undefined, true));
  await expectSeats(tv, names);

  await chooseGame(phones[0]!, 'Sardines');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'sardines');
  await expect(tv.getByTestId('sd-player')).toHaveCount(3);
  await expect(tv.getByTestId('sd-banner')).toContainText('is hiding');
  for (const phone of phones) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);

  // Only the hider's phone shows the vault.
  const hiding = await tv.getByTestId('sd-player').evaluateAll((els) => els.findIndex((el) => el.getAttribute('data-role') === 'hider'));
  const hider = phones[hiding]!;
  const seekers = phones.filter((phone) => phone !== hider);
  await expect(hider.getByTestId('sd-vault')).toBeVisible();
  for (const seeker of seekers) {
    await expect(seeker.getByTestId('sd-vault')).toHaveCount(0);
    // They have nothing to do yet but look up.
    await expect(seeker.getByTestId('gesture')).toHaveCount(0);
  }
  // The picture lies under the touch area, so a thumb anywhere on it walks.
  expect(await hider.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)!.closest('[data-testid]')!.getAttribute('data-testid'))).toBe('gesture');

  // The hider runs right to a wall: down on their phone, which shows the vault mirrored along its diagonal.
  const lights = tv.locator('[data-testid="sd-player"][data-role="seeker"]');
  const home = await tileOf(lights.first());
  await gesture(hider.getByTestId('gesture'), 'down');
  expect(await tileOf(lights.first())).toBe(home);
  await expect(hider.getByTestId('controller-big')).toHaveText('Shh!', { timeout: 15_000 });
  await expect(hider.getByTestId('gesture')).toHaveCount(0);
  for (const seeker of seekers) await expect(seeker.getByTestId('gesture')).toHaveAccessibleName('Swipe to walk. Tap to stop');

  // Both seekers take the same way and squeeze in, which ends the round.
  for (const seeker of seekers) await gesture(seeker.getByTestId('gesture'), 'right');
  await expect(tv.locator('[data-testid="sd-player"][data-role="squeezed"]')).toHaveCount(2, { timeout: 10_000 });
  await expect(tv.getByTestId('sd-banner')).toHaveText('Packed like sardines!');
  for (const seeker of seekers) await expect(seeker.getByTestId('sd-vault')).toBeVisible();

  // Nobody leaves the lamp in the next rounds, so they end as soon as the lights come on.
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 90_000 });
});

for (const [swipesUp, house, name, cols, rows] of [[0, 'cottage', 'Cottage', 20, 11], [1, 'mansion', 'Mansion', 26, 16], [2, 'blackout', 'Blackout', 20, 11]] as const) {
  test(`Sardines: the ${name} is played from the level the host picked, with the same phones`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { tv, joinUrl } = await openTv(browser);
    const names = ['Ann', 'Bob', 'Cy'];
    const phones: Page[] = [];
    for (const who of names) phones.push(await openPhone(browser, joinUrl, who, undefined, true));
    await expectSeats(tv, names);
    const shot = async (moment: string) => SHOTS && (await tv.screenshot({ path: `${SHOTS}/sardines-${house}-${moment}.png` }));

    await chooseGame(phones[0]!, 'Sardines');
    // Up on the remote is the next house.
    for (let i = 0; i < swipesUp; i++) await gesture(phones[0]!.getByTestId('gesture'), 'up');
    await shot('pick');
    await gesture(phones[0]!.getByTestId('gesture'));
    await expect(tv.locator('.sd')).toHaveAttribute('data-house', house);
    // A room is six tiles wide and five tall, so a house with more of them is a bigger picture.
    expect(await tv.getByTestId('sd-vault').evaluate((vault: HTMLElement) => Number(vault.dataset.cols) / Number(vault.dataset.rows))).toBeCloseTo(cols / rows, 5);

    const hiding = await tv.getByTestId('sd-player').evaluateAll((els) => els.findIndex((el) => el.getAttribute('data-role') === 'hider'));
    const hider = phones[hiding]!;
    const seekers = phones.filter((phone) => phone !== hider);
    // The phones are what they are in every house.
    await expect(hider.getByTestId('gesture')).toHaveAccessibleName('Swipe to walk. Tap to stop');
    await expect(hider.getByText('Swipe to a hiding spot, tap to stop')).toBeVisible();
    await expect(hider.getByTestId('sd-vault')).toBeVisible();
    for (const seeker of seekers) await expect(seeker.getByText('Someone is hiding. Look at the TV')).toBeVisible();
    if (SHOTS) await hider.screenshot({ path: `${SHOTS}/sardines-${house}-pad-hider.png` });
    await shot('hide');

    // The hider runs right to a wall, then one seeker follows while the other tries the other way.
    await gesture(hider.getByTestId('gesture'), 'down');
    await expect(hider.getByTestId('controller-big')).toHaveText('Shh!', { timeout: 15_000 });
    for (const seeker of seekers) {
      await expect(seeker.getByTestId('gesture')).toHaveAccessibleName('Swipe to walk. Tap to stop');
      await expect(seeker.getByText('Find the hiding spot')).toBeVisible();
    }
    await gesture(seekers[1]!.getByTestId('gesture'), 'left');
    await gesture(seekers[0]!.getByTestId('gesture'), 'right');
    await tv.waitForTimeout(350);
    await shot('seek');
    await expect(tv.locator('[data-testid="sd-player"][data-role="squeezed"]')).toHaveCount(1, { timeout: 10_000 });
    await expect(seekers[0]!.getByText('You squeezed in. 1 still searching')).toBeVisible();
    await shot('found');

    await gesture(seekers[1]!.getByTestId('gesture'), 'right');
    await expect(tv.getByTestId('sd-banner')).toHaveText('Packed like sardines!', { timeout: 10_000 });
    await tv.waitForTimeout(600);
    await shot('reveal');
    await expect(tv.getByTestId('results')).toBeVisible({ timeout: 90_000 });
  });
}

test('Sardines: with eight players the score row keeps every short name whole', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const short = ['Bo', 'Ann', 'Zed', 'Dmitri', 'Max'];
  const names = ['WWWWWWWWWWWW', ...short, 'Guadalupe_99', 'Christopher'];
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name, undefined, true));
  await expectSeats(tv, names);

  await chooseGame(phones[0]!, 'Sardines');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('sd-player')).toHaveCount(8);

  const shown = await tv.locator('.sd__name').evaluateAll((els) =>
    els.map((el) => ({ name: el.textContent, width: el.clientWidth, needs: el.scrollWidth })),
  );
  // A name that is cut needs more room than it has; one squeezed out entirely has no width at all.
  const whole = shown.filter((n) => n.width > 0 && n.needs <= n.width).map((n) => n.name);
  expect(whole).toEqual(expect.arrayContaining(short));
  // No name is squeezed down to nothing, however long the others are.
  for (const n of shown) expect(n.width, n.name!).toBeGreaterThan(0);

  // The row still ends before the clock.
  const row = (await tv.locator('.sd__board').boundingBox())!;
  const last = (await tv.getByTestId('sd-player').last().boundingBox())!;
  const clock = (await tv.getByTestId('sd-clock').boundingBox())!;
  expect(last.x + last.width).toBeLessThanOrEqual(row.x + row.width + 1);
  expect(last.x + last.width).toBeLessThan(clock.x);
});
