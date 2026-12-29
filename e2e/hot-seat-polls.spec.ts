import { expect, test, type Page } from '@playwright/test';
import { PHONE, chooseGame, gesture, openTv } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 1, color: 3, outfit: 2, accessory: 3 } },
  { name: 'Cleo', avatar: { animal: 3, color: 2, outfit: 4, accessory: 2 } },
];
const look = (avatar: (typeof CAST)[number]['avatar']) => Object.values(avatar).join('.');

test('each player stands on their podium as the avatar they built, through to the results', async ({ browser }) => {
  test.setTimeout(120_000);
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
  await chooseGame(phones[0]!, 'Hot Seat Polls');
  await gesture(phones[0]!.getByTestId('gesture'));

  const seats = tv.getByTestId('hs-row');
  for (let round = 1; round <= 6; round++) {
    await expect(tv.getByText(`Round ${round}/6`)).toBeVisible({ timeout: 15_000 });
    await expect(seats).toHaveCount(CAST.length);
    for (const [i, { name, avatar }] of CAST.entries()) {
      const sprite = seats.nth(i).locator('.avatar');
      await expect(sprite).toHaveAttribute('data-avatar', look(avatar));
      await expect(sprite).toHaveAccessibleName(name);
    }
    // Every phone opens on the player after its own: Ann's card is Bob, and it wears Bob's avatar.
    await expect(phones[0]!.getByTestId('hs-card').locator('.avatar')).toHaveAttribute('data-avatar', look(CAST[1]!.avatar));
    // Ann and Cleo vote for Bob, Bob for Cleo, so Bob takes the hot seat every round. Cleo's card opens on Ann and stays where she leaves it.
    if (round === 1) await gesture(phones[2]!.getByTestId('hs-card'), 'left');
    for (const phone of phones) await phone.getByRole('button', { name: /^Vote for/ }).tap();
    await expect(tv.getByTestId('hs-verdict')).toContainText('Bob');
    await expect(tv.locator('.hs-seat--hot .avatar')).toHaveAttribute('data-avatar', look(CAST[1]!.avatar));
  }
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 15_000 });
});
