import { expect, test, type Page } from '@playwright/test';
import { PHONE, expectSeats, openTv, type Transport } from './harness';

/** Counts the connections a page opens from here on, whichever transport carries them. */
function countConnections(page: Page) {
  const count = { opened: 0 };
  page.on('websocket', () => count.opened++);
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/sse') count.opened++;
  });
  return count;
}

for (const transport of ['ws', 'sse'] satisfies Transport[]) {
  test.describe(`one room in two tabs over ${transport}`, () => {
    test('a phone opened in a second tab takes the seat, and the first tab stops', async ({ browser }) => {
      const { tv, joinUrl } = await openTv(browser, transport);
      const context = await browser.newContext(PHONE);
      const first = await context.newPage();
      const firstConnections = countConnections(first);
      await first.goto(`${joinUrl}?transport=${transport}`);
      await first.getByLabel('Your name').fill('Ann');
      await first.getByRole('button', { name: 'Join' }).tap();
      await expect(first.getByRole('heading', { name: "You're in, Ann!" })).toBeVisible();

      const second = await context.newPage();
      const secondConnections = countConnections(second);
      await second.goto(`${joinUrl}?transport=${transport}`);
      await expect(second.getByRole('heading', { name: "You're in, Ann!" })).toBeVisible();
      await expect(first.getByTestId('replaced')).toContainText('open in another tab');

      await first.waitForTimeout(3000);
      expect(firstConnections.opened).toBe(1);
      expect(secondConnections.opened).toBe(1);
      await expect(second.getByRole('heading', { name: "You're in, Ann!" })).toBeVisible();
      await expectSeats(tv, ['Ann']);
      await expect(tv.getByTestId('seat')).not.toHaveClass(/away/);

      // The stopped tab can take the seat back, and then the other one stops.
      await first.getByRole('button', { name: 'Use this tab' }).tap();
      await expect(first.getByRole('heading', { name: "You're in, Ann!" })).toBeVisible();
      await expect(second.getByTestId('replaced')).toBeVisible();
      await expectSeats(tv, ['Ann']);
    });

    test('a TV opened in a second tab takes the room, and the first tab stops', async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const first = await context.newPage();
      const firstConnections = countConnections(first);
      await first.goto(`/?transport=${transport}`);
      // The label reads "Room code " until the server has named the room.
      await expect(first.getByTestId('code')).toHaveAttribute('aria-label', /^Room code [A-Z]{4}$/);
      const code = await first.getByTestId('code').getAttribute('aria-label');

      const second = await context.newPage();
      const secondConnections = countConnections(second);
      await second.goto(`/?transport=${transport}`);
      await expect(second.getByTestId('code')).toHaveAttribute('aria-label', code!);
      await expect(first.getByTestId('replaced')).toContainText('open in another tab');
      await expect(first.getByTestId('code')).toHaveCount(0);

      await first.waitForTimeout(3000);
      expect(firstConnections.opened).toBe(1);
      expect(secondConnections.opened).toBe(1);
      await expect(second.getByTestId('link')).toHaveText('Connected');
    });
  });
}
