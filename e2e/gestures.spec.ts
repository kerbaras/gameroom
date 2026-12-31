import { expect, type Locator, type Page } from '@playwright/test';
import { chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

type Step = { type: 'down' | 'move' | 'up'; id?: number; dx?: number; dy?: number; wait?: number };

/** Plays fingers on a gesture surface: each step is a finger going down, moving or lifting, `dx`, `dy` from the middle. */
const touch = (surface: Locator, steps: Step[]) =>
  surface.evaluate(async (el, steps) => {
    const box = el.getBoundingClientRect();
    for (const { type, id = 1, dx = 0, dy = 0, wait = 0 } of steps) {
      const at = { clientX: box.x + box.width / 2 + dx, clientY: box.y + box.height / 2 + dy };
      el.dispatchEvent(new PointerEvent(`pointer${type}`, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, bubbles: true, ...at }));
      await new Promise((done) => setTimeout(done, wait));
    }
  }, steps);

/** Shakes the phone for `ms`: the same swing of 15 m/s² four times a second, read by a sensor `hz` times a second. */
const shake = (phone: Page, hz: number, ms: number) =>
  phone.evaluate(
    async ([hz, ms]) => {
      const from = performance.now();
      for (let i = 0; i * (1000 / hz!) < ms!; i++) {
        const at = from + i * (1000 / hz!);
        await new Promise((done) => setTimeout(done, Math.max(0, at - performance.now())));
        const event = new Event('devicemotion');
        Object.defineProperty(event, 'timeStamp', { value: at });
        Object.assign(event, { accelerationIncludingGravity: { x: 15 * Math.sin(2 * Math.PI * 4 * ((at - from) / 1000)), y: 0, z: 9.8 } });
        window.dispatchEvent(event);
      }
    },
    [hz, ms],
  );

const fizzOf = (tv: Page, seat: number) => tv.getByTestId('fz-seat').nth(seat).getAttribute('data-fizz').then(Number);

test('a rubbing thumb counts every stroke, and a shake counts at any sensor rate, also after a reload', async ({ browser }) => {
  test.setTimeout(90_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  const cy = await openPhone(browser, joinUrl, 'Cy', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob', 'Cy']);
  await chooseGame(ann, 'Fizz Shake');
  await gesture(ann.getByTestId('gesture'));
  // The TV says when the round is on: the remote the phone showed before the game is a gesture surface too, and open.
  await expect(tv.locator('.fz')).toHaveAttribute('data-state', 'shaking', { timeout: 8_000 });

  // One touch, twelve strokes up and down without lifting: the press and each stroke are one fizz.
  const strokes = Array.from({ length: 12 }, (_, i): Step => ({ type: 'move', dy: i % 2 ? 0 : -80, wait: 30 }));
  await touch(cy.getByTestId('gesture'), [{ type: 'down', wait: 30 }, ...strokes]);
  await expect.poll(() => fizzOf(tv, 2)).toBeGreaterThan(0);
  await tv.waitForTimeout(500);
  const rubbed = await fizzOf(tv, 2);
  console.log(`12 strokes in one touch: ${rubbed} fizz`);
  expect.soft(rubbed).toBe(13);
  // With that thumb resting, the other one's press and stroke count as much as its own.
  await touch(cy.getByTestId('gesture'), [{ type: 'down', id: 2, dx: 60, wait: 30 }, { type: 'move', id: 2, dx: 60, dy: -80, wait: 30 }, { type: 'up', id: 2, dx: 60, dy: -80 }, { type: 'up' }]);
  await tv.waitForTimeout(500);
  const second = (await fizzOf(tv, 2)) - rubbed;
  console.log(`second thumb's press and stroke: ${second} fizz`);
  expect.soft(second).toBe(2);

  // The same two seconds of shaking, read 60 times a second on Ann's phone and 10 times on Bob's.
  await Promise.all([shake(ann, 60, 2000), shake(bob, 10, 2000)]);
  await tv.waitForTimeout(500);
  const [fast, slow] = [await fizzOf(tv, 0), await fizzOf(tv, 1)];
  console.log(`same shake: ${fast} fizz at 60 Hz, ${slow} fizz at 10 Hz`);
  // The fast sensor sees the hardest moments of each swing, which the slow one can miss.
  expect.soft(fast).toBeGreaterThanOrEqual(slow);
  expect.soft(fast).toBeLessThan(slow * 2.5);

  // A reloaded phone that already said yes feels the shake again with no touch.
  await ann.reload();
  await expect(ann.getByTestId('gesture')).toBeVisible();
  await ann.waitForTimeout(500);
  await shake(ann, 60, 1000);
  await tv.waitForTimeout(500);
  const after = (await fizzOf(tv, 0)) - fast;
  console.log(`shake after a reload, untouched: ${after} fizz`);
  expect.soft(after).toBeGreaterThan(0);
});

test('a reloaded phone that must be touched before it feels motion asks with the first touch', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  // From here on the phone answers only inside a touch, the way an iPhone that has forgotten its answer does.
  await ann.context().addInitScript(() => {
    let touching = false;
    for (const type of ['pointerup', 'click']) {
      window.addEventListener(type, () => { touching = true; setTimeout(() => (touching = false)); }, true);
    }
    Object.assign(DeviceMotionEvent, { requestPermission: () => (touching ? Promise.resolve('granted') : Promise.reject(new Error('NotAllowedError'))) });
  });
  await chooseGame(ann, 'Fizz Shake');
  await gesture(ann.getByTestId('gesture'));
  // The TV says when the round is on: the remote the phone showed before the game is a gesture surface too, and open.
  await expect(tv.locator('.fz')).toHaveAttribute('data-state', 'shaking', { timeout: 8_000 });
  await ann.reload();
  const pad = ann.getByTestId('gesture');
  await expect(pad).toBeVisible();
  // The pad shows the tap before the shake, and says nothing more.
  await expect.soft(pad.locator('.controller__cue')).toHaveCount(2);
  // The asking touch is a swipe, which is no click.
  await gesture(pad, 'up');
  await tv.waitForTimeout(500);
  const before = await fizzOf(tv, 0);
  await shake(ann, 60, 1000);
  await tv.waitForTimeout(500);
  const felt = (await fizzOf(tv, 0)) - before;
  console.log(`shake after a reload and one swipe: ${felt} fizz`);
  expect.soft(felt).toBeGreaterThan(0);
});

test('a hold ends when the page is hidden with the finger still down', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);
  await chooseGame(ann, 'Updraft');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('ud-banner')).toHaveText('Go!', { timeout: 10_000 });

  const pad = bob.getByTestId('gesture');
  for (const how of ['visibilitychange', 'blur', 'pagehide']) {
    await touch(pad, [{ type: 'down' }]);
    await expect(pad).toHaveAttribute('data-state', 'on');
    await bob.evaluate((how) => {
      if (how !== 'visibilitychange') return void window.dispatchEvent(new Event(how));
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event(how));
      delete (document as { hidden?: boolean }).hidden;
    }, how);
    await bob.waitForTimeout(300);
    const state = await pad.getAttribute('data-state');
    console.log(`hold after ${how}: ${state}`);
    expect.soft(state).toBe('off');
    await touch(pad, [{ type: 'up' }]);
    await expect(pad).toHaveAttribute('data-state', 'off');
  }
});

test('a slow tap taps, a second thumb swipes, and a slanted swipe still reads', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);
  await chooseGame(ann, 'Thin Ice');
  await gesture(ann.getByTestId('gesture'));
  const skater = tv.getByTestId('ti-skater').first();
  const tile = async () => [Number(await skater.getAttribute('data-x'))];
  const pad = ann.getByTestId('gesture');
  await expect(ann.getByTestId('controller-big')).toBeHidden({ timeout: 10_000 });
  /** Makes a swipe and tells whether the skater hopped `dx` tiles for it. */
  const hops = async (dx: number, what: string, swipe: Step[]) => {
    const [from] = await tile();
    await touch(pad, swipe);
    await ann.waitForTimeout(700);
    const [to] = await tile();
    console.log(`${what}: skater ${to === from! + dx ? 'hopped' : 'did not hop'}`);
    expect.soft(to).toBe(from! + dx);
  };

  // A finger down for 600 ms that never moved is a tap: the stomp empties the bar.
  const full = () => ann.getByTestId('controller-fill').evaluate((bar) => bar.firstElementChild!.clientWidth === bar.clientWidth);
  expect(await full()).toBe(true);
  await touch(pad, [{ type: 'down', wait: 600 }, { type: 'up', wait: 200 }]);
  console.log(`600 ms tap: ${(await full()) ? 'ignored' : 'stomped'}`);
  expect.soft(await full()).toBe(false);

  // One thumb swipes left and rests; the other swipes right.
  await hops(-1, 'first thumb left', [{ type: 'down', dx: -60 }, { type: 'move', dx: -140 }]);
  await hops(1, 'second thumb right, first resting', [{ type: 'down', id: 2, dx: 60 }, { type: 'move', id: 2, dx: 140 }, { type: 'up', id: 2, dx: 140 }]);
  await touch(pad, [{ type: 'up', dx: -140 }]);

  // 110 px at 30 degrees off straight is still a swipe.
  await hops(1, 'swipe 30 degrees off right', [{ type: 'down' }, { type: 'move', dx: 95, dy: 55 }, { type: 'up', dx: 95, dy: 55 }]);
  await hops(-1, 'swipe 30 degrees off left', [{ type: 'down' }, { type: 'move', dx: -95, dy: -55 }, { type: 'up', dx: -95, dy: -55 }]);
});
