import { expect, test, type Page } from '@playwright/test';
import { PHONE, buttonCount, chooseGame, gesture, openPhone, openTv } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 1, color: 3, outfit: 2, accessory: 3 } },
  { name: 'Cleo', avatar: { animal: 3, color: 2, outfit: 4, accessory: 2 } },
];
const look = (avatar: (typeof CAST)[number]['avatar']) => Object.values(avatar).join('.');

/** A swipe up on the card in one step: the last vote takes the card away, so a locator would wait for the next round's card to lift the finger. */
const swipeUp = (phone: Page) =>
  phone.getByTestId('gesture').evaluate((card) => {
    const box = card.getBoundingClientRect();
    const at = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: box.x + box.width / 2 };
    const y = box.y + box.height / 2;
    card.dispatchEvent(new PointerEvent('pointerdown', { ...at, clientY: y }));
    card.dispatchEvent(new PointerEvent('pointermove', { ...at, clientY: y - 80 }));
    card.dispatchEvent(new PointerEvent('pointerup', { ...at, clientY: y - 80 }));
  });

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
    await expect(phones[0]!.getByTestId('gesture').locator('.avatar')).toHaveAttribute('data-avatar', look(CAST[1]!.avatar));
    // Ann and Cleo vote for Bob, Bob for Cleo, so Bob takes the hot seat every round. Cleo's card opens on Ann and stays where she leaves it.
    if (round === 1) await gesture(phones[2]!.getByTestId('gesture'), 'left');
    // The card is the only control: no vote button, and nothing to read but a name. The host also has End game.
    if (round === 1) {
      expect(await buttonCount(phones[1]!)).toBe(0);
      expect(await buttonCount(phones[0]!)).toBe(1);
      await expect(phones[1]!.getByTestId('controller-option')).toHaveText('Cleo');
    }
    for (const phone of phones) {
      await swipeUp(phone);
      // The card locks at once; the last vote in takes it away for the result.
      await expect(phone.locator('[data-testid="gesture"][data-state="open"]')).toHaveCount(0);
    }
    await expect(phones[0]!.getByTestId('controller-big')).toHaveText('+1');
    await expect(phones[1]!.getByTestId('controller-big')).toHaveText('0');
    await expect(tv.getByTestId('hs-verdict')).toContainText('Bob');
    await expect(tv.locator('.hs-seat--hot .avatar')).toHaveAttribute('data-avatar', look(CAST[1]!.avatar));
  }
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 15_000 });
});

test('a full room swipes hard at the card and every vote lands once', async ({ browser }) => {
  test.setTimeout(120_000);
  const { tv, joinUrl } = await openTv(browser);
  const names = ['Ann', 'Bob', 'Cleo', 'Dan', 'Eve', 'Finn', 'Gus', 'Hana'];
  const phones: Page[] = [];
  for (const name of names) {
    const phone = await openPhone(browser, joinUrl, name);
    await expect(phone.locator('.me')).toBeVisible();
    phones.push(phone);
  }
  await chooseGame(phones[0]!, 'Hot Seat Polls');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByText('Round 1/6')).toBeVisible({ timeout: 15_000 });

  const [ann, bob, cleo] = phones as [Page, Page, Page];
  const card = ann.getByTestId('gesture');
  const name = ann.getByTestId('controller-option');
  const clock = tv.getByTestId('hs-clock');

  // Eight names fit: the card and End game stay inside the screen, and the card is the only thing to touch.
  const screen = ann.viewportSize()!;
  for (const part of [card, ann.getByRole('button', { name: 'End game' })]) {
    const box = (await part.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(screen.height);
  }
  expect(await buttonCount(ann)).toBe(1);
  expect(await buttonCount(bob)).toBe(0);

  // Ann starts on Bob. The cards go round both ways and wrap, however fast she flicks.
  await expect(name).toHaveText('Bob');
  for (let i = 0; i < 19; i++) await gesture(card, 'left');
  await expect(name).toHaveText('Eve');
  for (let i = 0; i < 11; i++) await gesture(card, 'right');
  await expect(name).toHaveText('Bob');
  await gesture(card, 'right');
  await expect(name).toHaveText('Me');

  // A touch, a slanted stroke and a swipe down choose nothing and vote for nothing.
  await gesture(card);
  await gesture(card, 'diagonal');
  await gesture(card, 'down');
  await expect(name).toHaveText('Me');
  await expect(card).toHaveAttribute('data-state', 'open');
  await expect(clock).toContainText('0/8 voted');

  // The keyboard drives the same card.
  await card.press('ArrowLeft');
  await expect(name).toHaveText('Bob');

  // Up votes once. More swipes on a locked card change neither the vote nor the card.
  for (let i = 0; i < 3; i++) await gesture(card, 'up');
  await expect(card).toHaveAttribute('data-state', 'locked');
  await gesture(card, 'left');
  await gesture(card, 'up');
  await expect(name).toHaveText('Bob');
  await expect(clock).toContainText('1/8 voted');

  // A phone that reloads mid-round comes back on its locked vote; one that had not voted can still vote.
  await ann.reload();
  await expect(card).toHaveAttribute('data-state', 'locked');
  await expect(name).toHaveText('Bob');
  await cleo.reload();
  await expect(cleo.getByTestId('gesture')).toHaveAttribute('data-state', 'open');

  // Everyone but Bob votes Bob, all at the same moment.
  await Promise.all(
    phones.slice(2).map(async (phone) => {
      const theirs = phone.getByTestId('gesture');
      while ((await phone.getByTestId('controller-option').innerText()) !== 'Bob') await gesture(theirs, 'left');
      await gesture(theirs, 'up');
      await expect(theirs).toHaveAttribute('data-state', 'locked');
    }),
  );
  await expect(clock).toContainText('7/8 voted');

  // Bob's vote is the last in, cast the way a keyboard or a screen reader does. It is not for himself, so he gets no point.
  await bob.getByTestId('gesture').press('Enter');
  await expect(tv.getByTestId('hs-verdict')).toContainText('Bob');
  await expect(ann.getByTestId('controller-big')).toHaveText('+1');
  await expect(bob.getByTestId('controller-big')).toHaveText('0');
  await expect(tv.getByTestId('hs-score')).toHaveText(['1 pt', '0 pt', '1 pt', '1 pt', '1 pt', '1 pt', '1 pt', '1 pt']);
});

test('eight twelve-letter names are read in full on their podiums', async ({ browser }) => {
  test.setTimeout(60_000);
  const names = ['WWWWWWWWWWWW', 'Maximiliano!', 'Wolfeschlegl', 'gjpqy_gjpqy_', 'Bartholomew8', 'Christopher7', 'Ñandú Ünïcød', 'Al'];
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of names) {
    const phone = await openPhone(browser, joinUrl, name);
    await expect(phone.locator('.me')).toBeVisible();
    phones.push(phone);
  }
  await chooseGame(phones[0]!, 'Hot Seat Polls');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByText('Round 1/6')).toBeVisible({ timeout: 15_000 });

  const cut = await tv.locator('.hs-seat__name').evaluateAll((labels) =>
    labels.filter((label) => label.scrollWidth > label.clientWidth).map((label) => label.textContent),
  );
  expect(cut).toEqual([]);
});
