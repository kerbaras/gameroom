import { expect, test, type Browser, type Page } from '@playwright/test';
import { QUESTIONS } from '../packages/games/bluff-it/questions';
import { ROUNDS } from '../packages/games/bluff-it/logic';
import { PHONE, buttonCount, chooseGame, expectSeats, gesture, openTv } from './harness';

type Look = { animal: number; color: number; outfit: number; accessory: number };
const look = (a: Look) => `${a.animal}.${a.color}.${a.outfit}.${a.accessory}`;

/** Joins as `name` with a character already built in the wardrobe. */
async function join(browser: Browser, joinUrl: string, name: string, avatar: Look): Promise<Page> {
  const context = await browser.newContext(PHONE);
  await context.addInitScript((built) => localStorage.setItem('gameroom.avatar', JSON.stringify(built)), avatar);
  const phone = await context.newPage();
  await phone.goto(joinUrl);
  await phone.getByLabel('Your name').fill(name);
  await phone.getByRole('button', { name: 'Join' }).tap();
  return phone;
}

/** Swipes the answer deck to the card reading `answer` and locks it in. */
async function vote(phone: Page, answer: string) {
  const deck = phone.getByTestId('bi-deck');
  const card = deck.locator('.bi-deck__card');
  const wanted = answer.toUpperCase();
  for (let i = 0; i < 8 && (await card.innerText()).toUpperCase() !== wanted; i++) await gesture(deck, 'left');
  await expect(card).toHaveText(wanted, { ignoreCase: true });
  await phone.getByRole('button', { name: 'This one is true' }).tap();
}

test('Bluff It: four players who built different characters play to the final results as those characters', async ({
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const cast: Array<[string, Look]> = [
    ['Ann', { animal: 0, color: 0, outfit: 1, accessory: 1 }],
    ['Bob', { animal: 3, color: 2, outfit: 3, accessory: 3 }],
    ['Cy', { animal: 5, color: 4, outfit: 0, accessory: 5 }],
    ['Dee', { animal: 6, color: 6, outfit: 4, accessory: 2 }],
  ];
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const [name, avatar] of cast) phones.push(await join(browser, joinUrl, name, avatar));
  const [ann, bob, cy, dee] = phones as [Page, Page, Page, Page];
  await expectSeats(tv, cast.map(([name]) => name));
  // Screenshots wait out the entrance animations.
  const shot = async (name: string) => {
    await tv.waitForTimeout(1_000);
    await tv.screenshot({ path: testInfo.outputPath(`${name}.png`) });
  };

  await chooseGame(ann, 'Bluff It');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'bluff-it');

  // Every contestant on the stage is the character that player built, in seat order.
  const seats = tv.getByTestId('bi-seat');
  await expect(seats).toHaveCount(cast.length);
  for (const [seat, [, avatar]] of cast.entries()) {
    await expect(seats.nth(seat).locator('.avatar')).toHaveAttribute('data-avatar', look(avatar));
  }

  for (let round = 1; round <= ROUNDS; round++) {
    await expect(tv.getByText(`Round ${round} of ${ROUNDS}`)).toBeVisible({ timeout: 30_000 });
    const asked = await tv.getByTestId('bi-question').innerText();
    const truth = QUESTIONS.find((q) => q.q.toUpperCase() === asked.toUpperCase())!.a;

    // Writing: one text field and one button, and the stage shows who is done.
    for (const [i, phone] of phones.entries()) {
      await phone.getByLabel('Fill the blank with a lie').fill(`${cast[i]![0]} fib ${round}`);
      expect(await buttonCount(phone)).toBeLessThanOrEqual(2);
      if (i === 1 && round === 1) {
        await expect(seats.nth(0)).toHaveAttribute('data-done', 'true');
        await expect(seats.nth(3)).toHaveAttribute('data-done', 'false');
        await shot('write');
      }
      await phone.getByRole('button', { name: 'Send my lie' }).tap();
    }

    // Ann and Dee find the truth, Bob falls for Ann's lie and Cy for Bob's.
    await vote(ann, truth);
    await vote(bob, `Ann fib ${round}`);
    if (round === 1) await shot('vote');
    await vote(cy, `Bob fib ${round}`);
    await vote(dee, truth);

    // The reveal names each liar and seats the fooled voters' characters on the card.
    const annsLie = tv.getByTestId('bi-option').filter({ hasText: `Ann fib ${round}` });
    await expect(annsLie.getByTestId('bi-voter')).toHaveText(['Bob'], { timeout: 30_000 });
    await expect(annsLie.getByTestId('bi-voter').locator('.avatar')).toHaveAttribute('data-avatar', look(cast[1]![1]));
    await expect(annsLie.getByTestId('bi-author').locator('.avatar')).toHaveAttribute('data-avatar', look(cast[0]![1]));
    const truthCard = tv.locator('.bi-option--truth');
    await expect(truthCard.getByTestId('bi-voter')).toHaveText(['Ann', 'Dee'], { timeout: 30_000 });
    await expect(seats.nth(0)).toHaveAttribute('data-mood', 'win');
    await expect(seats.nth(2)).toHaveAttribute('data-mood', 'lose');
    if (round === 1) await shot('reveal');
  }

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 30_000 });
  await expect(tv.getByTestId('results')).toContainText('Ann');
  await shot('results');
});

test('Bluff It: eight players, five on the same lie and five on the truth, keep every reveal card inside its box', async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const names = ['Ann', 'Bob', 'Cy', 'Dee', 'Eve', 'Gus', 'Hal', 'Zed'];
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const [i, name] of names.entries()) {
    phones.push(await join(browser, joinUrl, name, { animal: i % 7, color: i % 7, outfit: i % 5, accessory: i % 6 }));
  }
  await expectSeats(tv, names);
  await chooseGame(phones[0]!, 'Bluff It');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByText(`Round 1 of ${ROUNDS}`)).toBeVisible({ timeout: 30_000 });
  const asked = await tv.getByTestId('bi-question').innerText();
  const truth = QUESTIONS.find((q) => q.q.toUpperCase() === asked.toUpperCase())!.a;

  // The first five write the same lie; the last three then fall for it while the five find the truth.
  const shared = 'the same old lie';
  for (const [i, phone] of phones.entries()) {
    await phone.getByLabel('Fill the blank with a lie').fill(i < 5 ? shared : `${names[i]} fib`);
    await phone.getByRole('button', { name: 'Send my lie' }).tap();
  }
  for (const [i, phone] of phones.entries()) await vote(phone, i < 5 ? truth : shared);

  const cards = tv.getByTestId('bi-option');
  await expect(tv.locator('.bi-option--truth').getByTestId('bi-voter')).toHaveCount(5, { timeout: 30_000 });
  await expect(cards.filter({ hasText: shared }).getByTestId('bi-voter')).toHaveCount(3);
  await expect(tv.getByTestId('bi-seat').first()).toHaveAttribute('data-mood', 'win');
  await tv.waitForTimeout(1_000);
  await tv.screenshot({ path: testInfo.outputPath('reveal-eight.png') });

  // How far each card's answer, names and chips reach past the card's own edges (the cards are tilted under 1 degree).
  const spill = await cards.evaluateAll((list) =>
    list.map((card) => {
      const box = card.getBoundingClientRect();
      return Math.max(
        ...[...card.querySelectorAll('.bi-option__text, .bi-option__who, .bi-chip')].map((part) => {
          const r = part.getBoundingClientRect();
          return Math.max(box.top - r.top, r.bottom - box.bottom, box.left - r.left, r.right - box.right);
        }),
      );
    }),
  );
  for (const over of spill) expect(over).toBeLessThanOrEqual(0);
  const banner = (await tv.getByTestId('bi-question').boundingBox())!;
  for (const card of await cards.all()) {
    expect((await card.locator('.bi-option__text').boundingBox())!.y).toBeGreaterThanOrEqual(banner.y + banner.height);
  }
});
