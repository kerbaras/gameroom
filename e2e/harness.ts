import { expect, type Browser, type Page } from '@playwright/test';

export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

export type Transport = 'ws' | 'sse';
const query = (transport?: Transport) => (transport ? `?transport=${transport}` : '');

/** Opens the TV and returns it with the join URL its QR code encodes. */
export async function openTv(browser: Browser, transport?: Transport) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const tv = await context.newPage();
  await tv.goto(`/${query(transport)}`);
  const joinUrl = await tv.getByTestId('qr').getAttribute('data-url');
  if (!joinUrl) throw new Error('TV shows no QR code');
  const code = (await tv.getByTestId('code').innerText()).replace(/\s/g, '');
  return { tv, joinUrl, code };
}

/** Opens a phone on the join URL and submits a name. */
export async function openPhone(browser: Browser, joinUrl: string, name: string, transport?: Transport): Promise<Page> {
  const context = await browser.newContext(PHONE);
  const phone = await context.newPage();
  await phone.goto(joinUrl + query(transport));
  await phone.getByLabel('Your name').fill(name);
  await phone.getByRole('button', { name: 'Join' }).tap();
  return phone;
}

export async function expectSeats(tv: Page, names: string[]) {
  await expect(tv.getByTestId('seat').locator('.seat__name')).toHaveText(names);
}
