import { expect, type Locator, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png` });
};

const tileOf = async (skater: Locator) => [Number(await skater.getAttribute('data-x')), Number(await skater.getAttribute('data-y'))];

test('Thin Ice: swipes hop, a tap stomps, standing still sinks, and three rounds reach the results', async ({ browser }) => {
  test.setTimeout(120_000);
  const { tv, joinUrl } = await openTv(browser);
  // Motion access refused: the game is played by touch alone.
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'Thin Ice');
  // Each number of the countdown is a new element, so the page keeps what the banner says as it changes.
  const counted = await tv.evaluateHandle(() => {
    const texts: string[] = [];
    new MutationObserver(() => {
      const text = document.querySelector('[data-testid="ti-banner"]')?.textContent;
      if (text && text !== texts.at(-1)) texts.push(text);
    }).observe(document.body, { childList: true, subtree: true });
    return texts;
  });
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'thin-ice');
  const skaters = tv.getByTestId('ti-skater');
  await expect(skaters).toHaveCount(2);
  for (const [i, look] of looks.entries()) {
    await expect(skaters.nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  }
  for (const phone of [ann, bob]) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);

  const pad = ann.getByTestId('gesture');
  // A swipe and a tap share the whole phone.
  await expect(pad).toHaveCount(1);
  await expect(pad).toHaveAccessibleName('Swipe to hop. Tap to stomp');
  // The countdown is the TV's alone.
  await expect(ann.getByTestId('controller-big')).toHaveCount(0);
  await expect(tv.getByTestId('ti-banner')).toHaveText('Go!', { timeout: 10_000 });
  // Four seconds are counted from 4: the TV's guess at the room's clock never makes them look like more.
  expect((await counted.jsonValue())[0]).toBe('4');
  const [x, y] = await tileOf(skaters.first());
  await gesture(pad, 'left');
  await expect.poll(() => tileOf(skaters.first())).toEqual([x! - 1, y]);
  // The arrow keys hop too.
  await pad.focus();
  await ann.keyboard.press('ArrowRight');
  await expect.poll(() => tileOf(skaters.first())).toEqual([x, y]);
  // The bar is full while a stomp is ready.
  const full = () => ann.getByTestId('controller-fill').evaluate((bar) => bar.firstElementChild!.clientWidth === bar.clientWidth);
  expect(await full()).toBe(true);
  await gesture(pad);
  await expect.poll(full).toBe(false);

  // Bob never moves, so the ice under him goes first. Ann keeps to ice nobody has cracked, which holds however slowly
  // she hops: the tile to her left, stepped on once and stomped beside, would break under her 900 ms after she landed.
  // Bob is only shown in the water until the next round, so watch for it while she moves, not after.
  const sinks = (async () => {
    await expect(skaters.nth(1)).toHaveAttribute('data-wet', 'true', { timeout: 15_000 });
    // That ends the round, and how it ended is on the TV alone.
    await expect(bob.getByTestId('controller-big')).toHaveCount(0);
  })();
  const moves = (async () => {
    for (const dir of ['down', 'left', 'left', 'left', 'up', 'up', 'right', 'right'] as const) {
      await gesture(pad, dir);
      await ann.waitForTimeout(700);
    }
  })();
  await Promise.all([sinks, moves]);
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 90_000 });
});

test('Thin Ice with a full room: every score pill shows its whole name, and the countdown stays clear of the pills', async ({ browser }) => {
  test.setTimeout(90_000);
  // Long names, and twelve of the widest letters: the longest name the join form takes.
  const names = ['Maximiliano', 'Guillermina', 'WWWWWWWWWWWW', 'Christopher', 'Bartholomew', 'Ana Sofia', 'Bob', 'Q'];
  const { tv, joinUrl } = await openTv(browser);
  const first = await openPhone(browser, joinUrl, names[0]!, undefined, true);
  for (const name of names.slice(1)) await openPhone(browser, joinUrl, name, undefined, true);
  await expectSeats(tv, names);
  await chooseGame(first, 'Thin Ice');
  await gesture(first.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'thin-ice');

  const shown = tv.locator('[data-testid="ti-name"]');
  await expect(shown).toHaveText(names);
  const cut = await shown.evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth || el.clientWidth === 0).map((el) => el.textContent));
  expect(cut).toEqual([]);
  const pills = await tv.getByTestId('ti-skater').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map(({ left, right, bottom }) => ({ left, right, bottom })));
  expect(pills[0]!.left).toBeGreaterThanOrEqual(0);
  expect(pills[7]!.right).toBeLessThanOrEqual(1280);
  // Each second of the countdown is a new element, and a locator finds one and then measures it in a second step.
  // One step in the page cannot come up with the second that has just left.
  const bannerTop = await tv.evaluate(() => document.querySelector('[data-testid="ti-banner"]')!.getBoundingClientRect().top);
  expect(bannerTop).toBeGreaterThanOrEqual(Math.max(...pills.map((pill) => pill.bottom)));
});

const WAYS = [['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1]] as const;
type Way = (typeof WAYS)[number];
const RINKS = [
  { name: 'Open Rink', ups: 0, cracks: '3', holes: 0, thawS: 20, how: 'Every step cracks the ice.' },
  { name: 'Fishing Holes', ups: 1, cracks: '3', holes: 6, thawS: 20, how: 'Swipe at a hole to leap it.' },
  { name: 'Spring Melt', ups: 2, cracks: '2', holes: 0, thawS: 10, how: 'Thin ice: it breaks at the second crack.' },
];

for (const rink of RINKS) {
  test(`Thin Ice, ${rink.name}: picked on the TV, skated with the same swipes and taps, to the results`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { tv, joinUrl } = await openTv(browser);
    const phones: Page[] = [];
    for (const name of ['Ann', 'Bob', 'Cleo', 'Dan']) phones.push(await openPhone(browser, joinUrl, name, undefined, true));
    await expectSeats(tv, ['Ann', 'Bob', 'Cleo', 'Dan']);
    const [ann] = phones as [Page];
    const remote = ann.getByTestId('gesture');
    await chooseGame(ann, 'Thin Ice');
    const levels = tv.locator('.home__tile--focus [data-testid="home-level"]');
    await expect(levels).toHaveText(RINKS.map((r) => r.name));
    for (let i = 0; i < rink.ups; i++) await gesture(remote, 'up');
    await expect(levels.and(tv.locator('[aria-current="true"]'))).toHaveText(rink.name);
    await shot(tv, `thin-ice-pick-${rink.ups + 1}`);
    await gesture(remote);

    await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'thin-ice');
    const lake = tv.getByTestId('ti-lake');
    const skaters = tv.getByTestId('ti-skater');
    await expect(lake).toHaveAttribute('data-cracks', rink.cracks);
    await expect(tv.locator('.ti__how')).toContainText(rink.how);
    const [cols, rows] = [Number(await lake.getAttribute('data-cols')), Number(await lake.getAttribute('data-rows'))];
    expect([cols, rows]).toEqual([8, 5]);
    const holes = ((await lake.getAttribute('data-holes')) ?? '').split(' ').filter(Boolean).map(Number);
    // The rink for four is 8 by 5, and a seventh of it is cut.
    expect(holes).toHaveLength(rink.holes);
    const starts = await Promise.all([0, 1, 2, 3].map((i) => tileOf(skaters.nth(i))));
    // Nobody starts in a hole or beside one.
    for (const hole of holes)
      for (const [x, y] of starts) expect(Math.abs(x! - (hole % cols)) + Math.abs(y! - Math.floor(hole / cols))).toBeGreaterThan(1);

    // The phone is the same on every rink.
    const pad = ann.getByTestId('gesture');
    await expect(pad).toHaveAccessibleName('Swipe to hop. Tap to stomp');
    for (const phone of phones) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);
    await tv.waitForTimeout(1_200);
    await shot(tv, `thin-ice-ready-${rink.ups + 1}`);

    await expect(tv.getByTestId('ti-banner')).toHaveText('Go!', { timeout: 10_000 });
    const went = Date.now();
    // Ann and Cleo each keep to a path of ice nobody else stands on, a hop every 1.1 s; Bob and Dan stand still and go in.
    const trod = new Set(starts.map(([x, y]) => `${x},${y}`));
    const open = (x: number, y: number) => x >= 0 && y >= 0 && x < cols && y < rows && !trod.has(`${x},${y}`) && !holes.includes(y * cols + x);
    const pathFrom = (x: number, y: number, hops: number): Way[] | undefined => {
      if (!hops) return [];
      for (const way of WAYS) {
        const [tx, ty] = [x + way[1], y + way[2]];
        if (!open(tx, ty)) continue;
        trod.add(`${tx},${ty}`);
        const rest = pathFrom(tx, ty, hops - 1);
        if (rest) return [way, ...rest];
        trod.delete(`${tx},${ty}`);
      }
      return undefined;
    };
    const paths = [0, 2].map((i) => [i, pathFrom(starts[i]![0]!, starts[i]![1]!, 12) ?? []] as const);
    const melting = tv.getByTestId('ti-banner').filter({ hasText: 'The ice is melting!' });
    let meltedAt = 0;
    let shown = 0;
    const over = tv.getByTestId('ti-banner').filter({ hasText: /stays dry|soaked/ });
    while (!meltedAt && Date.now() - went < 26_000 && !(await over.count())) {
      for (const [i, path] of paths) {
        const way = path[shown];
        if (way) await gesture(phones[i]!.getByTestId('gesture'), way[0]);
      }
      if (await melting.count()) meltedAt = Date.now() - went;
      if (++shown === 3) await shot(tv, `thin-ice-play-${rink.ups + 1}`);
      await tv.waitForTimeout(1_100);
      if (!meltedAt && (await melting.count())) meltedAt = Date.now() - went;
    }
    if (meltedAt) {
      await tv.waitForTimeout(700);
      await shot(tv, `thin-ice-thaw-${rink.ups + 1}`);
    }
    // Spring Melt thaws at 10 s; the others not before 20 s.
    if (rink.thawS === 10) expect(meltedAt).toBeGreaterThan(9_000);
    if (rink.thawS === 10) expect(meltedAt).toBeLessThan(14_000);
    if (rink.thawS === 20 && meltedAt) expect(meltedAt).toBeGreaterThan(19_000);

    await expect(tv.getByTestId('results')).toBeVisible({ timeout: 120_000 });
    await expect(tv.getByTestId('results')).toContainText('Ann');
  });
}
