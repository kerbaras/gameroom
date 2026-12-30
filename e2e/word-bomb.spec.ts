import { expect, test, type Page } from '@playwright/test';
import { WORDS } from '@tapup/games/word-bomb/words';
import { PHONE, chooseGame, gesture, openTv } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 1, color: 3, outfit: 2, accessory: 3 } },
  { name: 'Cleo', avatar: { animal: 3, color: 2, outfit: 4, accessory: 2 } },
];
const look = (avatar: (typeof CAST)[number]['avatar']) => Object.values(avatar).join('.');

test('each player stands under the bomb as the avatar they built, through to the results', async ({ browser }) => {
  test.setTimeout(180_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const { name, avatar } of CAST) {
    const context = await browser.newContext(PHONE);
    await context.addInitScript((saved) => localStorage.setItem('gameroom.avatar', JSON.stringify(saved)), avatar);
    const phone = await context.newPage();
    await phone.goto(joinUrl);
    await phone.getByLabel('Your name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).tap();
    await expect(phone.locator('.me')).toBeVisible();
    phones.push(phone);
  }
  await chooseGame(phones[0]!, 'Word Bomb');
  await gesture(phones[0]!.getByTestId('gesture'));

  const stage = tv.locator('.wb');
  // The game seats players in its own order, so each seat is found by the name on it.
  const seat = (i: number) => tv.getByTestId('wb-player').filter({ hasText: CAST[i]!.name });
  await expect(tv.getByTestId('wb-player')).toHaveCount(CAST.length, { timeout: 10_000 });
  for (const [i, { name, avatar }] of CAST.entries()) {
    const sprite = seat(i).locator('.avatar');
    await expect(sprite).toHaveAttribute('data-avatar', look(avatar));
    await expect(sprite).toHaveAccessibleName(name);
  }

  // Ann always answers; the others let the fuse burn until they are out.
  const used = new Set<string>();
  const turn = tv.locator('[data-testid="wb-player"][data-pose="turn"] .wb__name');
  const holder = async () => {
    for (;;) {
      if ((await stage.getAttribute('data-phase')) === 'done') return -1;
      const name = (await turn.count()) ? await turn.innerText() : '';
      const i = CAST.findIndex((player) => player.name === name);
      if (i >= 0) return i;
      await tv.waitForTimeout(100);
    }
  };
  for (let i = await holder(); i >= 0; i = await holder()) {
    // The call names whoever holds the bomb, with their face.
    await expect(tv.getByTestId('wb-call').locator('.avatar')).toHaveAttribute('data-avatar', look(CAST[i]!.avatar));
    await expect(tv.getByTestId('wb-bomb').locator('[data-sprite="bomb"]')).toBeVisible();
    if (i === 0) {
      const prompt = (await tv.getByTestId('wb-prompt').innerText()).toLowerCase();
      const word = [...WORDS].find((w) => w.includes(prompt) && !used.has(w))!;
      used.add(word);
      await expect(phones[0]!.getByTestId('controller-big')).toHaveText(prompt.toUpperCase());
      const field = phones[0]!.getByTestId('controller-field');
      await field.fill(word);
      await field.press('Enter');
      await expect(seat(0)).not.toHaveAttribute('data-pose', 'turn');
    } else {
      await expect(seat(i)).toHaveAttribute('data-pose', /hit|out/, { timeout: 30_000 });
      await expect(stage).not.toHaveAttribute('data-phase', 'boom', { timeout: 10_000 });
    }
  }

  await expect(seat(0)).toHaveAttribute('data-pose', 'win');
  await expect(seat(1)).toHaveAttribute('data-pose', 'out');
  await expect(seat(2)).toHaveAttribute('data-pose', 'out');
  // The trophies beside the winner and the lives under each player are the sprite kit's.
  await expect(tv.getByTestId('wb-bomb').locator('[data-sprite="trophy"]')).toHaveCount(2);
  await expect(seat(0).locator('[data-sprite="heart"]')).toHaveCount(3);
  await expect(seat(0).locator('[data-sprite="coin"]')).toBeVisible();
  const champ = tv.getByTestId('wb-bomb').locator('.avatar');
  await expect(champ).toHaveAttribute('data-avatar', look(CAST[0]!.avatar));
  await expect(champ).toHaveAccessibleName('Ann');
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 10_000 });
});
