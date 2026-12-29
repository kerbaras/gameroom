import { expect, test } from '@playwright/test';
import { buttonCount, chooseGame, gesture, openPhone, openTv } from './harness';

test('Conductor: a player who taps on every cue outscores one who never taps, through to the results', async ({ browser }) => {
  test.setTimeout(150_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expect(tv.getByTestId('seat')).toHaveCount(2);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'Conductor');
  await gesture(ann.getByTestId('gesture'));

  // Each musician is the character that player built, and each has a different instrument.
  await expect(tv.locator('.cnd-seat')).toHaveCount(2);
  for (const [i, look] of looks.entries()) await expect(tv.locator('.cnd-seat').nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  const roles = await Promise.all([ann, bob].map((phone) => phone.locator('.cnd-pad__role').innerText()));
  expect(roles[0]).not.toBe(roles[1]);
  for (const phone of [ann, bob]) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);

  // Ann's thumb: touch the pad on the frame each note reaches the ring.
  await ann.evaluate(() => {
    const tapped = new WeakSet<Element>();
    const init = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 195, clientY: 400 };
    requestAnimationFrame(function frame() {
      const pad = document.querySelector('.cnd-pad');
      for (const note of pad?.querySelectorAll<HTMLElement>('.cnd-note') ?? []) {
        if (tapped.has(note) || parseFloat(note.style.top) < 99.5) continue;
        tapped.add(note);
        pad!.dispatchEvent(new PointerEvent('pointerdown', init));
        pad!.dispatchEvent(new PointerEvent('pointerup', init));
      }
      requestAnimationFrame(frame);
    });
  });

  // Cues fall on the TV and on the phone, and Ann's taps land.
  await expect(tv.locator('.cnd-note').first()).toBeVisible({ timeout: 10_000 });
  await expect(tv.getByTestId('seat-0').locator('.cnd-seat__call')).toHaveAttribute('data-grade', /[pg]/, { timeout: 15_000 });
  await expect(tv.getByTestId('seat-0')).toContainText('in a row', { timeout: 20_000 });
  await expect(tv.locator('.cnd__headline')).toContainText('solo', { timeout: 30_000 });

  await expect(tv.locator('.cnd[data-phase="encore"]')).toBeVisible({ timeout: 100_000 });
  const scores = await tv.locator('.cnd-seat__name small').allInnerTexts();
  expect(parseInt(scores[0]!)).toBeGreaterThanOrEqual(85);
  expect(scores[1]).toBe('0%');

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 15_000 });
  await expect(tv.getByTestId('result').first()).toContainText('Ann');
});
