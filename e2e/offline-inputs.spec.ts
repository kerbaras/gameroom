import { expect, test, type Browser, type Page, type WebSocketRoute } from '@playwright/test';
import { PHONE, chooseGame, gesture, openPhone, openTv } from './harness';

/** Joins on a phone whose connection the test can cut (nothing passes either way) and bring back (it reconnects). */
async function cuttablePhone(browser: Browser, joinUrl: string, name: string) {
  const phone = await (await browser.newContext(PHONE)).newPage();
  let dead = false;
  let socket: WebSocketRoute | undefined;
  await phone.routeWebSocket(/./, (route) => {
    socket = route;
    const server = route.connectToServer();
    route.onMessage((message) => void (dead || server.send(message)));
    server.onMessage((message) => void (dead || route.send(message)));
  });
  await phone.goto(joinUrl);
  await phone.getByLabel('Your name').fill(name);
  await phone.getByRole('button', { name: 'Join' }).tap();
  await expect(phone.locator('.me')).toBeVisible();
  return {
    phone,
    cut: () => void (dead = true),
    restore: async () => {
      dead = false;
      await socket?.close();
    },
  };
}

const start = async (host: Page, game: string) => {
  await chooseGame(host, game);
  await gesture(host.getByTestId('gesture'));
};

test('Tap Derby: taps made while the phone is offline reach the race when it is back', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const { phone, cut, restore } = await cuttablePhone(browser, joinUrl, 'Ann');
  await openPhone(browser, joinUrl, 'Bob');
  await start(phone, 'Tap Derby');

  const pad = phone.locator('.td-pad');
  const tapTimes = async (times: number) => {
    for (let i = 0; i < times; i++) await gesture(pad);
  };
  /** Ann's lane on the TV as the percentage her phone shows. */
  const tvPercent = () =>
    tv
      .locator('.td__horse')
      .first()
      .evaluate((horse) => `${Math.round(Number((horse as HTMLElement).style.getPropertyValue('--run')) * 100)}%`);

  await expect(phone.locator('.td-pad__hint')).toContainText('gallop', { timeout: 15_000 });
  await tapTimes(10);
  await expect(phone.locator('.td-pad__big')).toHaveText('10%');
  await expect.poll(tvPercent).toBe('10%');

  cut();
  await tapTimes(20);
  await expect(phone.locator('.td-pad__big')).toHaveText('30%');
  // Long enough for the phone to have tried to send every tap into the dead connection.
  await phone.waitForTimeout(600);
  await restore();

  await expect.poll(tvPercent).toBe('30%');
  await expect(phone.locator('.td-pad__big')).toHaveText('30%');
});

/** A swipe up on the vote card in one step: the last vote takes the card away before a locator could lift the finger. */
const swipeUp = (phone: Page) =>
  phone.getByTestId('hs-card').evaluate((card) => {
    const box = card.getBoundingClientRect();
    const at = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: box.x + box.width / 2 };
    const y = box.y + box.height / 2;
    card.dispatchEvent(new PointerEvent('pointerdown', { ...at, clientY: y }));
    card.dispatchEvent(new PointerEvent('pointermove', { ...at, clientY: y - 80 }));
    card.dispatchEvent(new PointerEvent('pointerup', { ...at, clientY: y - 80 }));
  });

test('Hot Seat Polls: a vote cast while the phone is offline is counted when it is back', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const { phone, cut, restore } = await cuttablePhone(browser, joinUrl, 'Ann');
  const others = [await openPhone(browser, joinUrl, 'Bob'), await openPhone(browser, joinUrl, 'Cleo')];
  await start(phone, 'Hot Seat Polls');
  await expect(tv.getByText('Round 1/6')).toBeVisible({ timeout: 15_000 });

  const locked = phone.locator('.hs-card[data-state="locked"]');
  cut();
  await gesture(phone.getByTestId('hs-card'), 'up');
  await expect(locked).toBeVisible();
  await phone.waitForTimeout(300);
  await restore();

  await expect(tv.getByText('1/3 voted')).toBeVisible();
  await expect(locked).toBeVisible();
  // The round ends on the third vote instead of waiting out its timer for Ann.
  for (const other of others) await swipeUp(other);
  await expect(tv.getByTestId('hs-verdict')).toBeVisible({ timeout: 5_000 });
});
