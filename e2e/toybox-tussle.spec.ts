import { expect, test, type Page } from '@playwright/test';
import { PHONE, buttonCount, chooseGame, expectSeats, gesture, openTv } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 1, color: 3, outfit: 2, accessory: 3 } },
  { name: 'Cy', avatar: { animal: 3, color: 2, outfit: 4, accessory: 2 } },
];
const look = (name: string) => Object.values(CAST.find((player) => player.name === name)!.avatar).join('.');

const surface = (phone: Page) => phone.getByTestId('gesture');
const isTurn = async (phone: Page) => (await surface(phone).getAttribute('data-state')) === 'turn';

test('Toybox Tussle: teams take turns dropping toys by swipe and tap, or drawing', async ({ browser }) => {
  test.setTimeout(90_000);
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
  const [ann, bob, cy] = phones as [Page, Page, Page];
  await expectSeats(tv, ['Ann', 'Bob', 'Cy']);

  await chooseGame(ann, 'Toybox Tussle');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'toybox-tussle');
  for (const phone of [ann, bob, cy]) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);

  // Ann and Cy are Red Box, Bob is Blue Box. Ann opens.
  await expect(surface(ann)).toHaveAttribute('data-state', 'turn');
  await expect(surface(bob)).toHaveAttribute('data-state', 'wait');
  await expect(tv.locator('.tt-toy')).toHaveCount(0);

  // Each team's crew is the avatars its players built, in seat order.
  const mates = tv.getByTestId('tt-mate').locator('.avatar');
  for (const [i, name] of ['Ann', 'Cy', 'Bob'].entries()) {
    await expect(mates.nth(i)).toHaveAttribute('data-avatar', look(name));
    await expect(mates.nth(i)).toHaveAccessibleName(name);
  }

  // Swiping down moves the aim to another spot, and the TV follows it.
  const first = await ann.getByTestId('tt-pad-aim').getAttribute('data-node');
  await gesture(surface(ann), 'down');
  const aimed = await ann.getByTestId('tt-pad-aim').getAttribute('data-node');
  expect(aimed).not.toBe(first);
  await expect(tv.getByTestId('tt-cursor')).toHaveAttribute('data-node', aimed!);
  // Ann's avatar stands at the spot she points at.
  await expect(tv.getByTestId('tt-walker')).toHaveAttribute('data-node', aimed!);
  await expect(tv.getByTestId('tt-walker').locator('.avatar')).toHaveAttribute('data-avatar', look('Ann'));

  // A tap drops the picked toy there. A Jelly brings a fresh toy with it.
  const jelly = (await ann.locator('.tt-pad__card--pick').getAttribute('data-toy')) === '2';
  await gesture(surface(ann));
  await expect(tv.locator(`.tt__node[data-node="${aimed}"] .tt-toy--0`)).toBeVisible();
  await expect(ann.getByTestId('tt-pad-card')).toHaveCount(jelly ? 3 : 2);

  // A waiting player's taps do nothing; the turn went to the other team (or stayed with Ann after a Tabby).
  if (await isTurn(bob)) {
    await gesture(surface(ann));
    await expect(tv.locator('.tt-toy')).toHaveCount(1);
    // Bob draws with the one button instead.
    await bob.getByTestId('tt-pad-draw').click();
    await expect(bob.getByTestId('tt-pad-card')).toHaveCount(5);
    await expect(tv.getByTestId('tt-news')).toContainText('Bob drew toys');
    await expect(surface(cy)).toHaveAttribute('data-state', 'turn');
    await expect(tv.getByTestId('tt-walker').locator('.avatar')).toHaveAttribute('data-avatar', look('Cy'));
  }

  // The arrow keys and Enter work too.
  const mover = (await isTurn(ann)) ? ann : cy;
  const toys = await tv.locator('.tt-toy--0').count();
  await surface(mover).focus();
  await mover.keyboard.press('ArrowRight');
  await mover.keyboard.press('Enter');
  await expect(tv.locator('.tt-toy--0')).toHaveCount(toys + 1);
});
