import { expect, test, type Page } from '@playwright/test';
import { PHONE, chooseGame, gesture, openTv } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 1, color: 3, outfit: 2, accessory: 3 } },
  { name: 'Cleo', avatar: { animal: 3, color: 2, outfit: 4, accessory: 2 } },
];
const look = (i: number) => Object.values(CAST[i]!.avatar).join('.');

async function guess(phone: Page, text: string) {
  await phone.getByLabel('Your guess').fill(text);
  await phone.getByRole('button', { name: 'Guess' }).tap();
}

test('each player stands by the board as the avatar they built, through to the results', async ({ browser }) => {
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
  await chooseGame(phones[0]!, 'Sketch and Guess');
  await gesture(phones[0]!.getByTestId('gesture'));

  const status = tv.getByTestId('sg-status');
  const actors = tv.getByTestId('sg-actor');
  // Three players draw twice each.
  for (let turn = 0; turn < 6; turn++) {
    await expect(status).toContainText('is picking a word', { timeout: 15_000 });
    await expect(actors).toHaveCount(CAST.length);
    for (const [i, { name }] of CAST.entries()) {
      const sprite = actors.nth(i).locator('.avatar');
      await expect(sprite).toHaveAttribute('data-avatar', look(i));
      await expect(sprite).toHaveAccessibleName(name);
    }
    const said = await status.innerText();
    const d = CAST.findIndex(({ name }) => said.includes(name));
    const [first, second] = [0, 1, 2].filter((i) => i !== d) as [number, number];
    await expect(actors.nth(d)).toHaveAttribute('data-action', 'look');

    await phones[d]!.getByRole('button', { name: 'Draw this' }).tap();
    const word = await phones[d]!.getByTestId('sg-draw-word').locator('b').innerText();
    await expect(actors.nth(d)).toHaveAttribute('data-action', 'ready');
    await expect(actors.nth(first)).toHaveAttribute('data-action', 'idle');

    // A wrong guess is said by the guesser's own avatar; a right one makes them cheer.
    await guess(phones[second]!, 'no idea');
    await expect(tv.locator('.sg__guess--wrong .avatar').last()).toHaveAttribute('data-avatar', look(second));
    await guess(phones[first]!, word);
    await expect(actors.nth(first)).toHaveAttribute('data-action', 'cheer');

    await guess(phones[second]!, word);
    await expect(status).toHaveText('The word was');
    await expect(actors.nth(d)).toHaveAttribute('data-action', 'win');
    await expect(actors.nth(second)).toHaveAttribute('data-action', 'win');
  }
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 15_000 });
});
