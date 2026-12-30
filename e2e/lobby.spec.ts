import { expect, test, type Browser, type Page } from '@playwright/test';
import { PHONE, chooseGame, expectSeats, gesture, hold, openPhone, openTv, type Transport } from './harness';

for (const transport of ['ws', 'sse'] satisfies Transport[]) {
  test.describe(`lobby over ${transport}`, () => {
    test('TV shows a code and QR; a phone joins and appears within 1 s', async ({ browser }) => {
      const { tv, joinUrl, code } = await openTv(browser, transport);
      expect(code).toMatch(/^[A-HJ-NP-Z]{4}$/);
      expect(joinUrl).toBe(`${new URL(tv.url()).origin}/j/${code}`);
      await expect(tv.getByTestId('link')).toHaveText('Connected');
      await expect(tv.getByTestId('link')).toHaveAttribute('data-transport', transport);

      const phone = await openPhone(browser, joinUrl, 'Ann', transport);
      const tapped = Date.now();
      await expectSeats(tv, ['Ann']);
      expect(Date.now() - tapped).toBeLessThan(1000);
      await expect(phone.getByRole('heading', { name: "You're in, Ann!" })).toBeVisible();
      await expect(tv.getByTestId('seat').getByText('Host')).toBeVisible();
    });

    test('a double tap on Join seats one player, who is the host', async ({ browser }) => {
      const { tv, joinUrl } = await openTv(browser, transport);
      const phone = await (await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } })).newPage();
      await phone.goto(joinUrl + (transport ? `?transport=${transport}` : ''));
      await phone.getByLabel('Your name').fill('Ann');
      await phone.getByRole('button', { name: 'Join' }).evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });

      await expect(phone.getByRole('heading', { name: "You're in, Ann!" })).toBeVisible();
      await expect(phone.getByText('You are the host')).toBeVisible();
      await expectSeats(tv, ['Ann']);
      await expect(tv.getByText('1 of 8 players in')).toBeVisible();
    });

    test('8 phones join and a 9th is refused with a message', async ({ browser }) => {
      const { tv, joinUrl } = await openTv(browser, transport);
      const names = Array.from({ length: 8 }, (_, i) => `Player${i + 1}`);
      await Promise.all(names.map((name) => openPhone(browser, joinUrl, name, transport)));
      await expect(tv.getByTestId('seat')).toHaveCount(8);
      await expect(tv.getByText('8 of 8 players in')).toBeVisible();

      const ninth = await openPhone(browser, joinUrl, 'Ninth', transport);
      await expect(ninth.getByTestId('full')).toContainText('This room is full');
      await expect(tv.getByTestId('seat')).toHaveCount(8);
    });

    test('reloading the TV keeps the room; reloading a phone keeps its seat', async ({ browser }) => {
      const { tv, joinUrl, code } = await openTv(browser, transport);
      const phone = await openPhone(browser, joinUrl, 'Ann', transport);
      await expectSeats(tv, ['Ann']);

      await tv.reload();
      await expect(tv.getByTestId('code')).toHaveAttribute('aria-label', `Room code ${code}`);
      await expectSeats(tv, ['Ann']);

      await phone.reload();
      await expect(phone.getByRole('heading', { name: "You're in, Ann!" })).toBeVisible();
      await expect(tv.getByTestId('seat')).toHaveCount(1);
    });
  });
}

test('typing the code at /j reaches the room', async ({ browser }) => {
  const { tv, code } = await openTv(browser);
  const phone = await (await browser.newContext()).newPage();
  await phone.goto('/j');
  await phone.getByLabel('Room code').fill(code.toLowerCase());
  await phone.getByRole('button', { name: 'Join room' }).click();
  await phone.getByLabel('Your name').fill('Bob');
  await phone.getByRole('button', { name: 'Join' }).click();
  await expectSeats(tv, ['Bob']);
});

test('an unknown room code sends the phone back to code entry', async ({ page }) => {
  await page.goto('/j/ZZZZ');
  await expect(page.getByText('Room ZZZZ was not found')).toBeVisible();
});

test('the host starts Count Up with two phones, it is scored, and the room returns to the lobby', async ({ browser }) => {
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  test.setTimeout(60_000);
  await tv.goto('/');
  await expect(tv.getByTestId('qr')).toBeVisible();
  const code = (await tv.getByTestId('code').getAttribute('aria-label'))!.replace('Room code ', '');

  const phones = [];
  for (const name of ['Ann', 'Bob']) {
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })).newPage();
    await phone.goto(`/j/${code}`);
    await phone.getByLabel('Your name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).click();
    await expect(phone.getByRole('heading', { name: `You're in, ${name}!` })).toBeVisible();
    phones.push(phone);
  }
  const [ann, bob] = phones as [Page, Page];

  await expect(tv.getByTestId('hint')).toContainText('Ann, swipe on your phone to pick a game');
  await expect(bob.getByTestId('gesture')).toHaveCount(0);
  const remote = ann.getByTestId('gesture');
  await chooseGame(ann, 'Count Up');
  await expect(tv.locator('.home__tile--focus')).toContainText('Count Up');
  // Each player races as the character the lobby seated, not as art of the game's own.
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((seats) => seats.map((seat) => seat.getAttribute('data-avatar')));
  await gesture(remote);

  await expect(tv.getByText('Get ready')).toBeVisible();
  expect(new Set(looks).size).toBe(2);
  for (const [i, look] of looks.entries()) await expect(tv.getByTestId('cu-racer').nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  const tap = (phone: Page) => phone.getByRole('button', { name: /Tap anywhere/ });
  await expect(tap(ann)).toBeEnabled({ timeout: 6_000 });
  // The pad shows the gesture with the console's cue.
  await expect(ann.getByTestId('gesture').locator('[data-sprite="tap"]')).toBeVisible();
  for (let i = 0; i < 5; i++) await tap(ann).dispatchEvent('pointerdown');
  for (let i = 0; i < 2; i++) await tap(bob).dispatchEvent('pointerdown');
  await expect(tv.locator('.cu__count').first()).toHaveText('5');
  // Console sprites on the game's stage: a runner's steps kick up dust, and only the one ahead carries the flag.
  await expect(tv.getByTestId('cu-racer').first().locator('[data-sprite="dust"]').first()).toBeVisible();
  await expect(tv.locator('.cu [data-sprite="flag"]')).toHaveCount(1);
  await expect(tv.getByTestId('cu-racer').first().locator('[data-sprite="flag"]')).toBeVisible();

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 20_000 });
  await expect(tv.getByTestId('result').first()).toContainText('Ann');
  await expect(tv.getByTestId('result').first()).toContainText('5');
  await expect(tv.getByTestId('result').nth(1)).toContainText('2');
  await expect(ann.getByRole('heading', { name: 'You won!' })).toBeVisible();
  await expect(bob.getByRole('heading', { name: 'You came 2nd' })).toBeVisible();

  await hold(ann.getByRole('button', { name: 'Home' }));
  await expect(tv.getByTestId('qr')).toBeVisible();
  await expect(tv.getByTestId('seat')).toHaveCount(2);
});

const phonePage = async (browser: Browser) => (await browser.newContext(PHONE)).newPage();

test.describe('names', () => {
  test('a name that would show as nothing is refused, on the phone and on the TV', async ({ browser }) => {
    const { tv, joinUrl } = await openTv(browser);
    const phone = await openPhone(browser, joinUrl, 'Ann');
    await expectSeats(tv, ['Ann']);

    const ghost = await phonePage(browser);
    await ghost.goto(joinUrl);
    await ghost.getByLabel('Your name').fill('\u200b\u3164');
    await expect(ghost.getByRole('button', { name: 'Join' })).toBeDisabled();
    await expect(ghost.getByRole('status')).toHaveText('That name would not show on the TV. Use letters, numbers or emoji.');
    await expect(phone.getByText('1 of 8 players')).toBeVisible();
    await expectSeats(tv, ['Ann']);
  });

  test('a direction-reversing name joins without its mark', async ({ browser }) => {
    const { tv, joinUrl } = await openTv(browser);
    const phone = await openPhone(browser, joinUrl, '\u202eabc');
    await expect(phone.getByRole('heading')).toHaveText("You're in, abc!");
    await expectSeats(tv, ['abc']);
  });

  test('the name field cuts at 12 whole characters and says so', async ({ browser }) => {
    const { tv, joinUrl } = await openTv(browser);
    const phone = await phonePage(browser);
    await phone.goto(joinUrl);
    await phone.getByLabel('Your name').fill('abcdefghijk😀xyz');
    await expect(phone.getByLabel('Your name')).toHaveValue('abcdefghijk😀');
    await expect(phone.getByText('That is as long as a name can be.')).toBeVisible();
    await phone.getByRole('button', { name: 'Join' }).tap();
    await expectSeats(tv, ['abcdefghijk😀']);
  });

  test('players who pick the same name are numbered', async ({ browser }) => {
    const { tv, joinUrl } = await openTv(browser);
    await openPhone(browser, joinUrl, 'Ana');
    await expectSeats(tv, ['Ana']);
    const second = await openPhone(browser, joinUrl, 'Ana');
    await expectSeats(tv, ['Ana', 'Ana 2']);
    await openPhone(browser, joinUrl, 'ana');
    await expectSeats(tv, ['Ana', 'Ana 2', 'ana 3']);
    await expect(second.getByRole('heading')).toHaveText("You're in, Ana 2!");
  });
});

test.describe('join links and the code field', () => {
  for (const path of ['/J/CODE', '/join/CODE', '/CODE', '/j//CODE']) {
    test(`${path} opens the join form, not a new TV room`, async ({ browser }) => {
      const { tv, code } = await openTv(browser);
      const phone = await phonePage(browser);
      await phone.goto(path.replace('CODE', code.toLowerCase()));
      await expect(phone.getByText(`Room ${code}`)).toBeVisible();
      expect(new URL(phone.url()).pathname).toBe(`/j/${code}`);
      await phone.getByLabel('Your name').fill('Ann');
      await phone.getByRole('button', { name: 'Join' }).tap();
      await expectSeats(tv, ['Ann']);
    });
  }

  test('the code field says why it leaves a character out', async ({ browser }) => {
    const phone = await phonePage(browser);
    await phone.goto('/j');
    const field = phone.getByLabel('Room code');
    await expect(phone.getByRole('status')).toHaveText('The 4 letters shown on the TV.');

    await field.pressSequentially('12');
    await expect(field).toHaveValue('');
    await expect(phone.getByRole('status')).toHaveText('Codes are letters only.');

    await field.pressSequentially('ab');
    await expect(phone.getByRole('status')).toHaveText('The 4 letters shown on the TV.');
    await expect(phone.getByRole('button')).toHaveText('2 more letters');
    await expect(phone.getByRole('button')).toBeDisabled();

    await field.pressSequentially('o');
    await expect(field).toHaveValue('AB');
    await expect(phone.getByRole('status')).toHaveText('Codes never use the letters I or O.');

    await field.pressSequentially('/');
    await expect(field).toHaveValue('AB');
    await expect(phone.getByRole('status')).toHaveText('Codes are letters only.');
  });

  test('the join address without a code is not read as one', async ({ browser }) => {
    const phone = await phonePage(browser);
    await phone.goto('/j');
    for (const address of ['localhost:3000/j', 'gameroom.example/j', 'https://gameroom.example/', 'localhost/join']) {
      await phone.getByLabel('Room code').fill(address);
      await expect(phone.getByLabel('Room code')).toHaveValue('');
      await expect(phone.getByRole('status')).toHaveText('That link has no room code in it.');
      await expect(phone.getByRole('button')).toBeDisabled();
    }
  });

  test('a pasted join link fills in its code', async ({ browser }) => {
    const { tv, joinUrl, code } = await openTv(browser);
    const phone = await phonePage(browser);
    await phone.goto('/j');
    await phone.getByLabel('Room code').fill(joinUrl);
    await expect(phone.getByLabel('Room code')).toHaveValue(code);
    await expect(phone.getByRole('status')).toHaveText('Code taken from your link.');
    await phone.getByRole('button', { name: 'Join room' }).tap();
    await phone.getByLabel('Your name').fill('Ann');
    await phone.getByRole('button', { name: 'Join' }).tap();
    await expectSeats(tv, ['Ann']);
  });

  test('a wrong code stays in the field to be corrected', async ({ browser }) => {
    const phone = await phonePage(browser);
    await phone.goto('/j/zzzz');
    await expect(phone.getByRole('status')).toHaveText('Room ZZZZ was not found. Check the TV.');
    await expect(phone.getByLabel('Room code')).toHaveValue('ZZZZ');
  });
});
