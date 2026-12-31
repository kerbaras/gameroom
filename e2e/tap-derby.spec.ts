import { expect, type Browser, type Page } from '@playwright/test';
import { chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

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

/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png` });
};

/** Four riders on the level `ups` swipes above the first, waiting at the gate. */
async function race(browser: Browser, ups: number, level: string) {
  const names = ['Ann', 'Bob', 'Cy', 'Dee'];
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
  await expectSeats(tv, names);
  const pad = phones[0]!.getByTestId('gesture');
  await chooseGame(phones[0]!, 'Tap Derby');
  for (let i = 0; i < ups; i++) await gesture(pad, 'up');
  await expect(tv.locator('.home__tile--focus [data-testid="home-level"][aria-current="true"]')).toHaveText(level);
  await shot(tv, `${level}-picked`);
  await gesture(pad);
  await expect(tv.getByTestId('launch-level')).toHaveText(level);
  await expect(tv.locator('.td__headline')).toHaveText(/\d$/, { timeout: 10_000 });
  await shot(tv, `${level}-gate`);
  return { tv, phones };
}

const riding = (tv: Page) => expect(tv.locator('.td__headline')).toHaveText(/^Mash/, { timeout: 15_000 });

test('Tap Derby: the first level is the race as it always was', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, phones } = await race(browser, 0, 'Derby');
  await expect(tv.getByTestId('td')).toHaveAttribute('data-look', 'derby');
  await riding(tv);
  await Promise.all([...phones.map((phone, i) => mash(phone, [104, 90, 74, 60][i]!)), tv.waitForTimeout(5_000).then(() => shot(tv, 'Derby-riding'))]);
  await expect(tv.locator('.td__place')).toHaveText(['1st']);
  await expect(tv.locator('.td__fence')).toHaveCount(0);
  await expect(tv.getByText('Tap Derby results')).toBeVisible({ timeout: 12_000 });
});

test('Tap Derby: Sprint is three short dashes, and the points of all of them make the winner', async ({ browser }) => {
  test.setTimeout(90_000);
  const { tv, phones } = await race(browser, 1, 'Sprint');
  const [ann, bob, cy, dee] = phones as [Page, Page, Page, Page];
  for (const heat of [1, 2, 3]) {
    await expect(tv.getByTestId('td')).toHaveAttribute('data-heat', String(heat), { timeout: 15_000 });
    await expect(tv.locator('.td__headline')).toHaveText(heat === 3 ? /^Last dash/ : new RegExp(`^Dash ${heat} of 3`));
    // Bob won the dashes before this one, Ann came second in them, Cy third.
    if (heat > 1) await expect(tv.locator('.td__points')).toHaveText([3, 4, 2, 1].map((n) => `${n * (heat - 1)}pts`));
    if (heat === 3) await shot(tv, 'Sprint-points');
    await riding(tv);
    await Promise.all([mash(bob, 42), mash(ann, 34), mash(cy, 24), mash(dee, 12), tv.waitForTimeout(2_200).then(() => shot(tv, `Sprint-riding-${heat}`))]);
    await expect(tv.locator('.td__place')).toHaveText(['1st']);
    await shot(tv, `Sprint-home-${heat}`);
  }
  await expect(tv.getByText('Tap Derby results')).toBeVisible({ timeout: 12_000 });
  await shot(tv, 'Sprint-results');
});

/** Taps up to every take-off line and lets go over the fence, `times` fences long. */
async function jump(tv: Page, lane: number, phone: Page, times: number): Promise<void> {
  const horse = tv.locator('.td__lane').nth(lane).locator('.td__horse');
  for (let i = 0; i < times; i++) {
    while (!/leaping/.test((await horse.getAttribute('class'))!)) await mash(phone, 1);
    await expect(horse).not.toHaveClass(/leaping|down/, { timeout: 5_000 });
  }
}

test('Tap Derby: on the Steeplechase a rider who lets go clears the fence, and one who keeps mashing goes down with it', async ({ browser }) => {
  test.setTimeout(90_000);
  const { tv, phones } = await race(browser, 2, 'Steeplechase');
  const [ann, bob, cy, dee] = phones as [Page, Page, Page, Page];
  await expect(tv.locator('.td__lane').first().locator('.td__fence')).toHaveCount(4);
  await riding(tv);
  const lanes = tv.locator('.td__lane');
  let over = false;
  const watch = async () => {
    // On the way to a fence the rider is only warned: tapping is what gets them there.
    await expect(tv.locator('.td__call').first()).toHaveText('Ready…', { timeout: 15_000 });
    await shot(tv, 'Steeplechase-ready');
    await expect(tv.locator('.td__call--now').first()).toHaveText('Let go!');
    await expect(tv.locator('.td__horse--leaping').first()).toBeVisible();
    await tv.waitForTimeout(500);
    await shot(tv, 'Steeplechase-leap');
    await expect(lanes.nth(1).locator('.td__horse')).toHaveClass(/td__horse--down/, { timeout: 5_000 });
    await tv.waitForTimeout(350);
    await shot(tv, 'Steeplechase-down');
    for (let i = 0; !over; i++) {
      await tv.waitForTimeout(700);
      await shot(tv, `Steeplechase-later-${i}`);
    }
  };
  const ride = async () => {
    await Promise.all([
      jump(tv, 0, ann, 4).then(() => mash(ann, 14)),
      mash(bob, 150),
      jump(tv, 2, cy, 3),
      jump(tv, 3, dee, 1),
    ]);
    over = true;
  };
  await Promise.all([watch(), ride()]);
  await expect(lanes.nth(0).locator('.td__place')).toHaveText('1st');
  await expect(lanes.nth(0).locator('.td__fence--down')).toHaveCount(0);
  expect(await lanes.nth(1).locator('.td__fence--down').count()).toBeGreaterThanOrEqual(2);
  await expect(tv.getByText('Tap Derby results')).toBeVisible({ timeout: 12_000 });
});

test('Tap Derby: with eight riders every fence still fits its lane', async ({ browser }) => {
  test.setTimeout(60_000);
  const names = ['Ann', 'Bob', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal'];
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
  await expectSeats(tv, names);
  const pad = phones[0]!.getByTestId('gesture');
  await chooseGame(phones[0]!, 'Tap Derby');
  await gesture(pad, 'up');
  await gesture(pad, 'up');
  await gesture(pad);
  await expect(tv.locator('.td__headline')).toHaveText(/^Mash/, { timeout: 15_000 });
  await Promise.all([...phones.map((phone, i) => mash(phone, 20 - i)), expect(tv.locator('.td__call--now').first()).toBeVisible().then(() => shot(tv, 'Steeplechase-eight'))]);
  const spill = await tv.locator('.td__lane').evaluateAll((lanes) =>
    lanes.flatMap((lane) => {
      const { top, bottom, height } = lane.getBoundingClientRect();
      return Array.from(lane.querySelectorAll('.td__fence'), (fence) => {
        const box = fence.getBoundingClientRect();
        return Math.max(top - box.top, box.bottom - bottom) / height;
      });
    }),
  );
  expect(spill).toHaveLength(32);
  // Only the far post's tip stands above the lane.
  expect(Math.max(...spill)).toBeLessThan(0.2);
});
