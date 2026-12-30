import { expect, test, type Locator, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

/** The phone shows the hider the vault mirrored along its diagonal, so their swipes are mirrored too. */
const TURNED = { right: 'down', down: 'right' } as const;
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
  const states = await Promise.all(phones.map((phone) => phone.getByTestId('gesture').getAttribute('data-state')));
  const hider = phones[states.indexOf('hiding')]!;
  const seekers = phones.filter((phone) => phone !== hider);
  expect(states.filter((state) => state === 'waiting')).toHaveLength(2);
  await expect(hider.getByTestId('sd-vault')).toBeVisible();
  for (const seeker of seekers) await expect(seeker.getByTestId('sd-vault')).toHaveCount(0);

  // The hider runs right to a wall, then down to one. Seekers cannot move yet.
  const lights = tv.locator('[data-testid="sd-player"][data-role="seeker"]');
  const home = await tileOf(lights.first());
  await gesture(seekers[0]!.getByTestId('gesture'), 'right');
  for (const dir of ['right', 'down'] as const) {
    await gesture(hider.getByTestId('gesture'), TURNED[dir]);
    await hider.waitForTimeout(3_200);
  }
  expect(await tileOf(lights.first())).toBe(home);
  await expect(hider.getByTestId('gesture')).toHaveAttribute('data-state', 'hidden', { timeout: 10_000 });
  for (const seeker of seekers) await expect(seeker.getByTestId('gesture')).toHaveAttribute('data-state', /seeking|squeezed/);

  // Both seekers take the same way and squeeze in, which ends the round.
  for (const seeker of seekers) await gesture(seeker.getByTestId('gesture'), 'right');
  await tv.waitForTimeout(3_200);
  for (const seeker of seekers) await gesture(seeker.getByTestId('gesture'), 'down');
  await expect(tv.locator('[data-testid="sd-player"][data-role="squeezed"]')).toHaveCount(2, { timeout: 10_000 });
  await expect(tv.getByTestId('sd-banner')).toHaveText('Packed like sardines!');
  for (const seeker of seekers) await expect(seeker.getByTestId('sd-vault')).toBeVisible();

  // Nobody leaves the lamp in the next rounds, so they end as soon as the lights come on.
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 90_000 });
});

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
