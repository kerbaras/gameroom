import { expect } from '@playwright/test';
import { PHONE, expectSeats, gesture, openPhone, openTv, test } from './harness';

const look = (avatar: { animal: number; color: number; outfit: number; accessory: number }) =>
  `${avatar.animal}.${avatar.color}.${avatar.outfit}.${avatar.accessory}`;

test('a player builds a character with swipes before joining, and the TV seats that character', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const context = await browser.newContext(PHONE);
  const start = { animal: 0, color: 0, outfit: 0, accessory: 0 };
  await context.addInitScript((avatar) => {
    if (!localStorage.getItem('gameroom.avatar')) localStorage.setItem('gameroom.avatar', JSON.stringify(avatar));
  }, start);
  const phone = await context.newPage();
  await phone.goto(joinUrl);

  // The wardrobe is all gestures: the join screen still has one button.
  await expect(phone.locator('button')).toHaveCount(1);
  await expect(phone.getByTestId('wardrobe-animal')).toHaveAccessibleName('Animal: Fox. Swipe to change.');
  await gesture(phone.getByTestId('wardrobe-animal'), 'left');
  await gesture(phone.getByTestId('wardrobe-color'), 'right');
  await gesture(phone.getByTestId('wardrobe-outfit'));
  await expect(phone.getByTestId('wardrobe-animal')).toHaveAccessibleName('Animal: Frog. Swipe to change.');
  const built = { animal: 1, color: 7, outfit: 1, accessory: 0 };
  await expect(phone.locator('.wardrobe__me .avatar')).toHaveAttribute('data-avatar', look(built));

  await phone.getByLabel('Your name').fill('Ann');
  await phone.getByRole('button', { name: 'Join' }).tap();
  await expectSeats(tv, ['Ann']);
  await expect(tv.getByTestId('seat').locator('.avatar')).toHaveAttribute('data-avatar', look(built));
  await expect(phone.locator('.me .avatar')).toHaveAttribute('data-avatar', look(built));

  // The seat keeps the character through a reload.
  await phone.reload();
  await expect(phone.locator('.me .avatar')).toHaveAttribute('data-avatar', look(built));
});

test('a second player who picks a taken colour gets a free one, and can change their look while waiting', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const same = { animal: 2, color: 4, outfit: 0, accessory: 0 };
  const phones = [];
  for (const name of ['Ann', 'Bob']) {
    const context = await browser.newContext(PHONE);
    await context.addInitScript((avatar) => localStorage.setItem('gameroom.avatar', JSON.stringify(avatar)), same);
    const phone = await context.newPage();
    await phone.goto(joinUrl);
    await phone.getByLabel('Your name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).tap();
    await expect(phone.locator('.me')).toBeVisible();
    phones.push(phone);
  }
  const seats = tv.getByTestId('seat').locator('.avatar');
  await expect(seats.nth(0)).toHaveAttribute('data-avatar', look(same));
  await expect(seats.nth(1)).toHaveAttribute('data-avatar', look({ ...same, color: 0 }));

  // Bob is a guest: his waiting screen is the wardrobe, and the TV follows it.
  await gesture(phones[1]!.getByTestId('wardrobe-accessory'), 'left');
  await expect(seats.nth(1)).toHaveAttribute('data-avatar', look({ ...same, color: 0, accessory: 1 }));
  await expect(phones[1]!.locator('button')).toHaveCount(0);

  // The colour row steps over Ann's colour instead of stopping at it.
  const color = phones[1]!.getByTestId('wardrobe-color');
  for (const next of [1, 2, 3, 5]) {
    await gesture(color, 'left');
    await expect(seats.nth(1)).toHaveAttribute('data-avatar', look({ ...same, color: next, accessory: 1 }));
  }
  await gesture(color, 'right');
  await expect(seats.nth(1)).toHaveAttribute('data-avatar', look({ ...same, color: 3, accessory: 1 }));
});
