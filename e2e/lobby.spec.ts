import { expect, test } from '@playwright/test';
import { expectSeats, openPhone, openTv, type Transport } from './harness';

for (const transport of ['ws', 'sse'] satisfies Transport[]) {
  test.describe(`lobby over ${transport}`, () => {
    test('TV shows a code and QR; a phone joins and appears within 1 s', async ({ browser }) => {
      const { tv, joinUrl, code } = await openTv(browser, transport);
      expect(code).toMatch(/^[A-HJ-NP-Z]{4}$/);
      expect(joinUrl).toBe(`${new URL(tv.url()).origin}/j/${code}`);
      await expect(tv.getByTestId('link')).toHaveText(`Connected · ${transport}`);

      const phone = await openPhone(browser, joinUrl, 'Ann', transport);
      const tapped = Date.now();
      await expectSeats(tv, ['Ann']);
      expect(Date.now() - tapped).toBeLessThan(1000);
      await expect(phone.getByRole('heading', { name: "You're in, Ann!" })).toBeVisible();
      await expect(tv.getByTestId('seat').getByText('Host')).toBeVisible();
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
