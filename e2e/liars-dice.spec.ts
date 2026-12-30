import { expect, test, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

test("Liar's Dice: the bid is made on the dial, so no phone shows more than two buttons", async ({
  browser,
}) => {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  const built = await Promise.all([ann, bob].map((phone) => phone.locator('.me .avatar').getAttribute('data-avatar')));

  await chooseGame(ann, "Liar's Dice");
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'liars-dice');

  // Every row is the character its player built, and the player to act stands on the bid board too.
  for (const [seat, avatar] of built.entries()) {
    await expect(tv.getByTestId('ld-row').nth(seat).locator('.avatar')).toHaveAttribute('data-avatar', avatar!);
  }
  await expect(tv.getByTestId('ld-turn').locator('.avatar')).toHaveCount(1);
  // The table is set from the sprite kit.
  await expect(tv.locator('[data-sprite="chest"]')).toBeVisible();

  const status = (phone: Page) => phone.getByTestId('ld-pad-status');
  const mine = (phone: Page) => status(phone).innerText().then((text) => text.startsWith('Your turn'));
  const onTurn = async () => {
    await expect.poll(async () => (await mine(ann)) || (await mine(bob))).toBe(true);
    return (await mine(ann)) ? ann : bob;
  };

  // The opener has nothing to challenge. From the second turn on a bid stands, so Liar! is offered:
  // the third turn is the opener's again, and by then the host and the guest have each faced one.
  for (let turn = 0; turn < 3; turn++) {
    const phone = await onTurn();
    await expect(phone.getByRole('button', { name: 'Liar!' })).toHaveCount(turn === 0 ? 0 : 1);
    // Ann is the host: End game is hers alone, and it counts.
    expect(await buttonCount(phone)).toBe((phone === ann ? 1 : 0) + (turn === 0 ? 0 : 1));
    await gesture(phone.getByTestId('ld-dial'));
    await expect(status(phone)).not.toContainText('Your turn');
  }

  // A swipe too short to change the bid is not a tap: the turn stays.
  const short = await onTurn();
  const dial = short.getByTestId('ld-dial');
  const box = (await dial.boundingBox())!;
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  const pointer = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
  await dial.dispatchEvent('pointerdown', { ...pointer, ...at });
  await dial.dispatchEvent('pointermove', { ...pointer, ...at, clientY: at.clientY - 30 });
  await dial.dispatchEvent('pointerup', { ...pointer, ...at, clientY: at.clientY - 30 });
  await short.waitForTimeout(300);
  await expect(status(short)).toContainText('Your turn');

  // Assistive technology activates the dial with a click that no pointer made.
  await dial.evaluate((el) => (el as HTMLElement).click());
  await expect(status(short)).not.toContainText('Your turn');

  const caller = await onTurn();
  await caller.getByRole('button', { name: 'Liar!' }).tap();
  await expect(caller.getByTestId('ld-pad-result')).toBeVisible();
  await expect(tv.locator('[data-sprite="bell"]')).toBeVisible();
});
