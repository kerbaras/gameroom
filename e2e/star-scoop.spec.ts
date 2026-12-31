import { expect, type Locator, type Page } from '@playwright/test';
import { buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

const POINTER = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };

/** Puts a thumb down on one half of the phone, which steers that way until it lifts. */
async function hold(phone: Page, side: 'left' | 'right') {
  const surface = phone.getByTestId('gesture');
  const box = (await surface.boundingBox())!;
  await surface.dispatchEvent('pointerdown', { ...POINTER, clientX: box.x + box.width * (side === 'left' ? 0.25 : 0.75), clientY: box.y + box.height / 2 });
}
const lift = (phone: Page) => phone.getByTestId('gesture').dispatchEvent('pointerup', POINTER);

/** Where something in the field is across it, in the art pixels the game measures in. */
const xOf = (el: Locator) => el.evaluate((node) => Number((node as HTMLElement).style.getPropertyValue('--x')));

test('Star Scoop: holding a side flies the ship smoothly, and touching a star scoops it', async ({ browser }) => {
  test.setTimeout(90_000);
  const { tv, joinUrl } = await openTv(browser);
  // Motion access refused: the game is played by touch alone.
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  const remote = ann.getByTestId('gesture');
  await chooseGame(ann, 'Star Scoop');
  await gesture(remote);
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'star-scoop');
  await expect(tv.locator('.ss__ship')).toHaveCount(2);
  // Each pilot and each score is the character that player built on their phone.
  for (const spot of ['.ss__ship', '.ss__scores li']) {
    for (const [i, look] of looks.entries()) await expect(tv.locator(spot).nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  }
  for (const phone of [ann, bob]) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);
  // One touch area says how to steer; the countdown, the score and the clock are the TV's.
  await expect(ann.getByTestId('gesture')).toContainText('Hold a side to steer');
  await expect(ann.getByTestId('controller-big')).toHaveCount(0);
  await expect(tv.locator('.ss__count')).toBeHidden({ timeout: 10_000 });

  const [annShip, bobShip] = [tv.locator('.ss__ship').nth(0), tv.locator('.ss__ship').nth(1)];
  const bobStart = await xOf(bobShip);

  // A held side moves the ship a little each time it is drawn, not a column at a time.
  // Ann starts a quarter of the way across, with room to her right.
  await hold(ann, 'right');
  const seen = await annShip.evaluate(
    (node) =>
      new Promise<number[]>((resolve) => {
        const x = () => Number((node as HTMLElement).style.getPropertyValue('--x'));
        const xs = [x()];
        const done = () => {
          watch.disconnect();
          resolve(xs);
        };
        // Until it has flown a column and a half, however long a busy machine takes to draw that.
        const watch = new MutationObserver(() => {
          if (x() !== xs.at(-1)) xs.push(x());
          if (x() - xs[0]! > 150) done();
        });
        watch.observe(node, { attributes: true, attributeFilter: ['style'] });
        setTimeout(done, 5_000);
      }),
  );
  await lift(ann);
  const steps = seen.slice(1).map((x, i) => x - seen[i]!);
  expect(seen.at(-1)! - seen[0]!).toBeGreaterThan(150);
  // However late a frame is on a busy machine, the ship is never drawn a column further on at once: 38.4 px is the most
  // one frame shows, and only a picture more than 200 px behind its ship is let past that.
  expect(Math.max(...steps)).toBeLessThan(40);
  expect(steps.length).toBeGreaterThanOrEqual(5);
  expect(Math.min(...steps)).toBeGreaterThan(0);
  // Lifted, it comes to rest, however late a busy machine delivers the lift and the steers before it, and stays there.
  let stopped = await xOf(annShip);
  await expect
    .poll(
      async () => {
        const was = stopped;
        await tv.waitForTimeout(300);
        stopped = await xOf(annShip);
        return Math.abs(stopped - was);
      },
      { timeout: 5_000 },
    )
    .toBeLessThan(1);
  await tv.waitForTimeout(300);
  expect(Math.abs((await xOf(annShip)) - stopped)).toBeLessThan(1);

  // The keyboard steers too, for as long as an arrow is down.
  await ann.getByTestId('gesture').focus();
  await ann.keyboard.down('ArrowRight');
  await expect.poll(() => xOf(annShip)).toBeGreaterThan(stopped + 60);
  await ann.keyboard.up('ArrowRight');

  // Ann chases the lowest star on the TV; Bob stays parked.
  let held: 'left' | 'right' | null = null;
  await expect(async () => {
    const target = await xOf(tv.locator('.ss__drop:not(.ss__drop--rock)').first());
    const x = await xOf(annShip);
    const want = Math.abs(target - x) < 25 ? null : target < x ? 'left' : 'right';
    if (want !== held) {
      if (held) await lift(ann);
      if (want) await hold(ann, want);
      held = want;
    }
    const score = Number(await tv.locator('.ss__scores li').first().locator('.ss__score').innerText());
    expect(score).toBeGreaterThanOrEqual(3);
  }).toPass({ timeout: 45_000, intervals: [30] });
  if (held) await lift(ann);
  await expect(tv.locator('.ss__scores li').first()).toContainText('Ann');
  expect(await xOf(bobShip)).toBe(bobStart);

  // What is caught is taken off the screen at the touch: its effect plays there, above the ground, and no drop is left faded behind.
  await expect(tv.locator('.ss__drop--caught')).toHaveCount(0);

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 60_000 });
});

test('a steer counts from when the thumb landed, not from when a busy phone got to it', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  // A reload before the join is out would lose it, and Bob would be the host.
  await expectSeats(tv, ['Ann']);
  await ann.addInitScript(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      const at = /"control":"steer".*?"at":(\d+)/.exec(String(data));
      if (at) (window as unknown as { sentAt: number[] }).sentAt.push(Number(at[1]));
      return send.call(this, data);
    };
    (window as unknown as { sentAt: number[] }).sentAt = [];
  });
  await ann.reload();
  await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await chooseGame(ann, 'Star Scoop');
  await gesture(ann.getByTestId('gesture'));
  await expect(ann.getByTestId('gesture')).toContainText('Hold a side to steer');
  const [onTime, late] = await ann.getByTestId('gesture').first().evaluate((surface) => {
    const touch = (busyMs: number) => {
      const event = (type: string) => new PointerEvent(type, { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true });
      const down = event('pointerdown');
      const from = performance.now();
      while (performance.now() - from < busyMs);
      const handled = Date.now();
      surface.dispatchEvent(down);
      surface.dispatchEvent(event('pointerup'));
      // The press, not the release after it.
      return (window as unknown as { sentAt: number[] }).sentAt.at(-2)! - handled;
    };
    return [touch(0), touch(400)];
  });
  expect(onTime! - late!).toBeGreaterThan(300);
});

/** From now on everything this phone sends takes 100 to 200 ms longer to leave, unevenly but in order. */
const slow = (phone: Page) =>
  phone.evaluate(() => {
    const send = WebSocket.prototype.send;
    let last = 0;
    WebSocket.prototype.send = function (data) {
      last = Math.max(last + 1, Date.now() + 100 + Math.random() * 100);
      setTimeout(() => this.readyState === WebSocket.OPEN && send.call(this, data), last - Date.now());
    };
  });

test('Star Scoop: on slow phones the TV shows only catches that score, where the ship is, and eight ships stack under the scores', async ({ browser }) => {
  test.setTimeout(120_000);
  const { tv, joinUrl } = await openTv(browser);
  const names = ['Ann', 'Bob', 'Cleo', 'Dev', 'Eve', 'Finn', 'Gus', 'Hal'];
  const phones: Page[] = [];
  for (const name of names) {
    phones.push(await openPhone(browser, joinUrl, name, undefined, true));
    await expect(tv.getByTestId('seat')).toHaveCount(phones.length);
  }
  await chooseGame(phones[0]!, 'Star Scoop');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.locator('.ss__ship')).toHaveCount(8);
  await Promise.all(phones.map(slow));

  // Every frame the TV draws: where each ship is, and each drop and each effect as it first appears.
  await tv.evaluate(() => {
    const known = new WeakSet<Element>();
    const seen = { frames: [] as Array<[number, number[][]]>, drops: [] as number[], pops: [] as number[], unscored: 0 };
    let scores: number[] = [];
    Object.assign(window, { seen });
    const num = (el: Element, name: string) => Number((el as HTMLElement).style.getPropertyValue(name));
    const fresh = (el: Element) => !known.has(el) && !!known.add(el);
    const frame = () => {
      const ships = [...document.querySelectorAll('.ss__ship')].map((el) => [num(el, '--x'), num(el, '--lift')]);
      seen.frames.push([performance.now(), ships]);
      // How far down the screen a drop is when it is first drawn, and how far aside of the nearest ship an effect is.
      for (const el of [...document.querySelectorAll('.ss__drop')].filter(fresh)) seen.drops.push(el.getBoundingClientRect().top);
      const pops = [...document.querySelectorAll('.ss__pop')].filter(fresh);
      for (const el of pops) seen.pops.push(Math.min(...ships.map(([x]) => Math.abs(x! - num(el, '--x')))));
      // A star or a gem that pops in a frame where no score went up.
      const now = [...document.querySelectorAll('.ss__score')].map((el) => Number(el.textContent));
      if (pops.some((el) => !el.classList.contains('ss__pop--rock')) && !now.some((score, i) => score > scores[i]!)) seen.unscored++;
      scores = now;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await expect(tv.locator('.ss__count')).toBeHidden({ timeout: 10_000 });
  const tvNow = () => tv.evaluate(() => performance.now());

  // Ann flies right and left in half-second holds, while the others each chase a falling drop.
  const holds: Array<{ side: 'left' | 'right'; up: number; until: number }> = [];
  const steering = async () => {
    for (const side of ['right', 'left', 'right', 'left', 'right', 'left'] as const) {
      await hold(phones[0]!, side);
      await tv.waitForTimeout(500);
      const up = await tvNow();
      await lift(phones[0]!);
      await tv.waitForTimeout(700);
      holds.push({ side, up, until: await tvNow() });
    }
  };
  const chasing = async () => {
    const held: Array<'left' | 'right' | null> = names.map(() => null);
    for (const until = Date.now() + 7_000; Date.now() < until; ) {
      const drops = await tv.locator('.ss__drop').evaluateAll((els) => els.map((el) => Number((el as HTMLElement).style.getPropertyValue('--x'))));
      for (let i = 1; i < phones.length; i++) {
        const drop = drops[i % Math.max(1, Math.min(drops.length, 2))];
        if (drop === undefined) continue;
        const x = await xOf(tv.locator('.ss__ship').nth(i));
        const want = Math.abs(drop - x) < 25 ? null : drop < x ? 'left' : 'right';
        if (want === held[i]) continue;
        if (held[i]) await lift(phones[i]!);
        if (want) await hold(phones[i]!, want);
        held[i] = want;
      }
    }
    for (let i = 1; i < phones.length; i++) if (held[i]) await lift(phones[i]!);
  };
  await Promise.all([steering(), chasing()]);

  // All eight held against each wall in turn: the stack stays clear of every score and of the clock.
  for (const side of ['left', 'right'] as const) {
    await Promise.all(phones.map((phone) => hold(phone, side)));
    await tv.waitForTimeout(2_500);
    const covered = await tv.evaluate(() => {
      const boxes = (css: string) => [...document.querySelectorAll(css)].map((el) => el.getBoundingClientRect());
      const pilots = boxes('.ss__ship .ss__pilot');
      return boxes('.ss__scores li, .ss__clock').filter((hud) => pilots.some((p) => hud.left < p.right && p.left < hud.right && hud.top < p.bottom && p.top < hud.bottom)).length;
    });
    expect(covered, `scores or clock covered at the ${side} wall`).toBe(0);
    await Promise.all(phones.map((phone) => lift(phone)));
    await tv.waitForTimeout(300);
  }

  const seen = await tv.evaluate(() => (window as unknown as { seen: { frames: Array<[number, number[][]]>; drops: number[]; pops: number[]; unscored: number } }).seen);
  // Catches were shown, each within reach of a ship as drawn: 50 px of wing and 28 of the widest drop.
  expect(seen.pops.length).toBeGreaterThan(3);
  expect(Math.max(...seen.pops)).toBeLessThan(80);
  // The score goes up in the very frame the star or gem pops.
  expect(seen.unscored).toBe(0);
  // Every drop came in over the top of the screen: none that the TV took for caught came back in mid air.
  expect(Math.max(...seen.drops)).toBeLessThan(0);
  // Let go of, Ann's ship never backs up.
  for (const { side, up, until } of holds) {
    const xs = seen.frames.filter(([t]) => t >= up && t <= until).map(([, ships]) => ships[0]![0]!);
    const furthest = side === 'right' ? Math.max(...xs) : Math.min(...xs);
    expect(Math.abs(furthest - xs.at(-1)!)).toBeLessThan(2);
  }
  // No ship changes rows by a step: a frame moves it 7.2 px at most, and a busy machine may draw two between samples,
  // where a view's worth at once is 15 to 33 px.
  const rises = seen.frames.slice(1).flatMap(([, ships], k) => ships.map(([, up], i) => Math.abs(up! - seen.frames[k]![1][i]![1]!)));
  expect(Math.max(...rises)).toBeLessThan(15);
});

/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png` });
};

for (const [swipesUp, night, name] of [[0, 'clear', 'Clear Night'], [1, 'meteors', 'Meteor Night'], [2, 'rockfall', 'Rock Showers']] as const) {
  test(`Star Scoop: the ${name} is flown from the level the host picked, with the same controls`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { tv, joinUrl } = await openTv(browser);
    const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
    const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
    await expectSeats(tv, ['Ann', 'Bob']);
    const remote = ann.getByTestId('gesture');
    await chooseGame(ann, 'Star Scoop');
    for (let i = 0; i < swipesUp; i++) await gesture(remote, 'up');
    if (swipesUp) await shot(tv, `star-scoop-pick-${swipesUp}`);
    await gesture(remote);
    await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'star-scoop');
    await expect(tv.getByTestId('ss-night')).toHaveAttribute('data-night', night);
    // The phones are what they are on every night.
    for (const phone of [ann, bob]) await expect(phone.getByTestId('gesture')).toContainText('Hold a side to steer');
    await expect(ann.getByTestId('controller-big')).toHaveCount(0);
    await tv.waitForTimeout(1_200);
    await shot(tv, `star-scoop-${night}-start`);
    await expect(tv.locator('.ss__count')).toBeHidden({ timeout: 10_000 });
    // A shower is a wall of rock across the screen, all but a gap: only the Rock Showers has one.
    const wall = () =>
      tv.locator('.ss__drop--rock').evaluateAll((rocks) => {
        const field = document.querySelector('.ss__field')?.getBoundingClientRect();
        if (!field) return 0;
        const rows = new Map<number, number>();
        for (const rock of rocks) {
          const { top, height } = rock.getBoundingClientRect();
          const middle = top + height / 2;
          if (middle < field.top + field.height * 0.25 || middle > field.top + field.height * 0.6) continue;
          const row = Math.round(middle / 8);
          rows.set(row, (rows.get(row) ?? 0) + 1);
        }
        return Math.max(0, ...rows.values());
      });
    let widest = 0;
    const watching = (async () => {
      while (!(await tv.getByTestId('results').isVisible())) {
        const rocks = await wall();
        if (rocks >= 5 && rocks > widest) await shot(tv, `star-scoop-${night}-shower`);
        widest = Math.max(widest, rocks);
        await tv.waitForTimeout(40);
      }
    })();

    // Ann flies across and back while Bob stays put: the same thumbs on every night.
    const moments = [[8_000, 'early'], [14_000, 'middle'], [14_000, 'late'], [6_000, 'end']] as const;
    for (const [after, part] of moments) {
      for (let waited = 0; waited < after; waited += 2_000) {
        await hold(ann, (waited / 2_000) % 2 ? 'left' : 'right');
        await tv.waitForTimeout(2_000);
      }
      await shot(tv, `star-scoop-${night}-${part}`);
    }
    await expect(tv.getByTestId('results')).toBeVisible({ timeout: 30_000 });
    await watching;
    if (night === 'rockfall') expect(widest).toBe(5);
    else expect(widest).toBeLessThan(4);
  });
}
