import { expect, type Locator, type Page } from '@playwright/test';
import { buttonCount, buttons, chooseGame, endGame, expectSeats, gesture, openPhone, openTv, test, type Transport } from './harness';

const finger = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
/** Puts a finger on the pad `across` of the way from its left edge. */
async function touchDown(pad: Locator, across: number) {
  const box = (await pad.boundingBox())!;
  await pad.dispatchEvent('pointerdown', { ...finger, clientX: box.x + box.width * across, clientY: box.y + box.height / 2 });
}
const lift = (pad: Locator) => pad.dispatchEvent('pointerup', finger);
/** Leans the phone `gamma` degrees to the right, the way its orientation sensor reports it. */
const lean = (phone: Page, gamma: number) =>
  phone.evaluate((gamma) => void window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 40, gamma })), gamma);

/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png` });
};

async function startJetskiDash(browser: Parameters<typeof openTv>[0], transport?: Transport, swipesUp = 0) {
  const { tv, joinUrl } = await openTv(browser, transport);
  // Ann refuses motion and steers by touch; Bob allows it and tilts.
  const ann = await openPhone(browser, joinUrl, 'Ann', transport, true);
  await expect(ann.getByRole('heading', { name: "You're in, Ann!" })).toBeVisible();
  const bob = await openPhone(browser, joinUrl, 'Bob', transport);
  await expect(bob.getByRole('heading', { name: "You're in, Bob!" })).toBeVisible();
  await expectSeats(tv, ['Ann', 'Bob']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((seats) => seats.map((seat) => seat.getAttribute('data-avatar')));
  await chooseGame(ann, 'Jetski Dash');
  for (let i = 0; i < swipesUp; i++) await gesture(ann.getByTestId('gesture'), 'up');
  if (swipesUp) await shot(tv, `jetski-dash-pick-${swipesUp}`);
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'jetski-dash');
  return { tv, ann, bob, looks };
}

/** How far across the TV each rider is, 0 (left) to 1, in board order at the time of asking, read off a picture of the bay. */
async function ridersAcross(tv: Page, names: string[]) {
  const tags = await tv.getByTestId('jd-rider').evaluateAll(
    (chips, names) =>
      names.map((name) => (chips.find((chip) => chip.textContent!.startsWith(name)) as HTMLElement).style.getPropertyValue('--player')),
    names,
  );
  // The bay is drawn by whichever renderer the stage got, so its pixels are read from a screenshot, not from the canvas.
  const picture = (await tv.getByTestId('jd-bay').screenshot()).toString('base64');
  return tv.evaluate(async ([picture, tags]) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const g = canvas.getContext('2d')!;
    g.drawImage(bitmap, 0, 0);
    const from = Math.round(canvas.height * 0.35);
    const { data, width } = g.getImageData(0, from, canvas.width, canvas.height - from);
    // A rider's name is the first thing down the bay in their player's colour. Their jetski, below it, has that colour too,
    // but the rider beside them can hide part of it.
    const nameHeight = canvas.height * 0.032;
    return tags.map((tag) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(tag.slice(i, i + 2), 16));
      let sum = 0;
      let count = 0;
      let top = Infinity;
      for (let i = 0; i < data.length && i / 4 / width < top + nameHeight; i += 4) {
        if (data[i] === r && data[i + 1] === g && data[i + 2] === b) {
          top = Math.min(top, Math.floor(i / 4 / width));
          sum += (i / 4) % width;
          count++;
        }
      }
      return count ? sum / count / width : NaN;
    });
  }, [picture, tags] as const);
}

for (const transport of ['ws', 'sse'] as const) {
  test(`Jetski Dash over ${transport}: tilting steers, and a phone that refused motion steers by touch`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { tv, ann, bob, looks } = await startJetskiDash(browser, transport);

    // The game owns the screen and draws its own scene.
    await expect(tv.locator('.tv__bar, .lobby, .home')).toHaveCount(0);
    expect(await tv.getByTestId('jd-bay').evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([1280, 720]);
    await expect(tv.getByTestId('jd-rider')).toHaveCount(2);
    // Each player rides as the character they joined with.
    expect(looks).toHaveLength(2);
    for (const look of looks) await expect(tv.locator(`[data-testid="jd-rider"] .avatar[data-avatar="${look}"]`)).toHaveCount(1);
    await expect(buttons(ann)).toHaveCount(1); // End game
    expect(await buttonCount(bob)).toBe(0);

    const annPad = ann.getByTestId('gesture');
    const bobPad = bob.getByTestId('gesture');
    await expect(ann.getByTestId('controller-stick')).toHaveAttribute('data-by', 'touch');
    await expect(annPad).toHaveAccessibleName('Hold a side to steer');
    // A phone that cannot feel a lean says which half steers, until the race is on.
    await expect(annPad).toContainText('Hold a side to steer');
    await expect(tv.getByTestId('jd-banner')).toHaveText('Go!', { timeout: 10_000 });
    await expect(annPad).toHaveText('◀▶');
    const [annStart, bobStart] = (await ridersAcross(tv, ['Ann', 'Bob'])) as [number, number];

    // Ann holds the left side of her phone: her jetski goes left and stays there when she lets go.
    await touchDown(annPad, 0.2);
    await expect(annPad).toHaveAttribute('data-state', 'left');
    await expect.poll(async () => (await ridersAcross(tv, ['Ann']))[0], { timeout: 5_000 }).toBeLessThan(annStart - 0.1);
    // Her thumb sliding a little while it holds does not turn her the other way.
    const annBox = (await annPad.boundingBox())!;
    await annPad.dispatchEvent('pointermove', { ...finger, clientX: annBox.x + annBox.width * 0.4, clientY: annBox.y + annBox.height / 2 });
    await expect(annPad).toHaveAttribute('data-state', 'left');
    await lift(annPad);
    await expect(annPad).toHaveAttribute('data-state', 'centre');

    // Bob leans his phone to the right: his jetski goes right.
    await lean(bob, 30);
    await expect(bob.getByTestId('controller-stick')).toHaveAttribute('data-by', 'tilt');
    await expect(bobPad).toHaveAttribute('data-state', 'right');
    await expect(bobPad).toHaveAccessibleName('Tilt to steer');
    await expect.poll(async () => (await ridersAcross(tv, ['Bob']))[0], { timeout: 5_000 }).toBeGreaterThan(bobStart + 0.1);
    await lean(bob, 1);
    await expect(bobPad).toHaveAttribute('data-state', 'centre');
    // A finger still steers a phone that tilts.
    await touchDown(bobPad, 0.2);
    await expect(bobPad).toHaveAttribute('data-state', 'left');
    await lift(bobPad);
    // So do the arrow keys, for someone who can neither tilt nor hold.
    await bobPad.press('ArrowLeft');
    await expect(bobPad).toHaveAttribute('data-state', 'left');
    await bobPad.press('ArrowRight');
    await expect(bobPad).toHaveAttribute('data-state', 'right');
    await bobPad.press('ArrowUp');
    await expect(bobPad).toHaveAttribute('data-state', 'centre');

    if (transport === 'sse') {
      await endGame(ann);
      await expect(tv.getByTestId('stage')).toHaveCount(0);
      return;
    }
    // Nobody steers again: the race still runs to the line and hands the console its results.
    await expect(tv.getByTestId('jd-banner')).toHaveText('Finish!', { timeout: 70_000 });
    await expect(tv.getByTestId('stage')).toHaveCount(0, { timeout: 10_000 });
    await expect(tv.getByTestId('results')).toBeVisible();
  });
}

test('Jetski Dash: riders steering into the same water stay side by side on the TV, none hidden', async ({ browser }) => {
  const { tv, ann, bob } = await startJetskiDash(browser);
  await expect(tv.getByTestId('jd-banner')).toHaveText('Go!', { timeout: 10_000 });
  // Both hold right until the bank stops them: the second queues up beside the first instead of riding under them.
  await touchDown(ann.getByTestId('gesture'), 0.8);
  await touchDown(bob.getByTestId('gesture'), 0.8);
  const bay = (await tv.getByTestId('jd-bay').boundingBox())!;
  const apart = () =>
    expect.poll(
      async () => {
        const [annAt, bobAt] = (await ridersAcross(tv, ['Ann', 'Bob'])) as [number, number];
        return annAt > 0.6 && bobAt > 0.6 ? Math.abs(annAt - bobAt) * bay.width : NaN;
      },
      { timeout: 10_000 },
    );
  // The race keeps them 0.085 of the 384 px lane apart, which this TV draws at twice the size: 65 px, give or take how their names sit.
  await apart().toBeLessThan(73);
  await apart().toBeGreaterThan(57);
  await endGame(ann);
});

for (const [swipesUp, bay, name] of [[0, 'lagoon', 'Lagoon'], [1, 'reef', 'Reef'], [2, 'rapids', 'Rapids']] as const) {
  test(`Jetski Dash: the ${name} is raced from the level the host picked, with the same controls`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { tv, ann, bob } = await startJetskiDash(browser, undefined, swipesUp);
    await expect(tv.getByTestId('jd-bay')).toHaveAttribute('data-bay', bay);
    await expect(tv.getByTestId('jd-banner')).toHaveText('Go!', { timeout: 10_000 });
    const annPad = ann.getByTestId('gesture');
    await expect(annPad).toHaveAccessibleName('Hold a side to steer');
    expect(await buttonCount(bob)).toBe(0);
    await shot(tv, `jetski-dash-${bay}-start`);

    // Steering is what it is on every bay.
    const [annStart] = (await ridersAcross(tv, ['Ann'])) as [number];
    await touchDown(annPad, 0.2);
    await expect.poll(async () => (await ridersAcross(tv, ['Ann']))[0], { timeout: 5_000 }).toBeLessThan(annStart - 0.1);
    await lift(annPad);
    for (const [after, part] of [[9_000, 'early'], [12_000, 'middle'], [12_000, 'late']] as const) {
      await tv.waitForTimeout(after);
      await shot(tv, `jetski-dash-${bay}-${part}`);
    }

    await expect(tv.getByTestId('jd-banner')).toHaveText('Finish!', { timeout: 70_000 });
    await shot(tv, `jetski-dash-${bay}-finish`);
    await expect(tv.getByTestId('results')).toBeVisible({ timeout: 10_000 });
  });
}
