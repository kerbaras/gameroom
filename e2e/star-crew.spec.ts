import { expect, type Locator, type Page } from '@playwright/test';
import { LABEL_Y } from '@tapup/games/star-crew/logic';
import { buttonCount, chooseGame, endGame, expectSeats, gesture, openPhone, openTv, test, type Transport } from './harness';

const SHOTS = process.env.STAR_CREW_SHOTS;
const finger = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
/** Puts a finger down at (x, y) of a control, both 0..1. */
async function touchDown(control: Locator, x: number, y: number, pointerId = 1) {
  const box = (await control.boundingBox())!;
  await control.dispatchEvent('pointerdown', { ...finger, pointerId, clientX: box.x + box.width * x, clientY: box.y + box.height * y });
}
const lift = (control: Locator, pointerId = 1) => control.dispatchEvent('pointerup', { ...finger, pointerId });
const job = (phone: Page) => phone.getByTestId('controller-big');
/** How far the job's name sticks out of the card, in pixels. */
const jobOverflow = (phone: Page) =>
  job(phone).evaluate((el) => {
    const [word, room] = [el, el.closest('.controller')!].map((e) => e.getBoundingClientRect());
    return Math.round(Math.max(room!.left - word!.left, word!.right - room!.right));
  });
const controls = (phone: Page) => phone.getByTestId('gesture');
const CLIMB = 'Hold the top to climb, the bottom to dive';
const STRAFE = 'Hold a side to fly that way';
const AIM = 'Hold the top or bottom to aim';
const SHOOT = 'Tap to shoot';

/**
 * Puts a finger down at (x, y) of the control called `name` or lifts it, if the phone has it at this instant. The game
 * leaves the screen on its own clock, so a loop that plays until then touches only what is there.
 */
const touchNow = (phone: Page, name: string, type: 'pointerdown' | 'pointerup', y = 0.5) =>
  phone.getByLabel(name, { exact: true }).evaluateAll(
    ([control], { type, init, y }) => {
      if (!control || control.hasAttribute('aria-disabled')) return;
      const box = control.getBoundingClientRect();
      control.dispatchEvent(new PointerEvent(type, { ...init, clientX: box.x + box.width / 2, clientY: box.y + box.height * y }));
    },
    { type, init: finger, y },
  );

async function startStarCrew(browser: Parameters<typeof openTv>[0], names: string[], transport?: Transport, swipesUp = 0) {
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
  // Up on the remote is the next sector.
  for (let i = 0; i < swipesUp; i++) await gesture(phones[0]!.getByTestId('gesture'), 'up');
  if (SHOTS && swipesUp) await tv.screenshot({ path: `${SHOTS}/star-crew-pick-${swipesUp}.png` });
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'star-crew');
  return { tv, phones, looks };
}

/**
 * Where a colour is on the TV's stage, as shares of its width and height: nothing if it is not there. The stage is
 * copied in the frame it was painted in, after its own turn, which is the only time a WebGL canvas can be read.
 */
const find = (tv: Page, hex: string) =>
  tv.getByTestId('sc-sky').evaluate(
    (sky, hex: string) =>
      new Promise<{ x: number; y: number; top: number } | null>((found) =>
        requestAnimationFrame(() => {
          const stage = sky.querySelector('canvas');
          if (!stage) return found(null);
          const copy = document.createElement('canvas');
          [copy.width, copy.height] = [stage.width, stage.height];
          const g = copy.getContext('2d')!;
          g.drawImage(stage, 0, 0);
          const { data, width, height } = g.getImageData(0, 0, copy.width, copy.height);
          const [r, green, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
          let [n, x, y, top] = [0, 0, 0, 1];
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] !== r || data[i + 1] !== green || data[i + 2] !== b) continue;
            n++;
            x += ((i / 4) % width) / width;
            y += Math.floor(i / 4 / width) / height;
            top = Math.min(top, Math.floor(i / 4 / width) / height);
          }
          found(n ? { x: x / n, y: y / n, top } : null);
        }),
      ),
    hex,
  );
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
    // Each phone has its own station's control and no other.
    for (const [i, name] of [CLIMB, STRAFE, AIM, SHOOT].entries()) {
      await expect(controls(phones[i]!)).toHaveCount(1);
      await expect(phones[i]!.getByLabel(name, { exact: true })).toBeVisible();
    }
    expect(await buttonCount(ann)).toBe(1); // End game
    for (const phone of [bob, cat, dan]) expect(await buttonCount(phone)).toBe(0);
    if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-ready.png` });
    if (SHOTS) await ann.screenshot({ path: `${SHOTS}/pad-ready.png` });

    await expect(tv.getByTestId('sc-banner')).toHaveText('Go!', { timeout: 10_000 });
    for (const [i, name] of ['Up & Down', 'Left & Right', 'Aim', 'Fire'].entries()) await expect(job(phones[i]!)).toHaveText(name);
    // The longest job stays inside its card, with the phone upright and on its side.
    const upright = bob.viewportSize()!;
    for (const size of [{ width: upright.height, height: upright.width }, upright]) {
      await bob.setViewportSize(size);
      await expect.poll(() => jobOverflow(bob)).toBeLessThanOrEqual(0);
    }
    const start = (await fins(tv));

    // Ann's phone only moves the ship up and down.
    const lifter = ann.getByTestId('gesture');
    await touchDown(lifter, 0.5, 0.1);
    await expect(lifter).toHaveAttribute('data-state', 'up');
    await expect.poll(async () => (await fins(tv)).y, { timeout: 5_000 }).toBeLessThan(0.25);
    if (SHOTS) await ann.screenshot({ path: `${SHOTS}/pad-lift.png` });
    await lift(lifter);
    await expect(lifter).toHaveAttribute('data-state', 'centre');
    const stopped = (await fins(tv));
    expect(Math.abs(stopped.x - start.x)).toBeLessThan(0.02);

    // A screen reader's activation is a press and a release at once: it nudges the ship and lets go.
    await lifter.evaluate((pad: HTMLElement) => pad.click());
    await expect(lifter).toHaveAttribute('data-state', 'centre');
    await tv.waitForTimeout(700);
    const nudged = await fins(tv);
    expect(Math.abs(nudged.y - stopped.y)).toBeLessThan(0.04);

    // Bob's only moves it left and right.
    const strafer = bob.getByTestId('gesture');
    await touchDown(strafer, 0.9, 0.5);
    await expect(strafer).toHaveAttribute('data-state', 'right');
    await expect.poll(async () => (await fins(tv)).x, { timeout: 5_000 }).toBeGreaterThan(start.x + 0.25);
    await lift(strafer);
    if (SHOTS) await bob.screenshot({ path: `${SHOTS}/pad-strafe.png` });
    expect(Math.abs((await fins(tv)).y - nudged.y)).toBeLessThan(0.03);

    // Cat's turns the cannon and Dan's fires it: bring the ship down, point the cannon up, and the bolts fly up the screen.
    await touchDown(lifter, 0.5, 0.9);
    await expect.poll(async () => (await fins(tv)).y, { timeout: 5_000 }).toBeGreaterThan(0.7);
    await lift(lifter);
    const trigger = dan.getByTestId('gesture');
    const hull = await fins(tv);
    const aimer = cat.getByTestId('gesture');
    await touchDown(aimer, 0.5, 0.1);
    await expect(aimer).toHaveAttribute('data-state', 'up');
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

test('Star Crew: two crews of four show every name and station whole on the TV', async ({ browser }) => {
  const names = ['Maximiliano', 'Bob', 'Guillermina', 'Dan', 'Wilhelmina', 'Fay', 'Christopher', 'Hal'];
  const { tv } = await startStarCrew(browser, names);
  await expect(tv.getByTestId('sc-crew')).toHaveCount(2);
  await expect(tv.getByTestId('sc-seat')).toHaveCount(8);
  /** Every piece of text that is cut short, or sticks out of its seat, its crew's strip or the TV. */
  const cut = await tv.getByTestId('sc-seat').evaluateAll((seats) =>
    seats.flatMap((seat) =>
      [...seat.querySelectorAll('.sc__name, .sc__job')]
        .filter((text) => {
          const [word, ...rooms] = [text, seat, seat.closest('.sc__crew')!, document.documentElement].map((el) => el.getBoundingClientRect());
          return text.scrollWidth > text.clientWidth || text.scrollHeight > text.clientHeight || rooms.some((room) => word!.left < room.left || word!.right > room.right);
        })
        .map((text) => text.textContent),
    ),
  );
  expect(cut).toEqual([]);
  expect(await tv.getByTestId('sc-seat').locator('.sc__name').allInnerTexts()).toEqual(names);
  // The sky keeps what flies in below the Wave label, shadow and all: 9 sky units are the height of the TV.
  const label = await tv.getByTestId('sc-wave').evaluate((el) => (el.getBoundingClientRect().bottom + parseFloat(getComputedStyle(el).fontSize) * (0.5 / 2.6)) / el.closest('.sc')!.getBoundingClientRect().height);
  expect(label * 9).toBeLessThan(LABEL_Y);
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-eight.png` });
});

test('Star Crew: a crew of two flies, shoots, swaps seats every wave and lands on the results', async ({ browser }) => {
  test.setTimeout(150_000);
  const { tv, phones } = await startStarCrew(browser, ['Ann', 'Bob']);
  const [ann, bob] = phones as [Page, Page];
  await expect(tv.getByTestId('sc-banner')).toHaveText('Go!', { timeout: 10_000 });

  await expect(job(ann)).toHaveText('Pilot');
  await expect(job(bob)).toHaveText('Gunner');

  // The gunner keeps one thumb on the aim while the other shoots.
  const aim = bob.getByLabel(AIM, { exact: true });
  await touchDown(aim, 0.5, 0.1);
  await expect(aim).toHaveAttribute('data-state', 'up');
  await touchDown(bob.getByLabel(SHOOT, { exact: true }), 0.5, 0.5, 2);
  await lift(bob.getByLabel(SHOOT, { exact: true }), 2);
  await expect(aim).toHaveAttribute('data-state', 'up');
  await lift(aim);
  await expect(aim).toHaveAttribute('data-state', 'centre');

  // Whoever is the gunner keeps shooting straight ahead while the pilot sweeps the ship up and down: together they score.
  const score = async () => Number(await tv.getByTestId('sc-score').innerText());
  let last = '';
  const crew = async () => {
    const [pilot, gunner] = (await job(bob).allInnerTexts())[0] === 'Pilot' ? [bob, ann] : [ann, bob];
    const up = Math.floor(Date.now() / 1300) % 2 === 0;
    const now = `${pilot === ann}${up}`;
    if (now !== last) {
      await touchNow(pilot, CLIMB, 'pointerup');
      await touchNow(pilot, CLIMB, 'pointerdown', up ? 0.05 : 0.95);
      last = now;
    }
    await touchNow(gunner, SHOOT, 'pointerdown');
    await touchNow(gunner, SHOOT, 'pointerup');
  };
  await expect.poll(async () => (await crew(), await score()), { timeout: 30_000, intervals: [150] }).toBeGreaterThan(0);
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-two.png` });

  // After the first wave the seats swap: Ann is now the gunner and Bob the pilot.
  await expect(tv.getByTestId('sc-banner')).toHaveText('Swap seats!', { timeout: 30_000 });
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-swap.png` });
  await expect(job(ann)).toHaveText('Gunner');
  await expect(job(bob)).toHaveText('Pilot');
  expect(await tv.getByTestId('sc-seat').evaluateAll((seats) => seats.map((seat) => seat.getAttribute('data-station')))).toEqual(['gun', 'steer']);

  await expect.poll(async () => (await crew(), tv.getByTestId('results').count()), { timeout: 90_000, intervals: [150] }).toBe(1);
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/tv-results.png` });
  // One ship, so the results have one row for the crew and nobody is told they won or came anywhere.
  await expect(tv.getByTestId('result')).toHaveCount(1);
  await expect(tv.locator('.results__name')).toHaveText(['Ann', 'Bob']);
  await expect(tv.locator('.results__rank')).toHaveText('');
  await expect(tv.locator('.results__avatar')).toHaveCount(2);
  const crewScore = await tv.locator('.results__score').innerText();
  for (const phone of phones) {
    await expect(phone.locator('.in__title')).toHaveText('Team score');
    await expect(phone.locator('.in__score')).toHaveText(crewScore);
  }
});

for (const [swipesUp, sector, name] of [[0, 'patrol', 'Patrol'], [1, 'raiders', 'Raider Belt'], [2, 'mothership', 'Mothership']] as const) {
  test(`Star Crew: the ${name} is flown from the level the host picked, with the same stations`, async ({ browser }) => {
    test.setTimeout(180_000);
    const { tv, phones } = await startStarCrew(browser, ['Ann', 'Bob'], undefined, swipesUp);
    const [ann, bob] = phones as [Page, Page];
    await expect(tv.locator('.sc')).toHaveAttribute('data-sector', sector);
    await expect(tv.getByTestId('sc-banner')).toHaveText('Go!', { timeout: 10_000 });
    const began = Date.now();
    // The phones are what they are in every sector.
    await expect(job(ann)).toHaveText('Pilot');
    await expect(job(bob)).toHaveText('Gunner');
    await expect(ann.getByLabel(CLIMB, { exact: true })).toBeVisible();
    await expect(ann.getByLabel(STRAFE, { exact: true })).toBeVisible();
    await expect(bob.getByLabel(AIM, { exact: true })).toBeVisible();
    await expect(bob.getByLabel(SHOOT, { exact: true })).toBeVisible();

    // The same crew in every sector: the gunner shoots straight ahead while the pilot sweeps up and down.
    let last = '';
    /** What the boss had left each time the TV was looked at. */
    const boss: number[] = [];
    const crew = async () => {
      const [pilot, gunner] = (await job(bob).allInnerTexts())[0] === 'Pilot' ? [bob, ann] : [ann, bob];
      const up = Math.floor(Date.now() / 1300) % 2 === 0;
      const now = `${pilot === ann}${up}`;
      if (now !== last) {
        await touchNow(pilot, CLIMB, 'pointerup');
        await touchNow(pilot, CLIMB, 'pointerdown', up ? 0.05 : 0.95);
        last = now;
      }
      // The cannon rests from the start of the last wave until the boss has been seen, so the boss is first seen untouched
      // however late this loop looks: it comes three seconds into the wave, and a bolt is gone in about one.
      if (sector === 'mothership' && !boss.length && (await tv.getByTestId('sc-wave').allInnerTexts())[0]?.startsWith('Wave 3/3')) return;
      await touchNow(gunner, SHOOT, 'pointerdown');
      await touchNow(gunner, SHOOT, 'pointerup');
    };
    /** Seconds after "Go!" at which the TV is pictured: the middle of each wave, then the boss's time in the last. */
    const moments = [[13, 'wave-1'], [41, 'wave-2'], [60, 'wave-3-in'], [66, 'wave-3'], [76, 'wave-3-late']] as const;
    let next = 0;
    let announced = false;
    while (!(await tv.getByTestId('results').count())) {
      await crew();
      // Read without waiting for the sky: it is gone the moment the results come up.
      const [left] = await tv.locator('.sc').evaluateAll((skies) => skies.map((sky) => sky.getAttribute('data-boss')));
      if (left) boss.push(Number(left));
      announced ||= (await tv.getByTestId('sc-banner').allInnerTexts())[0] === 'Boss!';
      if (next < moments.length && Date.now() - began >= moments[next]![0] * 1_000) {
        if (SHOTS) await tv.screenshot({ path: `${SHOTS}/star-crew-${sector}-${moments[next]![1]}.png` });
        next++;
      }
      await tv.waitForTimeout(100);
    }
    if (sector === 'mothership') {
      // It was announced, came with thirty bolts to take, and once the cannon fired again its bolts took some.
      expect(announced).toBe(true);
      expect(boss[0]).toBe(30);
      expect(Math.min(...boss)).toBeLessThan(30);
    } else {
      expect(announced).toBe(false);
      expect(boss).toEqual([]);
    }
  });
}
