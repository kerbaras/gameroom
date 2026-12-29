import { expect, test, type Page } from '@playwright/test';
import { PHONE, chooseGame, gesture, openTv } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 1, color: 3, outfit: 2, accessory: 3 } },
  { name: 'Cleo', avatar: { animal: 3, color: 2, outfit: 4, accessory: 2 } },
];
const look = (name: string) => Object.values(CAST.find((player) => player.name === name)!.avatar).join('.');

test('each player is the avatar they built: in turn, on the scores and on the pairs they find, through to the results', async ({ browser }) => {
  test.setTimeout(180_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const { name, avatar } of CAST) {
    const context = await browser.newContext(PHONE);
    await context.addInitScript((built) => localStorage.setItem('gameroom.avatar', JSON.stringify(built)), avatar);
    const phone = await context.newPage();
    await phone.goto(joinUrl);
    await phone.getByLabel('Your name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).tap();
    await expect(phone.locator('.me')).toBeVisible();
    phones.push(phone);
  }
  await chooseGame(phones[0]!, 'Memory Match');
  await gesture(phones[0]!.getByTestId('gesture'));

  const scores = tv.getByTestId('mm-score');
  await expect(scores).toHaveCount(CAST.length);
  for (const [i, { name }] of CAST.entries()) {
    await expect(scores.nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look(name));
    await expect(scores.nth(i).locator('.avatar')).toHaveAccessibleName(name);
  }

  const cards = tv.locator('.mm-card');
  const total = await cards.count();
  const columns = total / 4;
  /** The face of every card that has been seen, by its place on the table. */
  const seen = new Map<number, string>();

  /** Swipes the phone in turn to a card, the way a player does, and flips it. */
  const flip = async (phone: Page, card: number) => {
    const board = phone.locator('.mm-pad__board');
    const keys = phone.getByTestId('mm-key');
    for (;;) {
      const at = await keys.evaluateAll((all) => all.findIndex((key) => key.classList.contains('mm-key--cursor')));
      if (at === card) break;
      const across = (card % columns) - (at % columns);
      const down = Math.floor(card / columns) - Math.floor(at / columns);
      await gesture(board, across > 0 ? 'right' : across < 0 ? 'left' : down > 0 ? 'down' : 'up');
    }
    await gesture(board);
    await expect(cards.nth(card)).toContainClass('mm-card--up');
    seen.set(card, (await cards.nth(card).locator('.mm-card__sprite').getAttribute('alt'))!);
  };

  for (let turn = 0; turn < total * 2; turn++) {
    await expect(tv.locator('.mm__board--miss')).toHaveCount(0, { timeout: 10_000 });
    if (await tv.getByText('All pairs found!').count()) break;
    const name = (await tv.locator('.mm__status b').innerText()).trim();
    const phone = phones[CAST.findIndex((player) => player.name === name)]!;
    await expect(phone.locator('.mm-pad__status--go')).toBeVisible();

    // The player in turn stands in the turn panel and at the card their phone points at.
    await expect(tv.locator('.mm__turn .avatar')).toHaveAttribute('data-avatar', look(name));
    await expect(tv.getByTestId('mm-cursor').locator('.mm-card__pointer')).toHaveAttribute('data-avatar', look(name));

    const won = await cards.evaluateAll((all) => all.map((card) => card.classList.contains('mm-card--won')));
    const open = [...won.keys()].filter((i) => !won[i]);
    const twin = (i: number) => open.find((j) => j !== i && seen.get(j) === seen.get(i));
    const first = open.find((i) => seen.has(i) && twin(i) !== undefined) ?? open.find((i) => !seen.has(i))!;
    await flip(phone, first);
    const second = twin(first) ?? open.find((i) => i !== first && !seen.has(i)) ?? open.find((i) => i !== first)!;
    await flip(phone, second);

    if (seen.get(first) === seen.get(second)) {
      // Whoever found the pair stands on both of its cards.
      for (const card of [first, second]) {
        await expect(cards.nth(card).locator('.mm-card__owner')).toHaveAttribute('data-avatar', look(name));
      }
    }
  }

  await expect(tv.getByTestId('mm-status')).toHaveText('All pairs found!');
  await expect(tv.locator('.mm-card__owner')).toHaveCount(total);
  await expect(tv.locator('.mm__winners .avatar').first()).toBeVisible();
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 10_000 });
});
