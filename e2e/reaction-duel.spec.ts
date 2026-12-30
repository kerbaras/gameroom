import { expect, test, type Page } from '@playwright/test';
import { PHONE, chooseGame, gesture, openTv } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 1, color: 3, outfit: 2, accessory: 3 } },
  { name: 'Cleo', avatar: { animal: 3, color: 2, outfit: 4, accessory: 2 } },
];

test('each player runs the track as the avatar they built, through to the results', async ({ browser }) => {
  test.setTimeout(120_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const { name, avatar } of CAST) {
    const context = await browser.newContext(PHONE);
    await context.addInitScript((look) => localStorage.setItem('gameroom.avatar', JSON.stringify(look)), avatar);
    const phone = await context.newPage();
    await phone.goto(joinUrl);
    await phone.getByLabel('Your name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).tap();
    await expect(phone.locator('.me')).toBeVisible();
    phones.push(phone);
  }
  await chooseGame(phones[0]!, 'Reaction Duel');
  await gesture(phones[0]!.getByTestId('gesture'));

  const light = tv.getByTestId('rd-light');
  const runners = tv.getByTestId('rd-runner');
  const pads = phones.map((phone) => phone.locator('.controller'));
  for (let round = 1; round <= 5; round++) {
    await expect(light).toHaveAttribute('data-state', 'wait', { timeout: 10_000 });
    await expect(runners).toHaveCount(CAST.length);
    // The start lights and the phone's cue are the sprite kit's.
    await expect(light.locator('[data-sprite="stoplight"]')).toHaveCount(2);
    await expect(pads[0]!.locator('[data-sprite="tap"]')).toBeVisible();
    for (const [i, { name, avatar }] of CAST.entries()) {
      const sprite = runners.nth(i).locator('.avatar');
      await expect(sprite).toHaveAttribute('data-avatar', Object.values(avatar).join('.'));
      await expect(sprite).toHaveAccessibleName(name);
    }
    // Round 2: Bob jumps the light and Cleo never taps.
    if (round === 2) {
      await expect(pads[1]!).toHaveClass(/controller--wait/);
      await gesture(pads[1]!.getByTestId('gesture'));
      await expect(pads[1]!).toContainText('Too soon!');
    }
    await expect(light).toHaveAttribute('data-state', 'go', { timeout: 10_000 });
    const tapping = round === 2 ? [pads[0]!] : pads;
    for (const pad of tapping) await expect(pad).toHaveClass(/controller--go/);
    // Quicker than a person can react counts as a false start.
    await tv.waitForTimeout(200);
    await Promise.all(tapping.map((pad) => gesture(pad.getByTestId('gesture'))));
    await expect(light).toHaveAttribute('data-state', 'reveal', { timeout: 10_000 });
    // The time fits across the phone.
    for (const pad of tapping) {
      const words = pad.getByTestId('controller-big');
      await expect(words).toContainText(' ms');
      for (const part of [words, pad.locator('.controller__status')]) {
        const { left, right } = await part.evaluate((el) => el.getBoundingClientRect());
        expect(left).toBeGreaterThanOrEqual(0);
        expect(right).toBeLessThanOrEqual(PHONE.viewport.width);
      }
    }
    // The phones time their own taps, so who ran and who was fastest is not this test's to decide: only that everyone's run ends.
    await expect(tv.locator('[data-testid="rd-runner"]:is([data-action="win"], [data-action="idle"], [data-action="sleep"])')).toHaveCount(
      round === 2 ? CAST.length - 1 : CAST.length,
    );
    if (round === 2) {
      await expect(runners.nth(1)).toHaveAttribute('data-action', 'stun');
      await expect(runners.nth(2)).toHaveAttribute('data-action', 'sleep');
      await expect(runners.nth(1).locator('[data-sprite="stun"]')).toBeVisible();
      await expect(runners.nth(2).locator('[data-sprite="sleep"]')).toBeVisible();
      await expect(pads[2]!).toContainText('Too slow');
    }
  }
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 10_000 });
});
