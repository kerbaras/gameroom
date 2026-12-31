import { expect, type Locator, type Page } from '@playwright/test';
import { buttonCount, buttons, chooseGame, endGame, expectSeats, gesture, openPhone, openTv, test, type Transport } from './harness';

const finger = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
/** Puts a finger on the pad `down` of the way from its top edge. */
async function touchDown(pad: Locator, down: number) {
  const box = (await pad.boundingBox())!;
  await pad.dispatchEvent('pointerdown', { ...finger, clientX: box.x + box.width / 2, clientY: box.y + box.height * down });
}
const lift = (pad: Locator) => pad.dispatchEvent('pointerup', finger);
/** Holds the phone `beta` degrees up from flat, the way its orientation sensor reports it. */
const hold = (phone: Page, beta: number) =>
  phone.evaluate((beta) => void window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta, gamma: 0 })), beta);

/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png` });
};

async function startPaperPlanes(browser: Parameters<typeof openTv>[0], transport?: Transport, swipesUp = 0) {
  const { tv, joinUrl } = await openTv(browser, transport);
  // Ann refuses motion and steers by touch; Bob allows it and tilts.
  const ann = await openPhone(browser, joinUrl, 'Ann', transport, true);
  await expect(ann.getByRole('heading', { name: "You're in, Ann!" })).toBeVisible();
  const bob = await openPhone(browser, joinUrl, 'Bob', transport);
  await expect(bob.getByRole('heading', { name: "You're in, Bob!" })).toBeVisible();
  await expectSeats(tv, ['Ann', 'Bob']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((seats) => seats.map((seat) => seat.getAttribute('data-avatar')));
  await chooseGame(ann, 'Paper Planes');
  for (let i = 0; i < swipesUp; i++) await gesture(ann.getByTestId('gesture'), 'up');
  if (swipesUp) await shot(tv, `paper-planes-pick-${swipesUp}`);
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'paper-planes');
  return { tv, ann, bob, looks };
}

/** What a player could read on the phone: its text without the two arrows of the stick. */
const words = async (phone: Page) => (await phone.locator('.controller').innerText()).replace(/[▲▼\s]/g, '');
const flier = (tv: Page, name: string) => tv.getByTestId('pln-flier').filter({ hasText: name });
const metres = async (chip: Locator) => parseInt(await chip.getByTestId('pln-metres').innerText(), 10);

for (const transport of ['ws', 'sse'] as const) {
  test(`Paper Planes over ${transport}: tilting flies the plane, and a phone that refused motion flies by touch`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { tv, ann, bob, looks } = await startPaperPlanes(browser, transport);

    // The game owns the screen and draws its own scene.
    await expect(tv.locator('.tv__bar, .lobby, .home')).toHaveCount(0);
    expect(await tv.getByTestId('pln-sky').evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([1280, 720]);
    await expect(tv.getByTestId('pln-flier')).toHaveCount(2);
    // Each player flies as the character they joined with.
    expect(looks).toHaveLength(2);
    for (const look of looks) await expect(tv.locator(`[data-testid="pln-flier"] .avatar[data-avatar="${look}"]`)).toHaveCount(1);
    await expect(buttons(ann)).toHaveCount(1); // End game
    expect(await buttonCount(bob)).toBe(0);

    const annPad = ann.getByTestId('gesture');
    const bobPad = bob.getByTestId('gesture');
    await expect(ann.getByTestId('controller-stick')).toHaveAttribute('data-by', 'touch');
    await expect(annPad).toHaveAccessibleName('Hold the top to climb, the bottom to dive');
    await expect(annPad).toContainText('Hold the top to climb, the bottom to dive');
    // Bob's phone settles in his hand before the throw: that is where level is.
    await hold(bob, 40);
    await expect(bob.getByTestId('controller-stick')).toHaveAttribute('data-by', 'tilt');
    await expect(bobPad).toHaveAccessibleName('Tilt back to climb, forward to dive');
    await expect(bobPad.locator('.controller__cue')).toHaveAttribute('data-sprite', 'tiltY');
    await expect(bobPad).toHaveAttribute('data-state', 'centre');
    // The countdown is on the TV: the phone shows the stick and the cue, with no words.
    await expect(ann.getByTestId('controller-big')).toHaveCount(0);
    await expect(tv.locator('.pln__how')).toBeVisible();
    await expect(tv.getByTestId('pln-banner')).toHaveText('Throw!', { timeout: 10_000 });
    await expect(annPad).toHaveText('▼▲');

    // Bob tips his phone back and the nose comes up, forward and it goes down, level and it levels.
    await hold(bob, 65);
    await expect(bobPad).toHaveAttribute('data-state', 'up');
    await hold(bob, 15);
    await expect(bobPad).toHaveAttribute('data-state', 'down');
    await hold(bob, 41);
    await expect(bobPad).toHaveAttribute('data-state', 'centre');

    // Ann holds the top half, then the bottom half: she dives into the lake while Bob glides on.
    await touchDown(annPad, 0.2);
    await expect(annPad).toHaveAttribute('data-state', 'up');
    // Her thumb sliding a little while it holds does not flip the stick.
    const annBox = (await annPad.boundingBox())!;
    await annPad.dispatchEvent('pointermove', { ...finger, clientX: annBox.x + annBox.width / 2, clientY: annBox.y + annBox.height * 0.4 });
    await expect(annPad).toHaveAttribute('data-state', 'up');
    await lift(annPad);
    await expect(annPad).toHaveAttribute('data-state', 'centre');
    // In the air the distance ticks on the TV only: nothing on a phone is there to be read.
    await expect.poll(() => metres(flier(tv, 'Bob'))).toBeGreaterThan(5);
    for (const phone of [ann, bob]) expect(await words(phone)).toBe('');
    await touchDown(annPad, 0.8);
    await expect(annPad).toHaveAttribute('data-state', 'down');
    await expect(flier(tv, 'Ann')).toHaveAttribute('data-down', 'true', { timeout: 8_000 });
    await lift(annPad);
    await expect(ann.getByTestId('controller-big')).toHaveText('2nd');
    await expect(ann.getByText('Splashdown!')).toBeVisible();
    await expect(ann.getByTestId('controller-stick')).toHaveCount(0);
    const annFlew = await metres(flier(tv, 'Ann'));
    expect(annFlew).toBeGreaterThan(20);
    await expect(flier(tv, 'Bob')).not.toHaveAttribute('data-down', 'true');
    await expect.poll(() => metres(flier(tv, 'Bob')), { timeout: 5_000 }).toBeGreaterThan(annFlew + 15);
    // The leader is listed first.
    await expect(tv.getByTestId('pln-flier').first()).toContainText('Bob');

    // A finger still flies a phone that tilts.
    await touchDown(bobPad, 0.2);
    await expect(bobPad).toHaveAttribute('data-state', 'up');
    await lift(bobPad);
    await expect(bobPad).toHaveAttribute('data-state', 'centre');
    // So do the arrow keys, for someone who can neither tilt nor hold.
    await bobPad.press('ArrowDown');
    await expect(bobPad).toHaveAttribute('data-state', 'down');
    await bobPad.press('ArrowUp');
    await expect(bobPad).toHaveAttribute('data-state', 'up');
    // Climbing until the plane stalls is felt in the hand, not read.
    await bob.evaluate(() => Object.assign(navigator, { vibrate: (pattern: unknown) => (document.title = JSON.stringify(pattern)) }));
    await expect(bob).toHaveTitle('[40,60,40]', { timeout: 10_000 });
    await bobPad.press('ArrowLeft');
    await expect(bobPad).toHaveAttribute('data-state', 'centre');

    if (transport === 'sse') {
      await endGame(ann);
      await expect(tv.getByTestId('stage')).toHaveCount(0);
      return;
    }
    // Nobody steers again: Bob still comes down by himself and the console gets its results.
    await expect(tv.getByTestId('pln-banner')).toHaveText('Splashdown!', { timeout: 60_000 });
    expect(await metres(flier(tv, 'Ann'))).toBe(annFlew);
    await expect(tv.getByTestId('stage')).toHaveCount(0, { timeout: 10_000 });
    await expect(tv.getByTestId('results')).toBeVisible();
  });
}

for (const [swipesUp, sky, name] of [[0, 'lakeside', 'Lakeside'], [1, 'storm-front', 'Storm Front'], [2, 'canyon', 'Canyon']] as const) {
  test(`Paper Planes: the ${name} is flown from the level the host picked, with the same controls`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { tv, ann, bob } = await startPaperPlanes(browser, undefined, swipesUp);
    await expect(tv.getByTestId('pln-sky')).toHaveAttribute('data-sky', sky);
    const annPad = ann.getByTestId('gesture');
    const bobPad = bob.getByTestId('gesture');
    await hold(bob, 40);
    // The phones are what they are over every sky.
    await expect(annPad).toHaveAccessibleName('Hold the top to climb, the bottom to dive');
    await expect(bobPad).toHaveAccessibleName('Tilt back to climb, forward to dive');
    expect(await buttonCount(bob)).toBe(0);
    await shot(tv, `paper-planes-${sky}-hill`);

    // Ann noses up off the hill, which under the Canyon's roof is a scrape; Bob glides level.
    await expect.poll(() => metres(flier(tv, 'Bob')), { timeout: 15_000 }).toBeGreaterThan(5);
    await touchDown(annPad, 0.1);
    await tv.waitForTimeout(1_600);
    await shot(tv, `paper-planes-${sky}-climb`);
    await lift(annPad);
    for (const part of ['early', 'middle', 'late']) {
      await tv.waitForTimeout(3_000);
      await shot(tv, `paper-planes-${sky}-${part}`);
    }

    await expect(tv.getByTestId('results')).toBeVisible({ timeout: 120_000 });
  });
}
