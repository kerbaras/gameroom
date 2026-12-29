import { expect, test } from '@playwright/test';
import { PHONE, buttonCount, chooseGame, expectSeats, gesture, openTv } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 2 } },
  { name: 'Bob', avatar: { animal: 3, color: 2, outfit: 4, accessory: 0 } },
];
const look = ({ animal, color, outfit, accessory }: (typeof CAST)[number]['avatar']) =>
  `${animal}.${color}.${outfit}.${accessory}`;

test('Burrow Blast: each player is the character they built, on the TV and on their own phone', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const phones = [];
  for (const { name, avatar } of CAST) {
    const context = await browser.newContext(PHONE);
    await context.addInitScript((built) => localStorage.setItem('gameroom.avatar', JSON.stringify(built)), avatar);
    const phone = await context.newPage();
    await phone.goto(joinUrl);
    await phone.getByLabel('Your name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).tap();
    phones.push(phone);
  }
  await expectSeats(tv, ['Ann', 'Bob']);

  await chooseGame(phones[0]!, 'Burrow Blast');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'burrow-blast');

  for (const [i, { name, avatar }] of CAST.entries()) {
    const onTv = tv.getByTestId('bb-mole').nth(i).locator('.avatar');
    await expect(onTv).toHaveAttribute('data-avatar', look(avatar));
    await expect(onTv).toHaveAccessibleName(name);
    // Drawn at character size on the hill, not stretched over the scene.
    const box = (await onTv.boundingBox())!;
    expect(box.width).toBeGreaterThan(60);
    expect(box.width).toBeLessThan(120);
    await expect(tv.locator('.bb__chip').nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look(avatar));
    await expect(phones[i]!.getByTestId('bb-dial').locator('.avatar')).toHaveAttribute('data-avatar', look(avatar));
    // Each seat fights with its own weapon from the sprite kit, the same one on the TV and in the player's hand.
    const gear = ['rocketPod', 'cherryBomb'][i]!;
    await expect(tv.getByTestId('bb-mole').nth(i).getByTestId('bb-gear')).toHaveAttribute('data-gear', gear);
    await expect(phones[i]!.getByTestId('bb-dial').getByTestId('bb-gear')).toHaveAttribute('data-gear', gear);
    expect(await buttonCount(phones[i]!)).toBeLessThanOrEqual(2);
  }

  // A shot is the firing seat's own projectile, and it ends in a kit effect.
  const dial = (await phones[0]!.getByTestId('bb-dial').boundingBox())!;
  await phones[0]!.touchscreen.tap(dial.x + dial.width * 0.6, dial.y + dial.height * 0.45);
  await phones[0]!.getByRole('button', { name: 'Fire!' }).tap();
  await expect(tv.getByTestId('bb-shot')).toHaveAttribute('data-gear', 'rocketPod');
});
