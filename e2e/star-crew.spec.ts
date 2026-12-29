import { expect, test, type Locator, type Page } from '@playwright/test';
import { buttonCount, chooseGame, endGame, expectSeats, gesture, openPhone, openTv, type Transport } from './harness';

const SHOTS = process.env.STAR_CREW_SHOTS;
const finger = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
/** Puts a finger down at (x, y) of the pad, both 0..1. */
async function touchDown(pad: Locator, x: number, y: number, pointerId = 1) {
  const box = (await pad.boundingBox())!;
  await pad.dispatchEvent('pointerdown', { ...finger, pointerId, clientX: box.x + box.width * x, clientY: box.y + box.height * y });
}
const lift = (pad: Locator, pointerId = 1) => pad.dispatchEvent('pointerup', { ...finger, pointerId });

/**
 * What a phone's pad shows at this instant, or nothing once the pad is gone. The game leaves the screen on its own
 * clock, so a loop that plays until then reads and touches only what is there: a locator would wait for the pad to come back.
 */
const padNow = (phone: Page) =>
  phone.getByTestId('gesture').evaluateAll(([pad]) =>
    pad
      ? {
          job: pad.querySelector('[data-testid="sc-pad-job"]')?.textContent,
          live: !pad.hasAttribute('aria-disabled'),
          state: pad.getAttribute('data-state'),
        }
      : null,
  );
/** Puts a finger down at (x, y) of a phone's pad or lifts it, if the pad is still there. */
const touchNow = (phone: Page, type: 'pointerdown' | 'pointerup', pointerId = 1, x = 0.5, y = 0.5) =>
  phone.getByTestId('gesture').evaluateAll(
    ([pad], { type, init, x, y }) => {
      if (!pad) return;
      const box = pad.getBoundingClientRect();
      pad.dispatchEvent(new PointerEvent(type, { ...init, clientX: box.x + box.width * x, clientY: box.y + box.height * y }));
    },
    { type, init: { ...finger, pointerId }, x, y },
  );

async function startStarCrew(browser: Parameters<typeof openTv>[0], names: string[], transport?: Transport) {
  const { tv, joinUrl } = await openTv(browser, transport);
  const phones: Page[] = [];
  for (const name of names) {
    // Motion refused: the game is played by touch alone.
    const phone = await openPhone(browser, joinUrl, name, transport, true);
    await expect(phone.getByRole('heading', { name: `You're in, ${name}!` })).toBeVisible();
    phones.push(phone);
  }
  await expectSeats(tv, names);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((seats) => seats.map((seat) => seat.getAttribute('data-avatar')));
  await chooseGame(phones[0]!, 'Star Crew');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'star-crew');
  return { tv, phones, looks };
}

/** Where a colour is on the TV's canvas, as shares of its width and height: nothing if it is not there. */
const find = (tv: Page, hex: string) =>
  tv.getByTestId('sc-sky').evaluate((canvas: HTMLCanvasElement, hex: string) => {
    const { data, width, height } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    let [n, x, y, top] = [0, 0, 0, 1];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] !== r || data[i + 1] !== g || data[i + 2] !== b) continue;
      n++;
      x += ((i / 4) % width) / width;
      y += Math.floor(i / 4 / width) / height;
      top = Math.min(top, Math.floor(i / 4 / width) / height);
    }
    return n ? { x: x / n, y: y / n, top } : null;
  }, hex);
/** The first ship's fins are the only thing painted this colour. */
const FINS = '#f35427';
/** Where the first ship is. A ship that was just hit blinks, so this waits for a frame that has it. */
async function fins(tv: Page) {
  let at: Awaited<ReturnType<typeof find>> = null;
  await expect.poll(async () => (at = await find(tv, FINS)), { timeout: 5_000, intervals: [50] }).not.toBeNull();
  return at!;
}
/** Its bolts and the stripe along its roof share this one. */
const BOLT = '#ffcc57';

for (const transport of ['ws', 'sse'] as const) {
  test(`Star Crew over ${transport}: four phones each work one station of the same ship, by touch alone`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { tv, phones, looks } = await startStarCrew(browser, ['Ann', 'Bob', 'Cat', 'Dan'], transport);
    const [ann, bob, cat, dan] = phones as [Page, Page, Page, Page];

    // The game owns the screen and draws its own scene.
    await expect(tv.locator('.tv__bar, .lobby, .home')).toHaveCount(0);
    expect(await tv.getByTestId('sc-sky').evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([1280, 720]);
    // One ship, and everyone aboard is the character they joined with, each at a different station.
    await expect(tv.getByTestId('sc-crew')).toHaveCount(1);
    expect(await tv.getByTestId('sc-seat').evaluateAll((seats) => seats.map((seat) => seat.getAttribute('data-station')))).toEqual(['lift', 'strafe', 'aim', 'fire']);
    expect(looks).toHaveLength(4);
    for (const look of looks) await expect(tv.locator(`[data-testid="sc-seat"] .avatar[data-avatar="${look}"]`)).toHaveCount(1);
    await expect(ann.getByTestId('sc-pad-job')).toHaveText('Up & Down');
    await expect(bob.getByTestId('sc-pad-job')).toHaveText('Left & Right');
    await expect(cat.getByTestId('sc-pad-job')).toHaveText('Aim');
    await expect(dan.getByTestId('sc-pad-job')).toHaveText('Fire');
    expect(await buttonCount(ann)).toBe(1); // End game
    for (const phone of [bob, cat, dan]) expect(await buttonCount(phone)).toBe(0);
    if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-ready.png` });
    if (SHOTS) await ann.screenshot({ path: `${SHOTS}/pad-ready.png` });

    await expect(tv.getByTestId('sc-banner')).toHaveText('Go!', { timeout: 10_000 });
    const start = (await fins(tv));

    // Ann's phone only moves the ship up and down.
    const lifter = ann.getByTestId('gesture');
    await touchDown(lifter, 0.5, 0.1);
    await expect(lifter).toHaveAttribute('data-state', 'y-1');
    await expect.poll(async () => (await fins(tv)).y, { timeout: 5_000 }).toBeLessThan(0.25);
    if (SHOTS) await ann.screenshot({ path: `${SHOTS}/pad-lift.png` });
    await lift(lifter);
    await expect(lifter).toHaveAttribute('data-state', 'idle');
    const stopped = (await fins(tv));
    expect(Math.abs(stopped.x - start.x)).toBeLessThan(0.02);

    // A screen reader's activation is a press and a release at once: it nudges the ship and lets go.
    await lifter.evaluate((pad: HTMLElement) => pad.click());
    await expect(lifter).toHaveAttribute('data-state', 'idle');
    await tv.waitForTimeout(700);
    expect(Math.abs((await fins(tv)).y - stopped.y)).toBeLessThan(0.04);

    // Bob's only moves it left and right.
    const strafer = bob.getByTestId('gesture');
    await touchDown(strafer, 0.9, 0.5);
    await expect(strafer).toHaveAttribute('data-state', 'x1');
    await expect.poll(async () => (await fins(tv)).x, { timeout: 5_000 }).toBeGreaterThan(start.x + 0.25);
    await lift(strafer);
    if (SHOTS) await bob.screenshot({ path: `${SHOTS}/pad-strafe.png` });
    expect(Math.abs((await fins(tv)).y - stopped.y)).toBeLessThan(0.03);

    // Cat's turns the cannon and Dan's fires it: bring the ship down, point the cannon up, and the bolts fly up the screen.
    await touchDown(lifter, 0.5, 0.9);
    await expect.poll(async () => (await fins(tv)).y, { timeout: 5_000 }).toBeGreaterThan(0.7);
    await lift(lifter);
    const trigger = dan.getByTestId('gesture');
    const hull = await fins(tv);
    const aimer = cat.getByTestId('gesture');
    await touchDown(aimer, 0.5, 0.1);
    await expect(aimer).toHaveAttribute('data-state', 'rot-1');
    await tv.waitForTimeout(900);
    await lift(aimer);
    await expect
      .poll(async () => {
        await touchDown(trigger, 0.5, 0.5);
        await lift(trigger);
        // A bolt crosses the sky in under half a second: look several times straight after the tap.
        let top = 1;
        for (let look = 0; look < 4; look++) top = Math.min(top, (await find(tv, BOLT))?.top ?? 1);
        return top;
      }, { timeout: 8_000, intervals: [0] })
      .toBeLessThan(hull.top - 0.3);
    if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-play.png` });
    if (SHOTS) await dan.screenshot({ path: `${SHOTS}/pad-fire.png` });

    // A phone at the wrong station does nothing: Dan cannot steer.
    const before = (await fins(tv));
    await touchDown(trigger, 0.5, 0.05);
    await tv.waitForTimeout(500);
    await lift(trigger);
    expect(Math.abs((await fins(tv)).y - before.y)).toBeLessThan(0.03);

    await endGame(ann);
    await expect(tv.getByTestId('stage')).toHaveCount(0);
  });
}

test('Star Crew: a crew of two flies, shoots, swaps seats every wave and lands on the results', async ({ browser }) => {
  test.setTimeout(150_000);
  const { tv, phones } = await startStarCrew(browser, ['Ann', 'Bob']);
  const [ann, bob] = phones as [Page, Page];
  await expect(ann.getByTestId('sc-pad-job')).toHaveText('Pilot');
  await expect(bob.getByTestId('sc-pad-job')).toHaveText('Gunner');
  await expect(tv.getByTestId('sc-banner')).toHaveText('Go!', { timeout: 10_000 });

  // The gunner holds one finger on the top edge to aim and taps the middle with another to shoot.
  const gunner = bob.getByTestId('gesture');
  await touchDown(gunner, 0.5, 0.1);
  await expect(gunner).toHaveAttribute('data-state', 'rot-1');
  await touchDown(gunner, 0.5, 0.5, 2);
  await lift(gunner, 2);
  await expect(gunner).toHaveAttribute('data-state', 'rot-1');
  await lift(gunner);
  await expect(gunner).toHaveAttribute('data-state', 'idle');

  // Whoever is the gunner keeps shooting straight ahead while the pilot sweeps the ship up and down: together they score.
  const score = async () => Number(await tv.getByTestId('sc-score').innerText());
  const crew = async () => {
    const pads = await Promise.all([ann, bob].map(padNow));
    const pilot = pads.findIndex((pad) => pad?.job === 'Pilot');
    if (pilot < 0 || !pads[pilot]!.live) return;
    const up = Math.floor(Date.now() / 1300) % 2 === 0;
    if (pads[pilot]!.state !== (up ? 'y-1' : 'y1')) {
      await touchNow(phones[pilot]!, 'pointerup');
      await touchNow(phones[pilot]!, 'pointerdown', 1, 0.5, up ? 0.05 : 0.95);
    }
    await touchNow(phones[1 - pilot]!, 'pointerdown', 2);
    await touchNow(phones[1 - pilot]!, 'pointerup', 2);
  };
  await expect.poll(async () => (await crew(), await score()), { timeout: 30_000, intervals: [150] }).toBeGreaterThan(0);
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-two.png` });

  // After the first wave the seats swap: Ann is now the gunner and Bob the pilot.
  await expect(tv.getByTestId('sc-banner')).toHaveText('Swap seats!', { timeout: 30_000 });
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-swap.png` });
  await expect(ann.getByTestId('sc-pad-job')).toHaveText('Gunner');
  await expect(bob.getByTestId('sc-pad-job')).toHaveText('Pilot');
  expect(await tv.getByTestId('sc-seat').evaluateAll((seats) => seats.map((seat) => seat.getAttribute('data-station')))).toEqual(['gun', 'steer']);

  await expect.poll(async () => (await crew(), tv.getByTestId('results').count()), { timeout: 90_000, intervals: [150] }).toBe(1);
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-results.png` });
});
