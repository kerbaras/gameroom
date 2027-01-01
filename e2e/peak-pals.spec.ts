import { expect, type Page } from '@playwright/test';
import { COLS } from '@tapup/games/peak-pals/levels';
import { PLAYER_H, PLAYER_W } from '@tapup/games/peak-pals/logic';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

/** The left end of the first level's ledge, in tiles. */
const LEDGE = 9;

const POINTER = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };

/** The phone's two halves: one walks and the other jumps. */
const walkOn = (phone: Page) => phone.getByTestId('gesture').first();
const jumpOn = (phone: Page) => phone.getByTestId('gesture').nth(1);

/** Puts a thumb on the left or right half of the walking surface, and leaves it there. */
async function hold(phone: Page, side: 'left' | 'right') {
  const surface = walkOn(phone);
  const box = (await surface.boundingBox())!;
  await surface.dispatchEvent('pointerdown', {
    ...POINTER,
    clientX: box.x + box.width * (side === 'left' ? 0.25 : 0.75),
    clientY: box.y + box.height / 2,
  });
}
const lift = (phone: Page) => walkOn(phone).dispatchEvent('pointerup', POINTER);
const jump = async (phone: Page) => {
  await jumpOn(phone).dispatchEvent('pointerdown', POINTER);
  await jumpOn(phone).dispatchEvent('pointerup', POINTER);
};

/** Where a player is on the TV, in tiles: `x` is their middle and `y` their feet. */
const where = (tv: Page, i: number) =>
  tv.getByTestId('pp-pal').nth(i).evaluate((node) => {
    const style = (node as HTMLElement).style;
    return { x: Number(style.getPropertyValue('--x')), y: Number(style.getPropertyValue('--y')) };
  });

/** Jumps and starts walking in the same instant, as two thumbs landing together do. */
const leap = (phone: Page, side: 'left' | 'right') =>
  phone.evaluate(
    ({ side, pointer }) => {
      const [surface, jump] = document.querySelectorAll('[data-testid="gesture"]') as unknown as [Element, Element];
      const box = surface.getBoundingClientRect();
      jump.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, pointerId: 2 }));
      jump.dispatchEvent(new PointerEvent('pointerup', { ...pointer, pointerId: 2 }));
      surface.dispatchEvent(
        new PointerEvent('pointerdown', { ...pointer, clientX: box.x + box.width * (side === 'left' ? 0.25 : 0.75), clientY: box.y + box.height / 2 }),
      );
    },
    { side, pointer: POINTER },
  );

/**
 * Walks until the TV shows the player between `from` and `to`, turning back after walking past.
 * How far a walk overshoots depends on how busy the machine is, so one walk is not relied on.
 */
async function walkBetween(tv: Page, phone: Page, i: number, from: number, to: number) {
  await expect(async () => {
    const { x } = await where(tv, i);
    if (x >= from && x <= to) return;
    const nowAt = async () => (await where(tv, i)).x;
    if (x < from) {
      await hold(phone, 'right');
      await expect.poll(nowAt, { intervals: [30] }).toBeGreaterThanOrEqual(from);
    } else {
      await hold(phone, 'left');
      await expect.poll(nowAt, { intervals: [30] }).toBeLessThanOrEqual(to);
    }
    await lift(phone);
    const stopped = await nowAt();
    expect(stopped).toBeGreaterThanOrEqual(from);
    expect(stopped).toBeLessThanOrEqual(to);
  }).toPass({ timeout: 30_000 });
}

/** Holds a direction until the TV shows the player stopped at `x`, by a wall or by a friend. */
async function walkUntilStoppedAt(tv: Page, phone: Page, i: number, side: 'left' | 'right', x: number) {
  await hold(phone, side);
  await expect.poll(async () => (await where(tv, i)).x, { timeout: 10_000 }).toBeCloseTo(x, 1);
}

test('Peak Pals: one player stands on the other to reach the key, and both go through the door', async ({ browser }, testInfo) => {
  test.setTimeout(90_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);
  const shot = (name: string) => tv.screenshot({ path: testInfo.outputPath(`${name}.png`) });
  const seated = await tv.getByTestId('seat').locator('.avatar').evaluateAll((seats) => seats.map((seat) => seat.getAttribute('data-avatar')));

  await chooseGame(ann, 'Peak Pals');
  await gesture(walkOn(ann));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'peak-pals');
  await expect(tv.getByTestId('pp-pal')).toHaveCount(2);
  // Each player is the character they were seated as in the lobby.
  expect(seated[0]).not.toBe(seated[1]);
  for (const i of [0, 1]) await expect(tv.getByTestId('pp-pal').nth(i)).toHaveAttribute('data-avatar', seated[i]!);
  for (const phone of [ann, bob]) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);
  // The two thumbs get half of the phone each.
  await expect(jumpOn(bob)).toHaveText('Jump');
  const [walk, leapPad] = [(await walkOn(bob).boundingBox())!, (await jumpOn(bob).boundingBox())!];
  expect(Math.abs(walk.width - leapPad.width)).toBeLessThan(1);
  expect(Math.abs(walk.height - leapPad.height)).toBeLessThan(1);
  const ground = (await where(tv, 0)).y;
  await shot('1-start');

  // An arrow key walks for as long as it is down.
  const bobStart = (await where(tv, 1)).x;
  await walkOn(bob).focus();
  await bob.keyboard.down('ArrowRight');
  await expect.poll(async () => (await where(tv, 1)).x).toBeGreaterThan(bobStart + 0.5);
  // Space and the up arrow jump from there, and the walk goes on.
  const bobPal = tv.getByTestId('pp-pal').nth(1);
  for (const key of ['Space', 'ArrowUp']) {
    await expect(bobPal).not.toHaveAttribute('data-pose', 'jump');
    await bob.keyboard.press(key);
    await expect(bobPal).toHaveAttribute('data-pose', 'jump');
    await expect(walkOn(bob)).toHaveAttribute('data-state', 'right');
  }
  await bob.keyboard.up('ArrowRight');
  await expect(walkOn(bob)).toHaveAttribute('data-state', 'centre');
  await expect(bobPal).not.toHaveAttribute('data-pose', 'jump');

  // Moving on to the other control with the key still down lets go of the first.
  await walkOn(bob).focus();
  await bob.keyboard.down('ArrowRight');
  await expect(walkOn(bob)).toHaveAttribute('data-state', 'right');
  await bob.keyboard.press('Tab');
  await expect(jumpOn(bob)).toBeFocused();
  await expect(walkOn(bob)).toHaveAttribute('data-state', 'centre');
  await bob.keyboard.up('ArrowRight');

  // Two thumbs on the walking surface: the newest one leads, and lifting it hands back to the one still down.
  const surface = walkOn(bob);
  const box = (await surface.boundingBox())!;
  const at = (side: number) => ({ clientX: box.x + box.width * side, clientY: box.y + box.height / 2 });
  await surface.dispatchEvent('pointerdown', { ...POINTER, ...at(0.75) });
  await expect(surface).toHaveAttribute('data-state', 'right');
  await surface.dispatchEvent('pointerdown', { ...POINTER, pointerId: 2, isPrimary: false, ...at(0.25) });
  await expect(surface).toHaveAttribute('data-state', 'left');
  await surface.dispatchEvent('pointerup', { ...POINTER, pointerId: 2, isPrimary: false });
  await expect(surface).toHaveAttribute('data-state', 'right');
  await lift(bob);
  await expect(surface).toHaveAttribute('data-state', 'centre');

  // Nothing below depends on when an input lands: walls and friends stop the walks, and the one
  // walk that stops in the open has a window to stop in and turns back if it misses.

  // Ann backs up against the left wall and Bob walks up to her.
  await walkUntilStoppedAt(tv, ann, 0, 'left', PLAYER_W / 2);
  await lift(ann);
  await walkUntilStoppedAt(tv, bob, 1, 'left', PLAYER_W / 2 + PLAYER_W);

  // Still walking at her, Bob jumps: the wall stops him right above Ann, and he lands on her head.
  await jump(bob);
  // Her height alone would also match on his way up.
  await expect.poll(async () => (await where(tv, 1)).x).toBeCloseTo((await where(tv, 0)).x, 1);
  await expect.poll(async () => (await where(tv, 1)).y).toBeCloseTo(ground - PLAYER_H, 1);
  await lift(bob);
  await shot('2-stacked');

  // Ann carries him to within a jump of the ledge, short of standing under it. Alone, neither can jump that high.
  await walkBetween(tv, ann, 0, LEDGE - 2.5, LEDGE - 1);
  expect((await where(tv, 1)).y).toBeCloseTo(ground - PLAYER_H, 1);

  // From her head he reaches the ledge, where the key is.
  await leap(bob, 'right');
  await expect(tv.locator('.pp__key')).toHaveCount(0, { timeout: 10_000 });
  // From here the TV and the phones say what is next, not how to reach a key that is gone.
  await lift(bob);
  await expect(tv.getByTestId('pp-hint')).toHaveText('Bob has the key. Take it to the door!');
  await expect(bob.locator('.controller__note')).toHaveText('You have the key: take it to the door');
  await expect(ann.locator('.controller__note')).toHaveText('A friend has the key');
  await shot('3-key');
  await bob.screenshot({ path: testInfo.outputPath('phone-key.png') });
  await ann.screenshot({ path: testInfo.outputPath('phone-waiting.png') });

  // The key opens the door, and the level ends when both are through it.
  await hold(bob, 'right');
  await expect(tv.getByTestId('pp-door')).toHaveAttribute('data-open', 'true', { timeout: 15_000 });
  await lift(bob);
  await expect(tv.getByTestId('pp-clear')).toHaveCount(0);
  await expect(tv.getByTestId('pp-hint')).toHaveText('The door is open. Everyone walk in!');
  await expect(ann.locator('.controller__note')).toHaveText('The door is open: walk in');
  await shot('4-door-open');
  await ann.screenshot({ path: testInfo.outputPath('phone-door-open.png') });
  await hold(ann, 'right');
  await expect(tv.getByTestId('pp-clear')).toBeVisible({ timeout: 15_000 });
  await lift(ann);
  await shot('5-cleared');

  await expect(tv.getByTestId('pp-world')).toHaveAttribute('data-level', '1', { timeout: 10_000 });
  await expect(tv.getByTestId('pp-pal')).toHaveCount(2);
  await shot('6-level-2');
});

/** The chapters the host picks from: the level each starts on, and the sky over it. */
const CHAPTERS = [
  { chapter: 'Foothills', level: 0, first: 'Leg Up', sky: 'morning' },
  { chapter: 'Cliffs', level: 4, first: 'Dead Weight', sky: 'sunset' },
  { chapter: 'Summit', level: 8, first: 'Icefall', sky: 'winter' },
];

for (const [ups, { chapter, level, first, sky }] of CHAPTERS.entries()) test(`Peak Pals on the ${chapter}: the host picks the chapter, and the climb starts on its first level`, async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);

  await chooseGame(ann, 'Peak Pals');
  await expect(tv.locator('.home__tile--focus [data-testid="home-level"]')).toHaveText(CHAPTERS.map((each) => each.chapter));
  for (let i = 0; i < ups; i++) await gesture(walkOn(ann), 'up');
  await expect(tv.locator('.home__tile--focus [data-testid="home-level"][aria-current="true"]')).toHaveText(chapter);
  await gesture(walkOn(ann));
  await expect(tv.getByTestId('launch-level')).toHaveText(chapter);
  await expect(tv.getByTestId('pp-world')).toHaveAttribute('data-level', String(level));
  await expect(tv.locator('.pp')).toHaveClass(new RegExp(`pp--${sky}`));
  await expect(tv.locator('.pp__level strong')).toHaveText(`1/4 ${first}`);
  await expect(tv.getByTestId('pp-pal')).toHaveCount(2);
  if (process.env.LEVEL_SHOTS) await tv.screenshot({ path: `${process.env.LEVEL_SHOTS}/${ups + 1}-${chapter.toLowerCase()}.png` });
});

test('Peak Pals: a player against either side wall is drawn whole', async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);
  await chooseGame(ann, 'Peak Pals');
  await gesture(walkOn(ann));
  await expect(tv.getByTestId('pp-pal')).toHaveCount(2);

  /** How far a player's picture and name tag reach past the edges of the screen, in pixels. */
  const cutOff = (i: number) =>
    tv.getByTestId('pp-pal').nth(i).evaluate((pal) => {
      const stage = pal.closest('.pp')!.getBoundingClientRect();
      const drawn = [...pal.querySelectorAll('*')].map((part) => part.getBoundingClientRect());
      return Math.round(Math.max(0, ...drawn.map((box) => stage.left - box.left), ...drawn.map((box) => box.right - stage.right)));
    });

  await Promise.all([walkUntilStoppedAt(tv, ann, 0, 'left', PLAYER_W / 2), walkUntilStoppedAt(tv, bob, 1, 'right', COLS - PLAYER_W / 2)]);
  await tv.screenshot({ path: testInfo.outputPath('walls.png') });
  // The picture eases to where the player stopped.
  await expect.poll(() => cutOff(0)).toBe(0);
  await expect.poll(() => cutOff(1)).toBe(0);
});
