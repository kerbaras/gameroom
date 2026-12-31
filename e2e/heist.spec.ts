import { expect, type Locator, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

const tileOf = async (thief: Locator) => [Number(await thief.getAttribute('data-x')), Number(await thief.getAttribute('data-y'))];
/** Where the run leaves its pictures of the TV and of the lookout's phone, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

/** The buildings the host picks from: how many guards walk the first vault, and from the stairs onto a cell a guard walks over in each of the three. */
const BUILDINGS: Array<{ level: string; guards: number; intoTrouble: string[][] }> = [
  { level: 'Museum', guards: 2, intoTrouble: [['down', 'down'], ['down', 'down', 'down', 'right', 'right', 'up'], ['down', 'down', 'right', 'right', 'down', 'down']] },
  { level: 'Bank', guards: 3, intoTrouble: [['down', 'down'], ['down', 'down'], ['down', 'down']] },
  { level: 'Casino', guards: 4, intoTrouble: [['down', 'down'], ['down', 'down'], ['down', 'right', 'right']] },
];

for (const [ups, { level, guards, intoTrouble }] of BUILDINGS.entries()) test(`Heist at the ${level}: the lookout alone sees the guards, thieves sneak by swipe, and three vaults reach the results`, async ({ browser }) => {
  test.setTimeout(300_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  const cy = await openPhone(browser, joinUrl, 'Cy');
  await expectSeats(tv, ['Ann', 'Bob', 'Cy']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'Heist');
  await expect(tv.locator('.home__tile--focus [data-testid="home-level"]')).toHaveText(BUILDINGS.map((building) => building.level));
  for (let i = 0; i < ups; i++) await gesture(ann.getByTestId('gesture'), 'up');
  await expect(tv.locator('.home__tile--focus [data-testid="home-level"][aria-current="true"]')).toHaveText(level);
  await shot(tv, `${ups + 1}-picked`);
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('launch-level')).toHaveText(level);
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'heist');
  await expect(tv.getByTestId('hst')).toHaveAttribute('data-look', level.toLowerCase());

  // Ann is the first lookout: her phone has the guards, the TV has the thieves, and neither has both.
  await expect(tv.getByTestId('hst-lookout')).toContainText('Ann');
  await expect(tv.getByTestId('hst-lookout').locator('.avatar')).toHaveAttribute('data-avatar', looks[0]!);
  const thieves = tv.getByTestId('hst-thief');
  await expect(thieves).toHaveCount(2);
  await expect(thieves.nth(0).locator('.avatar')).toHaveAttribute('data-avatar', looks[1]!);
  await expect(thieves.nth(1).locator('.avatar')).toHaveAttribute('data-avatar', looks[2]!);
  await expect(tv.getByTestId('hst-guard')).toHaveCount(0);
  await expect(ann.getByTestId('hst-pad-guard')).toHaveCount(guards);
  await expect(ann.getByTestId('hst-thief')).toHaveCount(0);
  for (const phone of [bob, cy]) {
    await expect(phone.getByTestId('hst-map')).toHaveCount(0);
    await expect(phone.getByTestId('hst-pad-guard')).toHaveCount(0);
  }
  for (const phone of [ann, bob, cy]) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);

  // A swipe is one step, a tap repeats it, and the arrow keys work too.
  const pad = bob.getByTestId('gesture');
  await expect(tv.getByTestId('hst')).toHaveAttribute('data-phase', 'play', { timeout: 10_000 });
  await expect(pad).toHaveAccessibleName('Swipe to sneak. Tap to step again');
  await gesture(pad, 'right');
  await expect.poll(() => tileOf(thieves.first())).toEqual([2, 1]);
  await gesture(pad);
  await expect.poll(() => tileOf(thieves.first())).toEqual([3, 1]);
  await pad.focus();
  await bob.keyboard.press('ArrowLeft');
  await bob.keyboard.press('ArrowLeft');
  await expect.poll(() => tileOf(thieves.first())).toEqual([1, 1]);

  // The lookout's tap jams the guards, and then the jammer recharges.
  const jammer = ann.getByTestId('gesture');
  await expect(ann.getByText('Tap to jam the guards').first()).toBeVisible();
  await gesture(jammer);
  await expect(ann.getByText('Guards jammed!')).toBeVisible();
  await expect(tv.getByTestId('hst-banner')).toHaveText('Guards jammed!');
  await expect(ann.getByText(/Jammer charging \d/)).toBeVisible({ timeout: 6_000 });

  // Each vault, the thieves stand in a guard's way until three alarms bust them; the lookout passes on each time.
  const phones: Page[] = [ann, bob, cy];
  for (const [round, path] of intoTrouble.entries()) {
    const stage = tv.getByTestId('hst');
    await expect(stage).toHaveAttribute('data-round', `${round}`, { timeout: 20_000 });
    await expect(tv.getByTestId('hst-lookout')).toContainText(['Ann', 'Bob', 'Cy'][round]!);
    await expect(phones[round]!.getByTestId('hst-map')).toBeVisible();
    await expect(stage).toHaveAttribute('data-phase', 'play', { timeout: 10_000 });
    await shot(tv, `${ups + 1}-vault-${round + 1}`);
    await shot(phones[round]!, `${ups + 1}-vault-${round + 1}-lookout`);
    const crew = phones.filter((_, i) => i !== round);
    while ((await stage.getAttribute('data-phase')) === 'play' && (await stage.getAttribute('data-round')) === `${round}`) {
      for (const [i, phone] of crew.entries()) {
        const [x, y] = await tileOf(thieves.nth(i));
        if (x !== 1 || y !== 1) continue;
        for (const dir of path) await gesture(phone.getByTestId('gesture'), dir as 'down');
      }
      await tv.waitForTimeout(150);
    }
    await expect(tv.getByTestId('hst-banner')).toHaveText('Busted!');
    await expect(tv.getByTestId('hst-strikes')).toHaveAttribute('data-strikes', '3');
    // The recap shows where every guard was.
    await expect(tv.getByTestId('hst-guard')).toHaveCount(guards + round);
    await shot(tv, `${ups + 1}-vault-${round + 1}-recap`);
  }
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 20_000 });
});
