import { expect, type Page } from '@playwright/test';
import { PHONE, buttonCount, chooseGame, expectSeats, gesture, openTv, test } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 1, color: 3, outfit: 2, accessory: 3 } },
  { name: 'Cy', avatar: { animal: 3, color: 2, outfit: 4, accessory: 2 } },
];
const look = (name: string) => Object.values(CAST.find((player) => player.name === name)!.avatar).join('.');

const surface = (phone: Page) => phone.getByTestId('gesture');
const isTurn = async (phone: Page) => (await surface(phone).count()) > 0;

test('Toybox Tussle: three players take turns dropping toys by swipe and tap, or drawing', async ({ browser }) => {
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

  // Everyone has a toy box of their own. Ann opens.
  await expect(tv.locator('.tt__chest')).toHaveCount(3);
  await expect(ann.locator('.controller__note')).toHaveText('Your turn');
  await expect(bob.locator('.controller__note')).toHaveText('Wait for your turn');
  await expect(surface(bob)).toHaveCount(0);
  await expect(tv.locator('.tt__node .tt-toy')).toHaveCount(0);

  // Each panel shows the avatar its player built: Ann and Cy on the left of the mat, Bob on the right.
  const mates = tv.getByTestId('tt-mate').locator('.avatar');
  for (const [i, name] of ['Ann', 'Cy', 'Bob'].entries()) {
    await expect(mates.nth(i)).toHaveAttribute('data-avatar', look(name));
    await expect(mates.nth(i)).toHaveAccessibleName(name);
  }

  // The phone is one card and no button of the game's own: the mat, the spots and the rules are on the TV.
  await expect(ann.getByTestId('tt-pad-card')).toHaveCount(1);
  await expect(ann.locator('.pad__game button')).toHaveCount(0);
  // A waiting phone shows the whole hand, by kind of toy.
  expect(await bob.getByTestId('tt-pad-card').count()).toBeGreaterThan(0);
  await expect(tv.getByTestId('tt-how')).toContainText('pick a toy');

  // The TV shows the toy Ann holds beside her avatar, the spot she points at and the other spots it may go.
  const card = ann.getByTestId('tt-pad-card');
  const held = (await card.getAttribute('data-card'))!;
  await expect(tv.getByTestId('tt-held')).toHaveAttribute('data-toy', held);
  await expect(tv.locator('.tt__node--open')).toHaveCount(2);
  await expect(tv.getByTestId('tt-walker').locator('.avatar').first()).toHaveAttribute('data-avatar', look('Ann'));

  // Swiping up or down moves the aim to another spot, and the TV follows it.
  const first = await card.getAttribute('data-node');
  await gesture(surface(ann), 'down');
  await expect(card).not.toHaveAttribute('data-node', first!);
  const aimed = (await card.getAttribute('data-node'))!;
  await expect(tv.getByTestId('tt-cursor')).toHaveAttribute('data-node', aimed);
  await expect(tv.getByTestId('tt-walker')).toHaveAttribute('data-node', aimed);

  // Swiping sideways goes through the cards: each different toy once, then the bag, where Ann stands at her toy box.
  const dots = await ann.getByTestId('tt-pad-dot').count();
  for (let i = 1; i < dots; i++) await gesture(surface(ann), 'right');
  await expect(card).toHaveAttribute('data-card', 'bag');
  await expect(tv.getByTestId('tt-held')).toHaveAttribute('data-toy', 'bag');
  await expect(tv.getByTestId('tt-held')).toHaveText('+2');
  await expect(tv.locator('.tt__node--box0')).toHaveAttribute('data-node', (await tv.getByTestId('tt-walker').getAttribute('data-node'))!);
  await gesture(surface(ann), 'right');
  await expect(card).toHaveAttribute('data-card', held);
  await expect(tv.getByTestId('tt-held')).toHaveAttribute('data-toy', held);

  // A tap drops the held toy on the aimed spot.
  const spot = (await card.getAttribute('data-node'))!;
  await gesture(surface(ann));
  await expect(tv.locator(`.tt__node[data-node="${spot}"] .tt-toy--0`)).toBeVisible();

  // A waiting player has nothing to touch; the turn went to Bob (or stayed with Ann after a Tabby).
  if (await isTurn(bob)) {
    await expect(surface(ann)).toHaveCount(0);
    // Bob draws by tapping the bag card, the last one in his hand.
    await gesture(surface(bob), 'left');
    await expect(bob.getByTestId('tt-pad-card')).toHaveAttribute('data-card', 'bag');
    await gesture(surface(bob));
    await expect(tv.getByTestId('tt-news')).toContainText('Bob drew toys');
    await expect(tv.getByTestId('tt-mate').nth(2).locator('i')).toHaveText('5');
    await expect(surface(cy)).toHaveCount(1);
    await expect(tv.getByTestId('tt-walker').locator('.avatar').first()).toHaveAttribute('data-avatar', look('Cy'));
  }

  // The arrow keys and Enter work too.
  const mover = (await isTurn(ann)) ? ann : cy;
  const theirs = tv.locator(`.tt__node .tt-toy--${mover === ann ? 0 : 2}`);
  const toys = await theirs.count();
  // After a Tabby it is still Ann's go, and a tap right behind her last one would be taken for a double tap.
  await mover.waitForTimeout(600);
  await surface(mover).focus();
  await mover.keyboard.press('ArrowDown');
  await mover.keyboard.press('Enter');
  await expect(theirs).toHaveCount(toys + 1);
});
