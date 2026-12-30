import { expect, test, type Page } from '@playwright/test';
import { buttonCount, chooseGame, gesture, openPhone, openTv, textsOf } from './harness';

const NAMES = ['Ann', 'Bob', 'Cy', 'Dee'];
const big = (phone: Page) => phone.getByTestId('ptp-big');

test('Pass the Panic: four players swipe the bomb along the row, deflect it, and play down to the results', async ({ browser }) => {
  test.setTimeout(150_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of NAMES) phones.push(await openPhone(browser, joinUrl, name));
  await expect(tv.getByTestId('seat')).toHaveCount(4);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(phones[0]!, 'Pass the Panic');
  await gesture(phones[0]!.getByTestId('gesture'));

  // Everyone stands in the row as the character they built, and the phone is one gesture surface.
  const seats = tv.getByTestId('ptp-seat');
  await expect(seats).toHaveCount(4);
  for (const [i, look] of looks.entries()) await expect(seats.nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  for (const phone of phones) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);
  await expect(tv.getByTestId('ptp-bomb')).toBeVisible();
  await expect(tv.locator('.ptp__bat')).toBeVisible();

  // The holder swipes right: the bomb lands on the next player along.
  await expect(tv.locator('.ptp')).toHaveAttribute('data-phase', 'play', { timeout: 8_000 });
  await expect(tv.locator('.ptp__bat')).toHaveCount(0);
  const first = await seats.evaluateAll((els) => els.findIndex((el) => ['hold', 'panic'].includes(el.getAttribute('data-pose')!)));
  expect(first).toBeGreaterThanOrEqual(0);
  await expect(big(phones[first]!)).toHaveText(/Pass/);
  // The holder's phone points at both neighbours by name; nobody else's phone shows a way to go, or more than one short line.
  await expect(phones[first]!.locator('.ptp-arrow')).toHaveCount(2);
  await expect(phones[first]!.locator('.ptp-arrow [data-sprite]')).toHaveCount(2);
  await expect(phones[first]!.locator('.ptp-pad__names b')).toHaveText([NAMES[(first + 3) % 4]!, NAMES[(first + 1) % 4]!]);
  for (const [i, phone] of phones.entries()) {
    if (i === first) continue;
    await expect(phone.locator('.ptp-arrow, .ptp-pad__names')).toHaveCount(0);
    await expect(phone.locator('.ptp-pad')).toHaveText('Safe');
  }
  await gesture(phones[first]!.getByTestId('gesture'), 'right');
  const second = (first + 1) % 4;
  await expect(seats.nth(second)).toHaveAttribute('data-pose', /hold|panic/, { timeout: 4_000 });

  // They throw it back, and the first player taps to deflect it: it returns to the thrower.
  // The bomb is in the air for half a second, so the tap is lined up before the throw and lands as it comes in.
  const calls = await textsOf(tv.getByTestId('ptp-call'));
  const deflect = gesture(phones[first]!.getByTestId('gesture'), undefined, '[data-state=incoming]');
  await gesture(phones[second]!.getByTestId('gesture'), 'left');
  await deflect;
  await expect(phones[first]!.locator('.ptp-pad__shield')).toHaveAttribute('data-ready', 'false');
  await expect(seats.nth(first).locator('.ptp__badge')).toHaveAttribute('data-ready', 'false');
  await expect(seats.nth(second).locator('.ptp__badge')).toHaveAttribute('data-ready', 'true');
  await expect(seats.nth(second)).toHaveAttribute('data-pose', /hold|panic|boom/, { timeout: 4_000 });
  // The TV says so only while the bomb flies back, which is over by the time a busy machine looks.
  expect(await calls()).toContainEqual(expect.stringMatching(/Deflected/));

  // Nobody passes again: three bombs go off, one player is left, and the results come up.
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 120_000 });
  await expect(tv.getByTestId('result')).toHaveCount(4);
});
