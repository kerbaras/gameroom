import { expect, type Page } from '@playwright/test';
import { QUESTIONS } from '@tapup/games/hot-potato-quiz/questions';
import { buttonCount, chooseGame, gesture, openPhone, openTv, test } from './harness';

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
      await expect(tv.locator('[data-testid="hpq-slot"]').nth(i)).toHaveAttribute('data-state', 'now');
      const big = phones[holder]!.getByTestId('controller-big');
      // The TV and the phone hear of a new choice on links of their own.
      await expect(big).not.toHaveText(said.at(-1) ?? 'Hot potato!');
      said.push(await big.innerText());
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

// Twelve of the widest letters, and twelve characters wider than any letter.
const LONGEST = { letters: ['WWWWWWWWWWWW', 'MMMMMMMMMMMM'], wide: ['‱'.repeat(12), 'Ǆ'.repeat(12)] };

for (const [kind, names] of Object.entries(LONGEST)) {
  test(`Hot Potato Quiz: the call is never cut, even when it names two players with the longest names in ${kind}`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { tv, joinUrl } = await openTv(browser);
    const phones: Page[] = [];
    for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
    await expect(tv.getByTestId('seat')).toHaveCount(2);
    await chooseGame(phones[0]!, 'Hot Potato Quiz');
    await gesture(surface(phones[0]!));

    // Nobody plays, so the calls run from the start to the potato blowing up, which names both players.
    const call = tv.getByTestId('hpq-call');
    const seen: string[] = [];
    while (!seen.at(-1)?.startsWith('Kaboom')) {
      await expect(call).not.toHaveText(seen.at(-1) ?? '', { timeout: 45_000 });
      seen.push(await call.innerText());
      const box = await call.evaluate((el) => {
        const edges = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return {
          cut: el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight,
          clear: top >= 0 && left >= edges('.hpq__title')!.right && right <= (edges('.hpq__round')?.left ?? innerWidth) && bottom <= edges('.hpq__card')!.top,
        };
      });
      expect(box, seen.at(-1)).toEqual({ cut: false, clear: true });
    }
    expect(names.map((name) => `${name} starts with the potato`)).toContain(seen[0]);
    expect(names.map((name, i) => `Kaboom, ${name}! ${names[1 - i]} is next`)).toContain(seen.at(-1));
  });
}
