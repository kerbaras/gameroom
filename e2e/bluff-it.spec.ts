import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { QUESTIONS } from '@tapup/games/bluff-it/questions';
import { LIE_MAX, ROUNDS } from '@tapup/games/bluff-it/logic';
import { NAME_MAX } from '@tapup/shared/protocol';
import { PHONE, buttonCount, chooseGame, expectSeats, gesture, openTv, test } from './harness';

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

/** Swipes round the answers to `answer` and locks it in. */
async function vote(phone: Page, answer: string) {
  const deck = phone.getByTestId('gesture');
  const option = phone.getByTestId('controller-option');
  const wanted = answer.toUpperCase();
  await expect(option).toBeVisible();
  for (let i = 0; i < 8 && (await option.innerText()).toUpperCase() !== wanted; i++) await gesture(deck, 'left');
  await expect(option).toHaveText(wanted, { ignoreCase: true });
  await gesture(deck, 'up');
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
    if (round === 1) {
      // The real answer comes back, and a screen reader says why: the focus never left the field.
      await dee.getByTestId('controller-field').fill(truth);
      await dee.getByRole('button', { name: 'Send' }).tap();
      await expect(dee.getByRole('status')).toHaveText('That is the real answer! Write a lie instead');
    }
    for (const [i, phone] of phones.entries()) {
      await phone.getByTestId('controller-field').fill(`${cast[i]![0]} fib ${round}`);
      expect(await buttonCount(phone)).toBeLessThanOrEqual(2);
      if (i === 1 && round === 1) {
        await expect(seats.nth(0)).toHaveAttribute('data-done', 'true');
        await expect(seats.nth(3)).toHaveAttribute('data-done', 'false');
        await shot('write');
      }
      await phone.getByRole('button', { name: 'Send' }).tap();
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

/** The smallest a reveal card's credit line and voter chips may get on the 1280 pixel wide test TV: 1 vw. */
const CREDIT_MIN_PX = 12.8;

/** How far each card's answer, names and chips reach past the card's own edges (the cards are tilted under 1 degree). */
const spill = (cards: Locator) =>
  cards.evaluateAll((list) =>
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
    await phone.getByTestId('controller-field').fill(i < 5 ? shared : `${names[i]} fib`);
    await phone.getByRole('button', { name: 'Send' }).tap();
  }
  for (const [i, phone] of phones.entries()) await vote(phone, i < 5 ? truth : shared);

  const cards = tv.getByTestId('bi-option');
  await expect(tv.locator('.bi-option--truth').getByTestId('bi-voter')).toHaveCount(5, { timeout: 30_000 });
  await expect(cards.filter({ hasText: shared }).getByTestId('bi-voter')).toHaveCount(3);
  await expect(tv.getByTestId('bi-seat').first()).toHaveAttribute('data-mood', 'win');
  await tv.waitForTimeout(1_000);
  await tv.screenshot({ path: testInfo.outputPath('reveal-eight.png') });

  for (const over of await spill(cards)) expect(over).toBeLessThanOrEqual(0);
  const banner = (await tv.getByTestId('bi-question').boundingBox())!;
  for (const card of await cards.all()) {
    expect((await card.locator('.bi-option__text').boundingBox())!.y).toBeGreaterThanOrEqual(banner.y + banner.height);
  }
});

/** Eight phones play the first round to its reveal: `liar` sends `lie`, the `fooled` vote for it and the rest find the truth. */
async function revealWithLie(browser: Browser, names: string[], liar: string, lie: string, fooled: string[]) {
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

  for (const [i, phone] of phones.entries()) {
    await phone.getByTestId('controller-field').fill(names[i] === liar ? lie : `fib ${i}`);
    await phone.getByRole('button', { name: 'Send' }).tap();
  }
  for (const [i, phone] of phones.entries()) await vote(phone, fooled.includes(names[i]!) ? lie : truth);

  const cards = tv.getByTestId('bi-option');
  await expect(cards).toHaveCount(9);
  // The truth is uncovered last.
  await expect(tv.locator('.bi-option--truth').getByTestId('bi-voter')).toHaveCount(names.length - fooled.length, {
    timeout: 30_000,
  });
  await expect(cards.filter({ hasText: lie }).getByTestId('bi-voter')).toHaveCount(fooled.length);
  await expect(tv.getByTestId('bi-seat').nth(names.indexOf(liar))).toHaveAttribute('data-mood', 'win');
  await tv.waitForTimeout(1_000);
  return { tv, cards };
}

test('Bluff It: eight different lies, one of them long, keep every credit line readable from the couch', async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const names = ['Ann', 'Bob', 'Cy', 'Dee', 'Eve', 'Gus', 'Hal', 'Zed'];
  // Cy's lie wraps to three lines on its card; Ann and Bob fall for it.
  const { tv, cards } = await revealWithLie(browser, names, 'Cy', 'W'.repeat(30), ['Ann', 'Bob']);
  await tv.screenshot({ path: testInfo.outputPath('reveal-long-lie.png') });

  // The credit line ("Cy's lie") and the voter chips, in pixels of text height on a 1280 pixel wide TV.
  const credits = await cards.evaluateAll((list) =>
    list.flatMap((card) =>
      [...card.querySelectorAll('.bi-option__who, .bi-chip')].map((part) => parseFloat(getComputedStyle(part).fontSize)),
    ),
  );
  expect(Math.min(...credits)).toBeGreaterThanOrEqual(CREDIT_MIN_PX);
  for (const over of await spill(cards)) expect(over).toBeLessThanOrEqual(0);
});

test('Bluff It: seven voters with the longest names on the longest lie still fit their card', async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const names = ['A', 'B', 'D', 'E', 'G', 'H', 'Z'].map((end) => 'W'.repeat(NAME_MAX - 1) + end);
  // More credits than the card holds at a readable size: they shrink too, after the answer has.
  const { tv, cards } = await revealWithLie(browser, ['Cy', ...names], 'Cy', 'W'.repeat(LIE_MAX), names);
  await tv.screenshot({ path: testInfo.outputPath('reveal-crowded-lie.png') });
  for (const over of await spill(cards)) expect(over).toBeLessThanOrEqual(0);
});

test('Bluff It: eight long names stand side by side on the stage, and no face touches the name beside it', async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const names = ['Maximilian12', 'Wwwwwwwwwwww', 'Christopher9', 'Fay', 'Bartholomew1', 'Evangeline22', 'Guinevere123', 'Zed'];
  const { tv, cards } = await revealWithLie(browser, names, 'Fay', 'fib of fay', ['Zed']);
  await tv.screenshot({ path: testInfo.outputPath('reveal-long-names.png') });

  const plates = await tv.locator('.bi-seat__podium').evaluateAll((list) =>
    list.map((plate) => {
      const { left, right } = plate.getBoundingClientRect();
      const name = plate.querySelector('.bi-seat__name')!;
      return { left, right, cut: name.scrollWidth > name.clientWidth };
    }),
  );
  for (const [i, plate] of plates.entries()) {
    if (i) expect(plate.left).toBeGreaterThanOrEqual(plates[i - 1]!.right - 0.5);
    expect(plate.cut).toBe(false);
  }

  // From the liar's face to the first letter of "Fay's lie", in pixels on a 1280 pixel wide TV.
  const gaps = await cards.evaluateAll((list) =>
    list.flatMap((card) => {
      const faces = card.querySelector('.bi-option__liars');
      const label = card.querySelector('.bi-option__who b');
      if (!faces || !label) return [];
      const text = document.createRange();
      text.selectNodeContents(label);
      return [text.getBoundingClientRect().left - faces.getBoundingClientRect().right];
    }),
  );
  expect(gaps).toHaveLength(8);
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(3);
});
