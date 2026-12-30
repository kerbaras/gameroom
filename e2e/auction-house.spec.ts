import { expect, type Page } from '@playwright/test';
import { PHONE, buttonCount, chooseGame, gesture, openPhone, openTv, test } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 1, color: 3, outfit: 2, accessory: 3 } },
];
const look = (avatar: (typeof CAST)[number]['avatar']) => Object.values(avatar).join('.');
const dollars = async (target: ReturnType<Page['getByTestId']>) => Number((await target.innerText()).replace(/\D/g, ''));

test('two phones bid in secret by swipes, the TV reveals the sale and what it was worth, through to the results', async ({ browser }) => {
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
  const [ann, bob] = phones as [Page, Page];
  await chooseGame(ann, 'Auction House');
  await gesture(ann.getByTestId('gesture'));

  const bidders = tv.getByTestId('ah-bidder');
  let annTotal = 100;
  for (let lot = 1; lot <= 6; lot++) {
    await expect(tv.getByText(`Lot ${lot}/6`)).toBeVisible({ timeout: 20_000 });
    await expect(bidders).toHaveCount(2);
    for (const [i, { name, avatar }] of CAST.entries()) {
      const sprite = bidders.nth(i).locator('.avatar');
      await expect(sprite).toHaveAttribute('data-avatar', look(avatar));
      await expect(sprite).toHaveAccessibleName(name);
    }
    for (const phone of phones) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);

    // Ann raises twice and comes down once: $10. The TV shows she has not locked in, and never the amount.
    const paddle = ann.getByTestId('gesture');
    const shown = ann.getByTestId('controller-big');
    await expect(ann.getByText(`You have $${110 - lot * 10}`)).toBeVisible();
    await gesture(paddle, 'up');
    await gesture(paddle, 'up');
    await expect(shown).toHaveText('$20');
    await gesture(paddle, 'down');
    await expect(shown).toHaveText('$10');
    await expect(bidders.nth(0).getByTestId('ah-paddle')).toHaveText('…');
    await gesture(paddle, 'right');
    await expect(bidders.nth(0).getByTestId('ah-paddle')).toHaveText('✓');
    await expect(ann.getByText('Locked in', { exact: true })).toBeVisible();
    await expect(tv.getByTestId('ah-result')).toHaveCount(0);

    // Bob passes, with a keyboard.
    await expect(bob.getByTestId('controller-big')).toHaveText('Pass');
    await bob.getByTestId('gesture').press('ArrowRight');

    await expect(bidders.nth(0).getByTestId('ah-paddle')).toHaveText('$10');
    await expect(bidders.nth(1).getByTestId('ah-paddle')).toHaveText('Pass');
    await expect(tv.getByTestId('ah-result')).toContainText('Sold to Ann for $10', { timeout: 10_000 });
    // Her phone keeps the sale to itself until the TV has told the room.
    await expect(ann.getByText('Eyes on the TV…')).toBeVisible();
    await expect(tv.getByTestId('ah-verdict')).toBeVisible({ timeout: 10_000 });
    annTotal += (await dollars(tv.getByTestId('ah-worth'))) - 10;
    await expect(bidders.nth(0).getByTestId('ah-total')).toHaveText(`$${annTotal}`);
    await expect(bidders.nth(1).getByTestId('ah-total')).toHaveText('$100');
    await expect(ann.getByText('You paid $10.')).toBeVisible();
  }
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 20_000 });
});

test('Auction House over sse: a raise that is slow to leave the phone still counts before the lock that follows it', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser, 'sse');
  const ann = await openPhone(browser, joinUrl, 'Ann', 'sse');
  const bob = await openPhone(browser, joinUrl, 'Bob', 'sse');
  await expect(bob.locator('.me')).toBeVisible();
  await chooseGame(ann, 'Auction House');
  await gesture(ann.getByTestId('gesture'));
  const shown = ann.getByTestId('controller-big');
  await expect(shown).toHaveText('Pass');

  await ann.route('**/in?sid=*', async (route) => {
    if (route.request().postData()?.includes('"up"')) await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  const paddle = ann.getByTestId('gesture');
  await gesture(paddle, 'up');
  await gesture(paddle, 'right');
  await expect(tv.getByTestId('ah-bidder').nth(0).getByTestId('ah-paddle')).not.toHaveText('…');
  await expect(shown).toHaveText('$10');
});
