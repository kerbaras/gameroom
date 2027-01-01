import { expect, type Locator, type Page } from '@playwright/test';
import { PHONE, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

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

test('a phone too busy to turn green on time does not count its delay against the player', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  const greenAt = new Promise<number>((resolve) => {
    ann.on('websocket', (socket) =>
      socket.on('framereceived', ({ payload }) => {
        const at = /"signal":\{"at":(\d+)/.exec(String(payload))?.[1];
        if (at) resolve(Number(at));
      }),
    );
  });
  // A new page, so its socket is one this test can listen to.
  await ann.reload();
  await expectSeats(tv, ['Ann', 'Bob']);
  await chooseGame(ann, 'Reaction Duel');
  await gesture(ann.getByTestId('gesture'));
  const at = await greenAt;
  await expect(ann.locator('.controller__note')).toHaveRole('status');

  // Ann's phone hangs from just before green until 600 ms after it. She answers what she sees within 200 ms.
  await ann.evaluate((at) => {
    const pad = document.querySelector('.controller')!;
    new MutationObserver((_, observer) => {
      if (!pad.classList.contains('controller--go')) return;
      observer.disconnect();
      setTimeout(() => {
        const init = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
        for (const type of ['pointerdown', 'pointerup']) pad.querySelector('[data-testid="gesture"]')!.dispatchEvent(new PointerEvent(type, init));
      }, 200);
    }).observe(pad, { attributes: true });
    setTimeout(() => {
      while (Date.now() < at + 600);
    }, at - 100 - Date.now());
  }, at);
  await gesture(bob.getByTestId('gesture'));
  await expect(ann.getByTestId('controller-big')).toHaveText(/ms$/, { timeout: 10_000 });
  expect(parseInt(await ann.getByTestId('controller-big').innerText())).toBeLessThan(500);
});

test('the sign and the runners keep step with the round, whatever the names', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const wide = await openPhone(browser, joinUrl, 'WWWWWWWWWWWW');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['WWWWWWWWWWWW', 'Bob']);
  await chooseGame(wide, 'Reaction Duel');
  await gesture(wide.getByTestId('gesture'));

  const light = tv.getByTestId('rd-light');
  const call = tv.locator('.rd__call');
  const runner = tv.getByTestId('rd-runner').first();
  const cut = (el: Locator) => el.evaluate((node) => node.scrollWidth - node.clientWidth);
  const middle = () => light.evaluate((el) => Math.round(el.getBoundingClientRect().x + el.getBoundingClientRect().width / 2));
  const left = () => runner.evaluate((el) => Math.round(el.getBoundingClientRect().x));
  // Quicker than a person can react counts as a false start.
  const tap = async (phone: Page) => {
    await expect(phone.locator('.controller')).toHaveClass(/controller--go/, { timeout: 10_000 });
    await tv.waitForTimeout(200);
    await gesture(phone.getByTestId('gesture'));
  };

  // A name of twelve wide letters is set smaller on its lane, never cut.
  await expect(light).toHaveAttribute('data-state', 'wait', { timeout: 10_000 });
  await expect(tv.locator('.rd__name').first()).toHaveText('WWWWWWWWWWWW');
  await expect.poll(() => cut(tv.locator('.rd__name').first())).toBeLessThanOrEqual(0);
  const centre = await middle();
  const start = await left();

  // The call names the winner in full, and the sign stays where the players were watching it.
  await tap(wide);
  await tv.waitForTimeout(300);
  await tap(bob);
  await expect(light).toHaveAttribute('data-state', 'reveal', { timeout: 10_000 });
  await expect(call).toHaveText('WWWWWWWWWWWW wins!');
  await expect.poll(() => cut(call)).toBeLessThanOrEqual(0);
  expect(Math.abs((await middle()) - centre)).toBeLessThanOrEqual(1);

  // A TV that opens once the run is over shows the winner at the line, not running on the spot.
  await expect(runner).toHaveAttribute('data-action', 'win');
  await tv.reload();
  await runner.waitFor();
  expect(await runner.getAttribute('data-action')).toBe('win');

  // The next round starts on the start line: nobody slides back to it.
  await expect(light).toHaveAttribute('data-state', 'wait', { timeout: 10_000 });
  expect(await left()).toBe(start);

  // Bob never taps. The TV stops calling for taps when his phone does.
  await tap(wide);
  await expect(bob.locator('.controller')).toContainText('Too slow', { timeout: 10_000 });
  await expect(light).toHaveAttribute('data-state', 'closed');
  await expect(call).toHaveText('Time’s up!');
  await expect(light).toHaveAttribute('data-state', 'reveal', { timeout: 10_000 });
});

for (const [swipesUp, level, trick] of [[0, 'green-light', 'none'], [1, 'decoys', 'colours'], [2, 'quick-draw', 'lies']] as const) {
  test(`${level} is played from the level the host picked, with the same tap`, async ({ browser }) => {
    test.setTimeout(150_000);
    const shot = async (name: string) => {
      if (process.env.LEVEL_SHOTS) await tv.screenshot({ path: `${process.env.LEVEL_SHOTS}/reaction-duel-${level}-${name}.png` });
    };
    const { tv, joinUrl } = await openTv(browser);
    const phones: Page[] = [];
    for (const { name, avatar } of [...CAST, { name: 'Dee', avatar: { animal: 4, color: 5, outfit: 3, accessory: 4 } }]) {
      phones.push(await openPhone(browser, joinUrl, name, undefined, false, async (phone) => {
        await phone.addInitScript((look) => localStorage.setItem('gameroom.avatar', JSON.stringify(look)), avatar);
      }));
    }
    const [ann, bob] = phones as [Page, Page];
    const pad = (phone: Page) => phone.getByTestId('gesture');
    await chooseGame(ann, 'Reaction Duel');
    for (let i = 0; i < swipesUp; i++) await gesture(pad(ann), 'up');
    await gesture(pad(ann));

    const light = tv.getByTestId('rd-light');
    /** Looks at every frame: a colour, or the green of Quick Draw, is over between two looks of an expect. */
    const lit = async (...states: string[]) =>
      (await tv.waitForFunction((states) => states.find((s) => s === document.querySelector('[data-testid="rd-light"]')?.getAttribute('data-state')), states, { timeout: 20_000 })).jsonValue();
    await expect(tv.locator('.rd')).toHaveAttribute('data-trick', trick);
    let fooled = false;
    for (let round = 1; round <= 5; round++) {
      await lit('wait', 'decoy');
      await expect(pad(ann)).toHaveAccessibleName('Tap on green');
      await expect(ann.locator('.controller__note')).toHaveText(trick === 'none' ? 'Wait for green…' : 'Watch the TV');
      if (round === 1) {
        // The launch card is on its way out.
        await tv.waitForTimeout(400);
        await shot('wait');
      }
      const falls = (await lit('decoy', 'go')) === 'decoy' && !fooled;
      if (falls) {
        // Bob falls for the first colour, which is no news to the phones of the others.
        const call = await tv.locator('.rd__call').innerText();
        expect(call).toMatch(trick === 'lies' ? /^TAP!$/ : /^(Blue|Purple|Pink|Yellow)!$/);
        await tv.waitForTimeout(200);
        await Promise.all([shot('decoy'), gesture(pad(bob))]);
        await expect(bob.locator('.controller')).toContainText('Fooled!');
        await expect(ann.locator('.controller__note')).toHaveText('Watch the TV');
        fooled = true;
      }
      await lit('go');
      // Quicker than a person can react counts as a false start.
      await tv.waitForTimeout(200);
      if (round === 1) await shot('go');
      // Whoever fell for a colour has nothing left to tap.
      await Promise.all(phones.filter((phone) => !falls || phone !== bob).map((phone) => gesture(pad(phone))));
      await expect(light).toHaveAttribute('data-state', 'reveal', { timeout: 10_000 });
      await expect(ann.locator('.controller')).toContainText(/ ms/);
      if (round === 1) {
        await tv.waitForTimeout(1_200);
        await shot('reveal');
      }
    }
    expect(fooled).toBe(trick !== 'none');
    await expect(tv.getByTestId('results')).toBeVisible({ timeout: 15_000 });
    await expect(tv.getByTestId('result')).toHaveCount(4);
  });
}

test('a phone whose clock is set back mid game still has a fair tap timed', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  await chooseGame(ann, 'Reaction Duel');
  await gesture(ann.getByTestId('gesture'));

  const light = tv.getByTestId('rd-light');
  const time = bob.getByTestId('controller-big');
  // Both tap well after green, as people do, and at the same moment.
  const round = async () => {
    await expect(light).toHaveAttribute('data-state', 'wait', { timeout: 10_000 });
    await expect(light).toHaveAttribute('data-state', 'go', { timeout: 10_000 });
    await tv.waitForTimeout(350);
    await Promise.all([ann, bob].map((phone) => gesture(phone.getByTestId('gesture'))));
    await expect(light).toHaveAttribute('data-state', 'reveal', { timeout: 10_000 });
  };
  await round();
  await expect(time).toHaveText(/ ms$/);

  // Long enough for the phone to have asked whether its tap arrived: the clock goes back to before that ping.
  await bob.waitForTimeout(500);
  await bob.evaluate(() => {
    const real = Date.now.bind(Date);
    Date.now = () => real() - 120_000;
  });
  // A phone asks the time again as it wakes, which is when its clock gets set.
  await bob.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
  await round();
  await expect(time).toHaveText(/ ms$/);
  // Measured against the other phone's tap on the TV, not a fixed time: a busy machine is late with both taps alike.
  const ran = async (name: string) => {
    const shown = tv.locator('.rd__track li', { hasText: name }).locator('.rd__time');
    await expect(shown).toHaveText(/ ms$/);
    return parseInt(await shown.innerText());
  };
  const apart = Math.abs((await ran('Bob')) - (await ran('Ann')));
  expect(apart).toBeLessThan(250);
});
