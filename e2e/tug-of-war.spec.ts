import { expect, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

/**
 * Taps the pad once a beat for `beats` beats: right as the pad's ring closes (`on`), or half a beat away from it.
 * The ring says how far into the beat it is, so the taps follow the beat the player sees. It goes with the round, and the taps stop.
 */
const tapBeats = (phone: Page, beats: number, on: boolean) =>
  phone.evaluate(
    async ([n, onBeat]) => {
      const pad = document.querySelector<HTMLElement>('[data-testid="gesture"]')!;
      const ring = () => pad.querySelector<HTMLElement>('[data-testid="controller-ring"]');
      const into = () => Number(ring()?.dataset.into);
      const frame = () => new Promise((done) => setTimeout(done, 8));
      const touch = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 195, clientY: 400 };
      for (let i = 0; i < n!; i++) {
        // Wait out the rest of this beat, then for the moment to tap in the next one.
        for (let was = into(), is = was; is >= was; was = is, is = into()) await frame();
        while (!onBeat && into() < 0.5) await frame();
        // On the volcano it also goes for a moment, and comes back on the first beat of the new tempo.
        for (let waited = 0; !ring() && waited < 80; waited++) await frame();
        if (!ring()) return;
        pad.dispatchEvent(new PointerEvent('pointerdown', touch));
        pad.dispatchEvent(new PointerEvent('pointerup', touch));
      }
    },
    [beats, on] as const,
  );

const rope = (tv: Page) => tv.getByTestId('tug').getAttribute('data-rope').then(Number);
const wins = (tv: Page, team: number) => tv.getByTestId('tug-wins').nth(team).getAttribute('data-wins').then(Number);

test('Tug of War: taps on the beat pull the rope, taps off it pull the wrong way, and two rounds take the match', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  const cy = await openPhone(browser, joinUrl, 'Cy');
  await expectSeats(tv, ['Ann', 'Bob', 'Cy']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((all) => all.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'Tug of War');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'tug-of-war');
  // Seats alternate teams, and each player pulls as the character they built: Ann and Cy against Bob.
  const pullers = tv.getByTestId('tug-puller');
  await expect(pullers).toHaveCount(3);
  for (const [name, team, look] of [['Ann', '0', looks[0]], ['Cy', '0', looks[2]], ['Bob', '1', looks[1]]] as const) {
    const puller = pullers.filter({ hasText: name });
    await expect(puller).toHaveAttribute('data-team', team);
    await expect(puller.locator('.avatar')).toHaveAttribute('data-avatar', look!);
  }
  await expect(tv.getByTestId('tug-headline')).toHaveText('Tap on the beat!', { timeout: 8_000 });
  await expect(ann.getByText('Team Sun')).toBeVisible();
  await expect(bob.getByText('Team Moon')).toBeVisible();
  // The whole pad is the one control; the host's End game is the only button on any phone.
  expect(await buttonCount(ann)).toBeLessThanOrEqual(1);
  for (const phone of [bob, cy]) expect(await buttonCount(phone)).toBe(0);

  // Bob slips twice off the beat: the rope goes Team Sun's way, and his phone says so.
  await tapBeats(bob, 2, false);
  await expect.poll(() => rope(tv)).toBeCloseTo(-0.12);
  await expect(bob.getByTestId('controller-big')).toHaveText('Slip!');
  // Then he finds the beat and drags it back past the middle.
  await tapBeats(bob, 3, true);
  await expect.poll(() => rope(tv)).toBeGreaterThan(0);
  await expect(pullers.filter({ hasText: 'Bob' })).toHaveAttribute('data-pull', /perfect|good/);

  // Ann and Cy in step out-pull nobody: Bob stops, and they take the round and then the match.
  for (const round of [1, 2]) {
    await expect(tv.getByTestId('tug-headline')).toHaveText('Tap on the beat!', { timeout: 10_000 });
    while ((await wins(tv, 0)) < round) await Promise.all([tapBeats(ann, 2, true), tapBeats(cy, 2, true)]);
    await expect(tv.getByTestId('tug-headline')).toHaveText(`Team Sun takes round ${round}!`);
    // Who took it is on the TV: the phones say nothing.
    for (const phone of [ann, bob]) await expect(phone.getByTestId('controller-big')).toHaveCount(0);
  }

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 10_000 });
  // The results place the two teams, not three players: Team Sun's Ann and Cy share the winning row.
  await expect(tv.locator('.results__rank')).toHaveText(['1', '2']);
  await expect(tv.locator('.results__row--first .results__name')).toHaveText(['Ann', 'Cy']);
  await expect(tv.getByTestId('result').nth(1).locator('.results__name')).toHaveText(['Bob']);
  await expect(ann.locator('.in__title')).toHaveText('Your team won!');
  await expect(bob.locator('.in__title')).toHaveText('Your team came 2nd');
});

test('Tug of War: eight pullers each show their whole name, apart from the others and on the TV however far the rope goes', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  // The widest name the join form takes, on the last seat of its team: the one nearest the edge of the TV.
  const names = ['Bo', 'Max', 'Guadalupe_99', 'Christopher', 'Ann', 'Dmitri', 'WWWWWWWWWWWW', 'Maximiliano'];
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
  await expectSeats(tv, names);
  await chooseGame(phones[0]!, 'Tug of War');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('tug-puller')).toHaveCount(8);
  await tv.evaluate(() => document.fonts.ready);

  const tags = () =>
    tv.getByTestId('tug-name').evaluateAll((all) =>
      all.map((el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return { name: el.textContent, cut: el.scrollWidth > el.clientWidth, left, right, top, bottom };
      }),
    );
  await expect.poll(async () => (await tags()).filter((tag) => tag.cut).map((tag) => tag.name)).toEqual([]);
  const all = await tags();
  expect(all.map((tag) => tag.name).sort()).toEqual([...names].sort());
  const touching = all.flatMap((a, i) =>
    all.slice(i + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).map((b) => `${a.name} + ${b.name}`),
  );
  expect(touching).toEqual([]);
  // A won round drags the rope a tenth of the TV's width either way.
  const drag = 128;
  for (const tag of all) {
    expect(tag.left, tag.name!).toBeGreaterThanOrEqual(drag);
    expect(tag.right, tag.name!).toBeLessThanOrEqual(1280 - drag);
    expect(tag.bottom, tag.name!).toBeLessThanOrEqual(720);
  }
});

test('Tug of War: the ring on the phone stays clear of the words and the bar, upright and on its side', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  await chooseGame(ann, 'Tug of War');
  await gesture(ann.getByTestId('gesture'));
  await expect(ann.getByText('Team Sun')).toBeVisible({ timeout: 8_000 });
  for (const size of [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 844, height: 390 }, { width: 568, height: 320 }]) {
    await ann.setViewportSize(size);
    // The ring only shrinks from its full size, so its box is measured without the scale.
    const overlaps = () =>
      ann.evaluate(() => {
        const box = (el: Element) => el.getBoundingClientRect();
        const ring = document.querySelector<HTMLElement>('[data-testid="controller-ring"]')!;
        const { x, y, width, height } = box(ring);
        const [cx, cy, half] = [x + width / 2, y + height / 2, ring.offsetWidth / 2];
        const pad = box(document.querySelector('[data-testid="gesture"]')!);
        const others = [...document.querySelectorAll('[data-testid="gesture"] > :not(.controller__cues), .controller__status > *')];
        return [
          ...others.filter((el) => {
            const r = box(el);
            return r.left < cx + half && r.right > cx - half && r.top < cy + half && r.bottom > cy - half;
          }).map((el) => el.textContent || el.className),
          ...(cy + half > pad.bottom || cy - half < pad.top ? ['the edge'] : []),
        ];
      });
    await expect.poll(overlaps, { message: `${size.width} x ${size.height}` }).toEqual([]);
  }
});

/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png` });
};

for (const [ups, { level, look }] of [
  { level: 'Lagoon', look: 'lagoon' },
  { level: 'Winter Lake', look: 'frost' },
  { level: 'Volcano', look: 'volcano' },
].entries()) {
  test(`Tug of War: ${level} is pulled to its own beat, from the TV's menu to the results`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { tv, joinUrl } = await openTv(browser);
    const names = ['Ann', 'Bob', 'Cy', 'Dee'];
    const phones: Page[] = [];
    for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
    const [ann, bob, cy, dee] = phones as [Page, Page, Page, Page];
    await expectSeats(tv, names);
    await chooseGame(ann, 'Tug of War');
    for (let i = 0; i < ups; i++) await gesture(ann.getByTestId('gesture'), 'up');
    await expect(tv.locator('.home__tile--focus [data-testid="home-level"][aria-current="true"]')).toHaveText(level);
    await shot(tv, `${look}-picked`);
    await gesture(ann.getByTestId('gesture'));
    await expect(tv.getByTestId('launch-level')).toHaveText(level);
    const scene = tv.getByTestId('tug');
    await expect(scene).toHaveClass(new RegExp(`tug--${look}`));
    await expect(tv.getByTestId('tug-headline')).toHaveText('Tap on the beat!', { timeout: 10_000 });

    // Both teams in step hold the rope near the middle, on the volcano through a change of beat.
    const even = phones.map((phone) => tapBeats(phone, look === 'volcano' ? 16 : 6, true));
    if (look === 'volcano') {
      await expect(scene).toHaveAttribute('data-turn', /^(faster|slower)$/, { timeout: 10_000 });
      await shot(tv, `${look}-warned`);
      await expect(scene).toHaveAttribute('data-turn', /-now$/, { timeout: 5_000 });
      await tv.waitForTimeout(120);
      await shot(tv, `${look}-turn`);
      await expect(scene).not.toHaveAttribute('data-turn', /./, { timeout: 5_000 });
    } else {
      await tv.waitForTimeout(3_000);
    }
    await shot(tv, `${look}-pulling`);
    await Promise.all(even);
    await expect.poll(async () => Math.abs(await rope(tv))).toBeLessThan(0.7);

    await bob.evaluate(() => {
      const beats: number[] = [];
      Object.assign(window, { beats });
      navigator.vibrate = (pattern) => pattern !== 12 || beats.push(performance.now()) > 0;
    });
    // Then Ann and Cy pull alone, to the rings on their phones, and take two rounds.
    for (const round of [1, 2]) {
      await expect(tv.getByTestId('tug-headline')).toHaveText(/./, { timeout: 10_000 });
      while ((await wins(tv, 0)) < round) await Promise.all([tapBeats(ann, 2, true), tapBeats(cy, 2, true)]);
      await expect(tv.getByTestId('tug-headline')).toHaveText(`Team Sun takes round ${round}!`);
      await tv.waitForTimeout(250);
      await shot(tv, `${look}-won-${round}`);
    }
    // Bob's phone, which nobody tapped, buzzed once a beat, on the volcano also where the beat changed: the quickest is 420 ms.
    const beats = await bob.evaluate(() => (window as unknown as { beats: number[] }).beats);
    expect(beats.length).toBeGreaterThan(8);
    expect(Math.min(...beats.slice(1).map((at, i) => at - beats[i]!))).toBeGreaterThan(300);
    for (const phone of [bob, dee]) expect(await buttonCount(phone)).toBe(0);
    await expect(tv.getByTestId('results')).toBeVisible({ timeout: 10_000 });
  });
}
