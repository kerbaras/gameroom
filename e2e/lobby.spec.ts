import { expect, test, type Page } from '@playwright/test';
import { expectSeats, gesture, openPhone, openTv, type Transport } from './harness';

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

  await expect(tv.getByTestId('hint')).toContainText('Ann, swipe on your phone to choose a game');
  await expect(bob.getByTestId('gesture')).toHaveCount(0);
  const remote = ann.getByTestId('gesture');
  while ((await ann.getByTestId('remote-game').innerText()) !== 'Count Up') await gesture(remote, 'left');
  await expect(tv.locator('.home__tile--focus')).toContainText('Count Up');
  await gesture(remote);

  await expect(tv.getByText('Get ready')).toBeVisible();
  const tap = (phone: Page) => phone.getByRole('button', { name: /Tap anywhere/ });
  await expect(tap(ann)).toBeEnabled({ timeout: 6_000 });
  for (let i = 0; i < 5; i++) await tap(ann).dispatchEvent('pointerdown');
  for (let i = 0; i < 2; i++) await tap(bob).dispatchEvent('pointerdown');
  await expect(tv.locator('.cu__count').first()).toHaveText('5');

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 20_000 });
  await expect(tv.getByTestId('result').first()).toContainText('Ann');
  await expect(tv.getByTestId('result').first()).toContainText('5');
  await expect(tv.getByTestId('result').nth(1)).toContainText('2');
  await expect(ann.getByRole('heading', { name: 'You won!' })).toBeVisible();
  await expect(bob.getByRole('heading', { name: 'You came 2nd' })).toBeVisible();

  await ann.getByRole('button', { name: 'Home' }).click();
  await expect(tv.getByTestId('qr')).toBeVisible();
  await expect(tv.getByTestId('seat')).toHaveCount(2);
});
