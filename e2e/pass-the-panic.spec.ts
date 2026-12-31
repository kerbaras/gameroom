import { expect, type Page } from '@playwright/test';
import { buttonCount, chooseGame, gesture, openPhone, openTv, test, textsOf } from './harness';

const NAMES = ['Ann', 'Bob', 'Cy', 'Dee'];
/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png` });
};
const big = (phone: Page) => phone.getByTestId('controller-big');

test('Pass the Panic: four players swipe the bomb along the row, deflect it, and play down to the results', async ({ browser }) => {
  test.setTimeout(150_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of NAMES) phones.push(await openPhone(browser, joinUrl, name));
  await expect(tv.getByTestId('seat')).toHaveCount(4);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(phones[0]!, 'Pass the Panic');
  await gesture(phones[0]!.getByTestId('gesture'));

  // Everyone stands in the row as the character they built, and the phone is one gesture surface.
  const seats = tv.getByTestId('ptp-seat');
  await expect(seats).toHaveCount(4);
  for (const [i, look] of looks.entries()) await expect(seats.nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  for (const phone of phones) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);
  await expect(tv.getByTestId('ptp-bomb')).toBeVisible();
  await expect(tv.locator('.ptp__bat')).toBeVisible();

  // The holder swipes right: the bomb lands on the next player along.
  await expect(tv.locator('.ptp')).toHaveAttribute('data-phase', 'play', { timeout: 8_000 });
  await expect(tv.locator('.ptp__bat')).toHaveCount(0);
  const first = await seats.evaluateAll((els) => els.findIndex((el) => ['hold', 'panic'].includes(el.getAttribute('data-pose')!)));
  expect(first).toBeGreaterThanOrEqual(0);
  await expect(big(phones[first]!)).toHaveText(/Pass/);
  // The holder's phone names both neighbours; every other phone says it is safe.
  await expect(phones[first]!.locator('.controller__note')).toHaveText(`← ${NAMES[(first + 3) % 4]} · ${NAMES[(first + 1) % 4]} →`);
  for (const [i, phone] of phones.entries()) if (i !== first) await expect(big(phone)).toHaveText('Safe');
  await gesture(phones[first]!.getByTestId('gesture'), 'right');
  const second = (first + 1) % 4;
  await expect(seats.nth(second)).toHaveAttribute('data-pose', /hold|panic/, { timeout: 4_000 });

  // They throw it back, and the first player taps to deflect it: it returns to the thrower.
  // The bomb is in the air for half a second, so the phone is watched from before the throw.
  const calls = await textsOf(tv.getByTestId('ptp-call'));
  const deflect = phones[first]!
    .waitForFunction(() => document.querySelector('[data-testid="controller-big"]')?.textContent === 'Incoming!')
    .then(() => gesture(phones[first]!.getByTestId('gesture')));
  await gesture(phones[second]!.getByTestId('gesture'), 'left');
  await deflect;
  await expect(seats.nth(first).locator('.ptp__badge')).toHaveAttribute('data-ready', 'false');
  await expect(seats.nth(second).locator('.ptp__badge')).toHaveAttribute('data-ready', 'true');
  await expect(seats.nth(second)).toHaveAttribute('data-pose', /hold|panic|boom/, { timeout: 4_000 });
  // The TV says so only while the bomb flies back, which is over by the time a busy machine looks.
  expect(await calls()).toContainEqual(expect.stringMatching(/Deflected/));

  // Nobody passes again: three bombs go off, one player is left, and the results come up.
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 120_000 });
  await expect(tv.getByTestId('result')).toHaveCount(4);
});

for (const [swipesUp, level, sky, bombs] of [[0, 'classic', 'dusk', 1], [1, 'short-fuse', 'blaze', 1], [2, 'double-trouble', 'night', 2]] as const) {
  test(`Pass the Panic: ${level} is played from the level the host picked, with the same swipe and tap`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { tv, joinUrl } = await openTv(browser);
    const phones: Page[] = [];
    for (const [i, name] of [...NAMES, 'Eli'].entries()) {
      // The same five on every level, so their pictures compare.
      const look = { animal: i, color: (i * 3) % 8, outfit: i + 1, accessory: i };
      phones.push(await openPhone(browser, joinUrl, name, undefined, false, async (phone) => {
        await phone.addInitScript((look) => localStorage.setItem('gameroom.avatar', JSON.stringify(look)), look);
      }));
    }
    await expect(tv.getByTestId('seat')).toHaveCount(5);
    const ann = phones[0]!.getByTestId('gesture');
    await chooseGame(phones[0]!, 'Pass the Panic');
    for (let i = 0; i < swipesUp; i++) await gesture(ann, 'up');
    await gesture(ann);

    const stage = tv.locator('.ptp');
    await expect(stage).toHaveAttribute('data-sky', sky);
    await expect(tv.getByTestId('ptp-bomb')).toHaveCount(bombs);
    await expect(tv.locator('.ptp__bat')).toHaveCount(bombs);
    await expect(ann).toHaveAccessibleName('Swipe to pass. Tap to deflect');
    await tv.waitForTimeout(2_000);
    await shot(tv, `pass-the-panic-${level}-delivery`);
    await expect(stage).toHaveAttribute('data-phase', 'play', { timeout: 8_000 });

    // Everyone who holds a bomb throws it on, for three throws each.
    const seats = tv.getByTestId('ptp-seat');
    const holders = () => seats.evaluateAll((els) => els.flatMap((el, i) => (['hold', 'panic'].includes(el.getAttribute('data-pose')!) ? [i] : [])));
    for (let throws = 0; throws < 3; throws++) {
      await expect.poll(async () => (await holders()).length).toBe(bombs);
      const from = await holders();
      for (const i of from) await gesture(phones[i]!.getByTestId('gesture'), 'right');
      await expect.poll(holders).not.toEqual(from);
      if (throws === 0) await shot(tv, `pass-the-panic-${level}-throw`);
    }
    await expect.poll(async () => (await holders()).length).toBe(bombs);
    await shot(tv, `pass-the-panic-${level}-hold`);

    // The first blast. With two bombs the other one is still going round, and another blast ends the round.
    const blast = tv.locator('.ptp__blast');
    await expect(blast).toHaveCount(1, { timeout: 30_000 });
    await shot(tv, `pass-the-panic-${level}-blast`);
    await expect(stage).toHaveAttribute('data-phase', bombs === 2 ? 'play' : 'boom');
    if (bombs === 2) {
      await expect(tv.getByTestId('ptp-bomb')).toHaveCount(1);
      await expect(stage).toHaveAttribute('data-phase', 'boom', { timeout: 30_000 });
    }
    await expect(tv.locator('.ptp__round')).toHaveText('Round 2', { timeout: 8_000 });
    await expect(tv.locator('.ptp__seat[data-pose="out"]')).toHaveCount(bombs);

    // Nobody passes again: with two bombs a round the five are down to one a round sooner.
    await expect(tv.getByTestId('results')).toBeVisible({ timeout: 120_000 });
    await expect(tv.getByTestId('result')).toHaveCount(5);
  });
}
