import { expect, type Locator, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

const SHOTS = process.env.SARDINES_SHOTS;

const tileOf = async (player: Locator) => `${await player.getAttribute('data-x')},${await player.getAttribute('data-y')}`;

const WAYS = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] } as const;
type Way = keyof typeof WAYS;

/** The first swipe of the shortest walk from one tile to another, both as `x,y`. */
function wayTo(grid: string[], from: string, to: string): Way | undefined {
  const first = new Map<string, Way | undefined>([[from, undefined]]);
  const queue = [from];
  for (const tile of queue) {
    if (tile === to) return first.get(tile);
    const [x, y] = tile.split(',').map(Number) as [number, number];
    for (const way of Object.keys(WAYS) as Way[]) {
      const next = `${x + WAYS[way][0]},${y + WAYS[way][1]}`;
      if (grid[y + WAYS[way][1]]?.[x + WAYS[way][0]] !== '#' || first.has(next)) continue;
      first.set(next, first.get(tile) ?? way);
      queue.push(next);
    }
  }
  throw new Error(`no way from ${from} to ${to}`);
}

/** Who hides this round, and who seeks, each phone with its row on the TV. */
async function cast(tv: Page, phones: Page[]) {
  const rows = tv.getByTestId('sd-player');
  await expect(tv.locator('[data-testid="sd-player"][data-role="hider"]')).toHaveCount(1);
  const hiding = await rows.evaluateAll((els) => els.findIndex((el) => el.getAttribute('data-role') === 'hider'));
  const seekers = phones.flatMap((phone, i) => (i === hiding ? [] : [{ phone, row: rows.nth(i) }]));
  return { hider: phones[hiding]!, seekers };
}

/** Swipes a seeker along the shortest way to the hiding spot, which only the hider's phone knows, until they squeeze in. */
async function seek(tv: Page, hider: Page, { phone, row }: { phone: Page; row: Locator }) {
  const grid = (await tv.getByTestId('sd-vault').getAttribute('data-grid'))!.split('/');
  const spot = (await hider.getByTestId('sd-vault').getAttribute('data-spot'))!;
  let from = '';
  const until = Date.now() + 40_000;
  for (;;) {
    expect(Date.now(), 'the seeker reaches the hiding spot').toBeLessThan(until);
    // A squeezed player has no place on the TV any more.
    const at = await row.evaluate((el) => (el.dataset.x === undefined ? null : `${el.dataset.x},${el.dataset.y}`));
    if (at === null) break;
    if (at !== from) await gesture(phone.getByTestId('gesture'), wayTo(grid, at, spot));
    from = at;
  }
  await expect(row).toHaveAttribute('data-role', 'squeezed');
}

/** Plays the rounds that are left with every seeker finding the hider, so none runs out its time. */
async function finish(tv: Page, phones: Page[]) {
  while (!(await tv.getByTestId('results').isVisible())) {
    const hiding = tv.locator('.sd[data-phase="hide"]');
    const next = await Promise.race([hiding.waitFor().then(() => true), tv.getByTestId('results').waitFor().then(() => false)]);
    if (!next) return;
    const { hider, seekers } = await cast(tv, phones);
    await expect(tv.locator('.sd')).toHaveAttribute('data-phase', 'seek', { timeout: 15_000 });
    for (const seeker of seekers) await seek(tv, hider, seeker);
    await expect(tv.locator('.sd')).toHaveAttribute('data-phase', 'reveal');
    await expect(tv.locator('.sd[data-phase="reveal"]')).toHaveCount(0, { timeout: 10_000 });
  }
}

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
  const { hider, seekers: seeking } = await cast(tv, phones);
  const seekers = seeking.map(({ phone }) => phone);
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

  // The hider started rooms away from the lamp, so nobody is found as the lights come on.
  await expect(tv.locator('.sd')).toHaveAttribute('data-phase', 'seek');
  await expect(tv.locator('[data-testid="sd-player"][data-role="squeezed"]')).toHaveCount(0);

  // Both seekers walk to the hiding spot and squeeze in, which ends the round.
  for (const seeker of seeking) await seek(tv, hider, seeker);
  await expect(tv.getByTestId('sd-banner')).toHaveText('Packed like sardines!');
  for (const seeker of seekers) await expect(seeker.getByTestId('sd-vault')).toBeVisible();

  await finish(tv, phones);
  await expect(tv.getByTestId('results')).toBeVisible();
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

    const { hider, seekers: seeking } = await cast(tv, phones);
    const seekers = seeking.map(({ phone }) => phone);
    // The phones are what they are in every house.
    await expect(hider.getByTestId('gesture')).toHaveAccessibleName('Swipe to walk. Tap to stop');
    await expect(hider.getByText('Swipe to a hiding spot, tap to stop')).toBeVisible();
    await expect(hider.getByTestId('sd-vault')).toBeVisible();
    for (const seeker of seekers) await expect(seeker.getByText('Someone is hiding. Look at the TV')).toBeVisible();
    if (SHOTS) await hider.screenshot({ path: `${SHOTS}/sardines-${house}-pad-hider.png` });
    await shot('hide');

    // The hider runs right to a wall, then one seeker walks to the hiding spot while the other tries another way.
    await gesture(hider.getByTestId('gesture'), 'down');
    await expect(hider.getByTestId('controller-big')).toHaveText('Shh!', { timeout: 15_000 });
    for (const seeker of seekers) {
      await expect(seeker.getByTestId('gesture')).toHaveAccessibleName('Swipe to walk. Tap to stop');
      await expect(seeker.getByText('Find the hiding spot')).toBeVisible();
    }
    await gesture(seekers[1]!.getByTestId('gesture'), 'left');
    await tv.waitForTimeout(350);
    await shot('seek');
    await seek(tv, hider, seeking[0]!);
    await expect(tv.locator('[data-testid="sd-player"][data-role="squeezed"]')).toHaveCount(1);
    await expect(seekers[0]!.getByText('You squeezed in. 1 still searching')).toBeVisible();
    await shot('found');

    await seek(tv, hider, seeking[1]!);
    await expect(tv.getByTestId('sd-banner')).toHaveText('Packed like sardines!');
    await tv.waitForTimeout(600);
    await shot('reveal');
    await finish(tv, phones);
    await expect(tv.getByTestId('results')).toBeVisible();
  });
}

test('Sardines: with eight players the score row shows every name whole, at one size', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const names = ['WWWWWWWWWWWW', 'Bo', 'Ann', 'Maximilian12', 'Dmitri', 'Max', 'Guadalupe_99', 'Christopher'];
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name, undefined, true));
  await expectSeats(tv, names);

  await chooseGame(phones[0]!, 'Sardines');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('sd-player')).toHaveCount(8);

  const shown = await tv.locator('.sd__name').evaluateAll((els) =>
    els.map((el) => ({ name: el.textContent, width: el.clientWidth, needs: el.scrollWidth, size: getComputedStyle(el).fontSize })),
  );
  // A name that is cut needs more room than it has.
  for (const n of shown) expect(n.needs, n.name!).toBeLessThanOrEqual(n.width);
  expect(new Set(shown.map((n) => n.size)).size).toBe(1);
  // The row shrank to fit, and no further than names this long need: the letters stay readable from the sofa.
  const letters = parseFloat(shown[0]!.size) / tv.viewportSize()!.height;
  expect(letters).toBeLessThan(0.034);
  expect(letters).toBeGreaterThan(0.022);

  // The row still ends before the clock.
  const row = (await tv.locator('.sd__board').boundingBox())!;
  const last = (await tv.getByTestId('sd-player').last().boundingBox())!;
  const clock = (await tv.getByTestId('sd-clock').boundingBox())!;
  expect(last.x + last.width).toBeLessThanOrEqual(row.x + row.width + 1);
  expect(last.x + last.width).toBeLessThan(clock.x);
});

test('Sardines: eight long names break the score row in two, at letters still readable from the sofa', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const names = ['Guadalupe_99', 'Christopher', 'Maximilian12', 'WWWWWWWWWWWW', 'Bartholomew1', 'Alexandrina_', 'MMMMMMMMMMMM', 'Wilhelmina22'];
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name, undefined, true));
  await expectSeats(tv, names);

  await chooseGame(phones[0]!, 'Sardines');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('sd-player')).toHaveCount(8);

  const shown = await tv.locator('.sd__name').evaluateAll((els) =>
    els.map((el) => ({ name: el.textContent, width: el.clientWidth, needs: el.scrollWidth, size: getComputedStyle(el).fontSize })),
  );
  for (const n of shown) expect(n.needs, n.name!).toBeLessThanOrEqual(n.width);
  // 24px letters on a 1080p TV, and no smaller.
  for (const n of shown) expect(parseFloat(n.size) / tv.viewportSize()!.height, n.name!).toBeGreaterThan(0.022);

  // Four chips above and four below, all over the house and before the clock.
  const chips = await Promise.all((await tv.getByTestId('sd-player').all()).map(async (chip) => (await chip.boundingBox())!));
  const rows = [...new Set(chips.map((chip) => chip.y))];
  expect(rows).toHaveLength(2);
  for (const y of rows) expect(chips.filter((chip) => chip.y === y)).toHaveLength(4);
  const house = (await tv.locator('.sd__vault').boundingBox())!;
  const clock = (await tv.getByTestId('sd-clock').boundingBox())!;
  for (const chip of chips) {
    expect(chip.y).toBeGreaterThanOrEqual(0);
    expect(chip.y + chip.height).toBeLessThanOrEqual(house.y);
    expect(chip.x + chip.width).toBeLessThan(clock.x);
  }
});
