import { expect, test, type Page } from '@playwright/test';
import { chooseGame, expectSeats, gesture, openPhone, openTv } from './harness';

/** Taps the pad `count` times, a little faster than ten a second. */
async function mash(phone: Page, count: number): Promise<void> {
  const pad = phone.getByTestId('gesture');
  for (let i = 0; i < count; i++) {
    await pad.evaluate((el) => {
      const init = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 195, clientY: 400 };
      el.dispatchEvent(new PointerEvent('pointerdown', init));
      el.dispatchEvent(new PointerEvent('pointerup', init));
    });
    await phone.waitForTimeout(80);
  }
}

/** Where each lane's name, track and flag are drawn on the TV, and whether the name is cut short. */
const lanes = (tv: Page) =>
  tv.locator('.td__lane').evaluateAll((els) =>
    els.map((lane) => {
      const name = lane.querySelector('.td__name')!;
      const { top, bottom } = lane.getBoundingClientRect();
      const parts = Array.from(lane.children, (el) => el.getBoundingClientRect());
      return {
        cut: name.scrollWidth > name.clientWidth,
        nameTop: Math.round(parts[0]!.top),
        spill: Math.round(Math.max(...parts.map((part) => Math.max(top - part.top, part.bottom - bottom)))),
      };
    }),
  );

test('Tap Derby: riders stop when the taps do, long names fit, and a lost phone holds nobody up', async ({ browser }) => {
  test.setTimeout(90_000);
  const names = ['WWWWWWWWWWWW', 'Maximiliano9', 'Cy', 'Dee', 'Eli'];
  const { tv, joinUrl } = await openTv(browser);
  await tv.setViewportSize({ width: 1920, height: 1080 });
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
  const [ann, bob, cy] = phones as [Page, Page, Page];
  await expectSeats(tv, names);

  await chooseGame(ann, 'Tap Derby');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.locator('.td__lane')).toHaveCount(5);
  await expect(tv.locator('.td__headline')).toHaveText('Mash to gallop!', { timeout: 10_000 });

  // Every name is shown whole, and nothing in a lane is taller than the lane.
  const before = await lanes(tv);
  expect(before.map(({ cut }) => cut)).toEqual([false, false, false, false, false]);
  expect(Math.max(...before.map(({ spill }) => spill))).toBeLessThanOrEqual(0);

  // A rider gallops while tapping and stands once they stop.
  const bobsHorse = tv.locator('.td__lane').nth(1).locator('.td__horse');
  await mash(bob, 15);
  await expect(bobsHorse).toHaveClass(/td__horse--running/);
  await expect(bobsHorse).not.toHaveClass(/td__horse--running/, { timeout: 3_000 });

  // A rider whose phone is gone is greyed out on the TV.
  await cy.context().close();
  await expect(tv.locator('.td__lane').nth(2)).toHaveClass(/td__lane--away/);

  // A lane stays where it is when its rider gets home.
  const rest = [bob, phones[3]!, phones[4]!];
  await Promise.all([mash(ann, 105), ...rest.map((phone) => mash(phone, 70))]);
  await expect(tv.locator('.td__place')).toHaveText(['1st']);
  expect((await lanes(tv)).map(({ nameTop }) => nameTop)).toEqual(before.map(({ nameTop }) => nameTop));

  // Once everyone still holding a phone is home, the race does not wait out the last call for Cy.
  await Promise.all(rest.map((phone) => mash(phone, 35)));
  await expect(tv.locator('.td__place')).toHaveCount(4);
  await expect(tv.getByText('Tap Derby results')).toBeVisible({ timeout: 4_000 });
});

test('Tap Derby: the TV counts down the end of a race nobody rode, and it has no winner', async ({ browser }) => {
  test.setTimeout(90_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  await chooseGame(ann, 'Tap Derby');
  await gesture(ann.getByTestId('gesture'));

  await expect(tv.locator('.td__headline')).toHaveText('Mash to gallop!', { timeout: 10_000 });
  await expect(tv.locator('.td__headline')).toHaveText(/Last call: \d+/, { timeout: 45_000 });
  await expect(bob.getByText('No winner')).toBeVisible({ timeout: 20_000 });
  await expect(bob.getByText('You won!')).toHaveCount(0);
});
