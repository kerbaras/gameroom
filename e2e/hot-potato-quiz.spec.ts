import { expect, test, type Page } from '@playwright/test';
import { QUESTIONS } from '../packages/games/hot-potato-quiz/questions';
import { buttonCount, chooseGame, gesture, openPhone, openTv } from './harness';

const NAMES = ['Ann', 'Bob', 'Cy', 'Dee'];
const DIRS = ['left', 'up', 'right'] as const;
const surface = (phone: Page) => phone.getByTestId('gesture');

test('Hot Potato Quiz: one phone gets the choices, the others swipe what was shouted, and the potato goes around to the results', async ({ browser }) => {
  test.setTimeout(240_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of NAMES) phones.push(await openPhone(browser, joinUrl, name));
  await expect(tv.getByTestId('seat')).toHaveCount(4);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(phones[0]!, 'Hot Potato Quiz');
  await gesture(surface(phones[0]!));

  const seats = tv.getByTestId('hpq-seat');
  await expect(seats).toHaveCount(4);
  for (const [i, look] of looks.entries()) await expect(seats.nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);

  const stage = tv.locator('.hpq');
  for (let round = 1; round <= 12; round++) {
    await expect(tv.locator('.hpq__round')).toHaveText(`${round} / 12`, { timeout: 10_000 });
    await expect(stage).toHaveAttribute('data-phase', 'shout', { timeout: 10_000 });
    const holder = await seats.evaluateAll((els) => els.findIndex((el) => el.getAttribute('data-holder') === 'true'));
    const question = await tv.getByTestId('hpq-question').innerText();
    const [, right, ...wrong] = QUESTIONS.find(([q]) => q === question)!;

    // The holder reads each choice off their own phone and taps on; nobody else can see it.
    const said: string[] = [];
    for (let i = 0; i < 3; i++) {
      await expect(phones[holder]!.locator('.hpq-pad__said [data-on="true"]')).toHaveCount(i + 1);
      said.push(await phones[holder]!.getByTestId('hpq-big').innerText());
      if (round === 1) {
        for (const page of [tv, ...phones.filter((_, p) => p !== holder)]) await expect(page.getByText(said[i]!, { exact: true })).toHaveCount(0);
      }
      if (i < 2) await gesture(surface(phones[holder]!));
    }
    expect([...said].sort()).toEqual([right, ...wrong].sort());
    if (round === 1) for (const phone of phones) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);

    // The player after the holder gets it wrong, so the potato goes to them.
    const next = (holder + 1) % 4;
    for (const [i, phone] of phones.entries()) {
      if (i !== holder) await gesture(surface(phone), DIRS[said.indexOf(i === next ? wrong[0]! : right)]);
    }
    await expect(tv.locator('[data-testid="hpq-seat"][data-answered="true"]')).toHaveCount(3);
    await gesture(surface(phones[holder]!), 'up');
    await expect(stage).toHaveAttribute('data-phase', 'reveal', { timeout: 5_000 });
    await expect(tv.locator('[data-testid="hpq-slot"][data-state="right"]')).toHaveText(right);
    await expect(seats.nth(next)).toHaveAttribute('data-holder', 'true');
  }

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 15_000 });
  await expect(tv.getByTestId('result')).toHaveCount(4);
});
