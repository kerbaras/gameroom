import { expect, type Page } from '@playwright/test';
import { GAMES } from '@tapup/games';
import { PHONE, buttonCount, buttons, chooseGame, endGame, expectApart, expectSeats, gesture, hold, openPhone, openTv, test } from './harness';

// The first two games on the home screen, whichever they are: the menu grows with every game added.
const [FIRST, SECOND] = GAMES as [(typeof GAMES)[number], (typeof GAMES)[number]];

async function room(browser: Parameters<typeof openTv>[0], denyMotion = false) {
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of ['Ann', 'Bob']) {
    const phone = await openPhone(browser, joinUrl, name, undefined, denyMotion);
    await expect(phone.getByRole('heading', { name: `You're in, ${name}!` })).toBeVisible();
    phones.push(phone);
  }
  await expectSeats(tv, ['Ann', 'Bob']);
  return { tv, ann: phones[0]!, bob: phones[1]! };
}

test('the host swipes through the home screen, a game takes the whole TV, and Home brings the console back', async ({
  browser,
}) => {
  const { tv, ann, bob } = await room(browser);

  // The home screen starts on the first game; only the host holds the remote.
  const focus = tv.locator('.home__tile--focus');
  await expect(tv.getByTestId('home')).toBeVisible();
  await expect(focus).toContainText(FIRST.name);
  await expect(bob.getByTestId('gesture')).toHaveCount(0);
  expect(await buttonCount(ann)).toBe(0);
  expect(await buttonCount(bob)).toBe(0);

  await gesture(ann.getByTestId('gesture'), 'left');
  await expect(focus).toContainText(SECOND.name);
  await gesture(ann.getByTestId('gesture'), 'right');
  await expect(focus).toContainText(FIRST.name);
  // Already at the first game: one more swipe back stays put.
  await gesture(ann.getByTestId('gesture'), 'right');
  await expect(focus).toContainText(FIRST.name);

  await chooseGame(ann, 'Count Up');
  await expect(focus).toHaveText(/Count Up/);
  await gesture(ann.getByTestId('gesture'));

  // The game owns the screen: no console header, lobby or home around it.
  const stage = tv.getByTestId('stage');
  await expect(stage).toHaveAttribute('data-game', 'count-up');
  await expect(tv.locator('.tv__bar, .lobby, .home')).toHaveCount(0);
  expect(await stage.evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([1280, 720]);
  // The console names the game over the stage, at TV size.
  expect(await tv.locator('.launch__title').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(80);
  await expect(buttons(ann)).toHaveCount(1); // End game
  expect(await buttonCount(bob)).toBe(0);

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 25_000 });
  await expect(tv.locator('.tv__bar')).toBeVisible();
  await expect(ann.getByTestId('action')).toHaveText(['Play again', 'Home']);
  expect(await buttonCount(ann)).toBe(2);
  expect(await buttonCount(bob)).toBe(0);

  await hold(ann.getByRole('button', { name: 'Home' }));
  await expect(tv.getByTestId('home')).toBeVisible();
  // The console remembers the game that was just played.
  await expect(focus).toHaveText(/Count Up/);
});

test('the console\'s Starting card is gone before the game begins, so it hides none of it', async ({ browser }) => {
  const { tv, ann } = await room(browser);
  await chooseGame(ann, 'Count Up');
  // For three seconds, add up the time the game is on the stage while the card still fully covers it.
  const covered = tv.evaluate(
    () =>
      new Promise<number>((done) => {
        let hidden = 0;
        let last = performance.now();
        const end = last + 3000;
        const frame = (now: number) => {
          const card = document.querySelector('.launch');
          const game = document.querySelector('[data-testid=stage] > *');
          if (game && card && getComputedStyle(card).visibility !== 'hidden' && getComputedStyle(card).opacity === '1') hidden += now - last;
          last = now;
          if (now < end) requestAnimationFrame(frame);
          else done(hidden);
        };
        requestAnimationFrame(frame);
      }),
  );
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.locator('.launch__title')).toHaveText('Count Up');
  expect(await covered).toBeLessThan(150);
  await expect(tv.locator('[data-testid=stage] > *')).toBeVisible();
  await expect(tv.locator('.launch')).toBeHidden();
});

test('every game shows its thumbnail, and nothing but the rail moves while the host swipes through them', async ({ browser }) => {
  const { tv, ann } = await room(browser);
  const thumbnails = tv.getByTestId('home-tile').locator('img');
  await expect(thumbnails).toHaveCount(GAMES.length);
  for (const [i, game] of GAMES.entries()) {
    const width = () => thumbnails.nth(i).evaluate((img) => (img as HTMLImageElement).naturalWidth);
    await expect.poll(width, `${game.id} needs a packages/games/${game.id}/thumbnail.webp`).toBeGreaterThan(0);
  }

  // Titles stay on one line, so a long one must still fit its tile.
  const cut = await tv.locator('.home__title').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
  expect(cut).toEqual([]);

  // Top and height of the home screen's parts, and of every tile.
  const layout = () =>
    tv.locator('.tv__join, .home, .home__rail, .home__tile, .home__title, .home__meta, .tv__players').evaluateAll((els) =>
      els.map((el) => [el.getBoundingClientRect().top, el.getBoundingClientRect().height]),
    );
  // The home screen slides in when the first player joins; measure it once it has arrived.
  await tv.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
  const before = await layout();
  for (const game of GAMES.slice(1)) {
    await gesture(ann.getByTestId('gesture'), 'left');
    await expect(tv.locator('.home__tile--focus')).toContainText(game.name);
    expect(await layout()).toEqual(before);
  }
});

test('a game that needs more players is shown locked and a tap does not start it', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  await expect(tv.getByTestId('home-tile').first()).toHaveClass(/home__tile--locked/);
  await expect(ann.getByTestId('gesture')).toContainText('Needs 1 more player');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('home')).toBeVisible();
  await expect(tv.getByTestId('stage')).toHaveCount(0);
});

test('a game for fewer players than the room has is shown locked and a tap does not start it', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const names = ['Ann', 'Bob', 'Cy', 'Dee', 'Eve'];
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
  await expectSeats(tv, names);
  await chooseGame(phones[0]!, 'Toybox Tussle');
  await expect(tv.locator('.home__tile--focus')).toContainText('Up to 4 players only');
  await expect(phones[0]!.getByTestId('gesture')).toContainText('Up to 4 players only');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('home')).toBeVisible();
  await expect(tv.getByTestId('stage')).toHaveCount(0);
});

test('arrow keys and Enter drive the remote for someone who cannot swipe', async ({ browser }) => {
  const { tv, ann } = await room(browser);
  await ann.getByTestId('gesture').focus();
  await ann.keyboard.press('ArrowLeft');
  await expect(tv.locator('.home__tile--focus')).toContainText(SECOND.name);
  await ann.keyboard.press('Enter');
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', SECOND.id);
});

/** Jolts the phone `times` times, the way a shake reports to the browser. */
const shake = (phone: Page, times: number) =>
  phone.evaluate(async (n) => {
    for (let i = 0; i < n * 2; i++) {
      const event = new Event('devicemotion');
      Object.assign(event, { accelerationIncludingGravity: { x: i % 2 ? 14 : -14, y: 0, z: 9.8 } });
      window.dispatchEvent(event);
      await new Promise((done) => setTimeout(done, 100));
    }
  }, times);

const derbyTaps = (tv: Page, lane: number) =>
  tv
    .locator('.td__horse')
    .nth(lane)
    .evaluate((el) => Number((el as HTMLElement).style.getPropertyValue('--run')));

test('shaking the phone gallops in Tap Derby', async ({ browser }) => {
  const { tv, ann } = await room(browser);
  await chooseGame(ann, 'Tap Derby');
  await gesture(ann.getByTestId('gesture'));
  await expect(ann.getByRole('button', { name: 'Tap to gallop' })).toBeEnabled({ timeout: 8_000 });
  await expect(ann.locator('[data-sprite="tap"], [data-sprite="shake"]')).toHaveCount(2);
  await shake(ann, 5);
  await expect.poll(() => derbyTaps(tv, 0)).toBeGreaterThan(0);
  expect(await derbyTaps(tv, 1)).toBe(0);
});

test('a phone that refuses motion access still plays Tap Derby by tapping', async ({ browser }) => {
  const { tv, ann } = await room(browser, true);
  await chooseGame(ann, 'Tap Derby');
  await gesture(ann.getByTestId('gesture'));
  await expect(ann.getByRole('button', { name: 'Tap to gallop' })).toBeEnabled({ timeout: 8_000 });
  await expect(ann.locator('[data-sprite="tap"]')).toBeVisible();
  await expect(ann.locator('[data-sprite="shake"]')).toHaveCount(0);
  await shake(ann, 3);
  expect(await derbyTaps(tv, 0)).toBe(0);
  for (let i = 0; i < 4; i++) await gesture(ann.getByTestId('gesture'));
  await expect.poll(() => derbyTaps(tv, 0)).toBeGreaterThan(0);
});

test('each Tap Derby rider is drawn inside their own lane', async ({ browser }) => {
  const { tv, ann } = await room(browser);
  await chooseGame(ann, 'Tap Derby');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.locator('.td__horse')).toHaveCount(2);
  const lanes = await tv.locator('.td__track').evaluateAll((tracks) =>
    tracks.map((track) => {
      const lane = track.getBoundingClientRect();
      const rider = track.querySelector('.td__horse')!.getBoundingClientRect();
      return { above: lane.top - rider.top, below: rider.bottom - lane.bottom };
    }),
  );
  for (const { above, below } of lanes) {
    expect(above).toBeLessThanOrEqual(0);
    expect(below).toBeLessThanOrEqual(0);
  }
});

test('Memory Match is played by swiping the TV cursor to a card and tapping, with no cards on the phone', async ({ browser }) => {
  const { tv, ann, bob } = await room(browser);
  await chooseGame(ann, 'Memory Match');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'memory-match');

  const [turn, other] = (await ann.getByText(/turn/).innerText()).includes('Your turn') ? [ann, bob] : [bob, ann];
  await expect(turn.getByTestId('gesture')).toHaveAccessibleName('Swipe to a card. Tap to flip it');
  expect(await buttonCount(turn)).toBe(turn === ann ? 1 : 0);

  // The phone waiting for its turn has nothing to press.
  await expect(other.getByTestId('gesture')).toHaveCount(0);
  const board = turn.getByTestId('gesture');
  await gesture(board, 'right');
  await gesture(board, 'down');
  // One right and one down from the first card is the sixth card on a board four wide.
  await expect(tv.locator('.mm-card').nth(5)).toHaveClass(/mm-card--cursor/);
  await gesture(board);
  await expect(tv.locator('.mm-card').nth(5)).toHaveClass(/mm-card--up/);
});

test('Go Go Freeze is played by holding on green, and touching on red sends the runner back', async ({ browser }) => {
  const { tv, ann, bob } = await room(browser, true);
  await chooseGame(ann, 'Go Go Freeze');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'go-go-freeze');
  await expect(buttons(ann)).toHaveCount(1); // End game
  expect(await buttonCount(bob)).toBe(0);

  const finger = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
  const metres = (lane: number) =>
    tv
      .locator('.ggf__track')
      .nth(lane)
      .evaluate((el) => Number((el as HTMLElement).style.getPropertyValue('--ggf-at')));
  const annPad = ann.getByTestId('gesture');
  const bobPad = bob.getByTestId('gesture');
  const race = tv.locator('.ggf');

  // Ann holds while it is green and lets go on the amber warning: she moves and is not caught.
  await expect(race).toHaveAttribute('data-light', 'green', { timeout: 8_000 });
  await annPad.dispatchEvent('pointerdown', finger);
  await expect.poll(() => metres(0)).toBeGreaterThan(0);
  await expect(race).toHaveAttribute('data-light', 'amber', { timeout: 8_000 });
  await annPad.dispatchEvent('pointerup', finger);
  await expect(race).toHaveAttribute('data-light', 'red');
  const reached = await metres(0);
  expect(reached).toBeGreaterThan(0);

  // Bob touches on red: caught, and still at the start.
  await bob.waitForTimeout(500);
  await bobPad.dispatchEvent('pointerdown', finger);
  await expect(bob.getByTestId('controller-big')).toHaveText('Caught!');
  // The words stay clear of the bar and the cue on a phone held sideways too.
  await bob.setViewportSize({ width: 740, height: 340 });
  for (const words of [bob.getByTestId('controller-big'), bob.locator('.controller__note')]) {
    for (const part of [bob.getByTestId('controller-fill'), bob.locator('.controller__cue')]) await expectApart(words, part);
  }
  await bob.setViewportSize(PHONE.viewport);
  await bobPad.dispatchEvent('pointerup', finger);
  await expect(tv.locator('.ggf__oops')).toHaveCount(1);
  expect(await metres(1)).toBe(0);
  expect(await metres(0)).toBe(reached);
});

test('a screen reader activating the Go Go Freeze surface does not leave the runner running', async ({ browser }) => {
  const { tv, ann } = await room(browser, true);
  await chooseGame(ann, 'Go Go Freeze');
  await gesture(ann.getByTestId('gesture'));
  const pad = ann.getByTestId('gesture');
  await expect(tv.locator('.ggf')).toHaveAttribute('data-light', 'green', { timeout: 8_000 });
  // Assistive technology activates with a click that no pointer made: a press and its release together.
  await pad.evaluate((el) => (el as HTMLElement).click());
  await expect(pad).toHaveAttribute('data-state', 'off');
  await expect(tv.locator('.ggf__runner').first()).not.toHaveAttribute('data-pose', 'run');
});

test('a screen reader activating the surface flips the card under the cursor', async ({ browser }) => {
  const { tv, ann, bob } = await room(browser);
  await chooseGame(ann, 'Memory Match');
  await gesture(ann.getByTestId('gesture'));
  const turn = (await ann.getByText(/turn/).innerText()).includes('Your turn') ? ann : bob;
  // Assistive technology activates with a click that no pointer made.
  await turn.getByTestId('gesture').evaluate((el) => (el as HTMLElement).click());
  await expect(tv.locator('.mm-card').first()).toHaveClass(/mm-card--up/);
});

test('a reloaded phone is asked for motion on its next tap and can shake again', async ({ browser }) => {
  const { ann } = await room(browser);
  await ann.reload();
  await expect(ann.getByTestId('remote-game')).toBeVisible();
  await chooseGame(ann, 'Tap Derby');
  await ann.getByTestId('gesture').click();
  await expect(ann.getByRole('button', { name: 'Tap to gallop' })).toBeEnabled({ timeout: 8_000 });
  await expect(ann.locator('[data-sprite="tap"], [data-sprite="shake"]')).toHaveCount(2);
});

test('Play again is off, and says why, when too few players are left', async ({ browser }) => {
  const { tv, ann, bob } = await room(browser);
  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 25_000 });
  await bob.context().close();
  const again = ann.getByTestId('action').first();
  await expect(again).toHaveText('Needs 1 more player', { timeout: 20_000 });
  await expect(again).toBeDisabled();
});

test('built files are served to be kept, and a missing one is a plain 404', async ({ browser }) => {
  const { tv } = await openTv(browser);
  const script = await tv.locator('script[src^="/assets/"]').getAttribute('src');
  const found = await tv.request.get(script!);
  expect(found.headers()['cache-control']).toContain('immutable');
  expect((await tv.request.get('/')).headers()['cache-control'] ?? '').not.toContain('immutable');
  expect((await tv.request.get('/assets/missing.png')).status()).toBe(404);
});

test('tapping the name field does not ask for motion; Join does', async ({ browser }) => {
  const { code } = await openTv(browser);
  const context = await browser.newContext(PHONE);
  await context.addInitScript(() => {
    const w = window as unknown as { asked: number };
    w.asked = 0;
    Object.assign(DeviceMotionEvent, { requestPermission: () => (w.asked++, Promise.resolve('granted')) });
  });
  const phone = await context.newPage();
  await phone.goto(`/j/${code}`);
  await phone.getByLabel('Your name').click();
  expect(await phone.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(0);
  await phone.getByLabel('Your name').fill('Ann');
  await phone.getByRole('button', { name: 'Join' }).click();
  await expect.poll(() => phone.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(1);
});

/** Joins as the host on a phone that hears everything the server says 300 ms late. */
async function slowPhone(browser: Parameters<typeof openTv>[0], joinUrl: string) {
  const host = await (await browser.newContext(PHONE)).newPage();
  await host.routeWebSocket(/./, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((message) => setTimeout(() => socket.send(message), 300));
  });
  await host.goto(joinUrl);
  await host.getByLabel('Your name').fill('Ann');
  await host.getByRole('button', { name: 'Join' }).tap();
  await expect(host.getByTestId('gesture')).toBeVisible();
  return host;
}

/** Every game name the remote shows over the next `ms`, starting with the one it shows now. */
const namesShown = (host: Page, ms = 800) =>
  host.getByTestId('remote-game').evaluate(
    (name, ms) =>
      new Promise<string[]>((resolve) => {
        const shown = [name.textContent ?? ''];
        new MutationObserver(() => shown.push(name.textContent ?? '')).observe(name, {
          childList: true,
          characterData: true,
          subtree: true,
        });
        setTimeout(() => resolve([...new Set(shown)]), ms);
      }),
    ms,
  );

test('on a slow link, quick swipes land on the game the host swiped to', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const host = await slowPhone(browser, joinUrl);
  const remote = host.getByTestId('gesture');

  const target = GAMES[3]!;
  for (let swipe = 0; swipe < 3; swipe++) {
    await gesture(remote, 'left');
    await host.waitForTimeout(120);
  }
  // The server's answers to the earlier swipes arrive after the last one, and must not pull the selection back.
  expect(await namesShown(host)).toEqual([target.name]);
  await expect(tv.locator('.home__tile--focus')).toContainText(target.name);
});

test('on a slow link, swiping away and straight back stays on the game the host came back to', async ({ browser }) => {
  const { joinUrl } = await openTv(browser);
  const host = await slowPhone(browser, joinUrl);
  const remote = host.getByTestId('gesture');
  await gesture(remote, 'left');
  await gesture(remote, 'right');
  // The answer to the first swipe arrives now, and names the game the host swiped past.
  expect(await namesShown(host)).toEqual([FIRST.name]);
});

test('a swipe the room never hears is sent again, and the remote stays on the game the host chose', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const host = await (await browser.newContext(PHONE)).newPage();
  // The phone's first swipe is lost on the way to the server.
  let lost = 0;
  await host.routeWebSocket(/./, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      if (String(message).includes('"focus"') && lost++ === 0) return;
      server.send(message);
    });
  });
  await host.goto(joinUrl);
  await host.getByLabel('Your name').fill('Ann');
  await host.getByRole('button', { name: 'Join' }).tap();
  const remote = host.getByTestId('gesture');
  await expect(remote).toBeVisible();

  await gesture(remote, 'left');
  const shown = namesShown(host, 4000);
  await expect(tv.locator('.home__tile--focus')).toContainText(SECOND.name);
  expect(await shown).toEqual([SECOND.name]);
});

test('a diagonal stroke is not read as a swipe, and does not count as a tap either', async ({ browser }) => {
  const { tv, ann } = await room(browser);
  const remote = ann.getByTestId('gesture');
  const first = await ann.getByTestId('remote-game').innerText();
  const box = (await remote.boundingBox())!;
  const from = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  const pointer = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };

  // 70 px left and 60 px up: no one direction is meant, so the menu must not move and no game may start.
  await remote.dispatchEvent('pointerdown', { ...pointer, ...from });
  await remote.dispatchEvent('pointermove', { ...pointer, clientX: from.clientX - 70, clientY: from.clientY - 60 });
  await remote.dispatchEvent('pointerup', { ...pointer, clientX: from.clientX - 70, clientY: from.clientY - 60 });
  await ann.waitForTimeout(400);
  await expect(ann.getByTestId('remote-game')).toHaveText(first);
  await expect(tv.locator('.launch')).toHaveCount(0);

  // A stroke that straightens out is still a swipe.
  await remote.dispatchEvent('pointerdown', { ...pointer, ...from });
  await remote.dispatchEvent('pointermove', { ...pointer, clientX: from.clientX - 30, clientY: from.clientY - 28 });
  await remote.dispatchEvent('pointermove', { ...pointer, clientX: from.clientX - 110, clientY: from.clientY - 30 });
  await remote.dispatchEvent('pointerup', { ...pointer, clientX: from.clientX - 110, clientY: from.clientY - 30 });
  await expect(ann.getByTestId('remote-game')).not.toHaveText(first);
});

test('a swipe that slants, as a thumb does when nobody is watching it, still moves the menu', async ({ browser }) => {
  const { ann } = await room(browser);
  const remote = ann.getByTestId('gesture');
  const box = (await remote.boundingBox())!;
  const from = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  const pointer = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };

  // 100 px left and 70 px up: 35 degrees off straight.
  const to = { clientX: from.clientX - 100, clientY: from.clientY - 70 };
  await remote.dispatchEvent('pointerdown', { ...pointer, ...from });
  await remote.dispatchEvent('pointermove', { ...pointer, ...to });
  await remote.dispatchEvent('pointerup', { ...pointer, ...to });
  await expect(ann.getByTestId('remote-game')).toHaveText(SECOND.name);
});

test('a stray tap on End game does nothing: the host holds it to end the game for the room', async ({ browser }) => {
  const { tv, ann, bob } = await room(browser);
  await chooseGame(ann, 'Updraft');
  await gesture(ann.getByTestId('gesture'));
  const stage = tv.getByTestId('stage');
  await expect(stage).toBeVisible();

  const end = ann.getByRole('button', { name: 'End game' });
  await end.tap();
  await end.tap();
  await ann.waitForTimeout(1_200);
  await expect(stage).toBeVisible();
  // It sits above the play surface, out from under the thumbs.
  expect((await end.boundingBox())!.y).toBeLessThan((await ann.getByTestId('gesture').boundingBox())!.y);

  // A thumb that lands on it and slides off onto the play surface is not holding it.
  const box = (await end.boundingBox())!;
  const pointer = { pointerId: 5, pointerType: 'touch', bubbles: true };
  await end.dispatchEvent('pointerdown', { ...pointer, clientX: box.x + 10, clientY: box.y + 10 });
  await end.dispatchEvent('pointermove', { ...pointer, clientX: box.x + 10, clientY: box.y + box.height + 80 });
  await ann.waitForTimeout(1_200);
  await expect(stage).toBeVisible();

  await endGame(ann);
  await expect(stage).toHaveCount(0);
  await expect(bob.getByRole('heading', { name: "You're in, Bob!" })).toBeVisible();
});

test('a held surface follows the thumb that is still down when the other one lifts', async ({ browser }) => {
  const { ann, bob } = await room(browser);
  await chooseGame(ann, 'Jetski Dash');
  await gesture(ann.getByTestId('gesture'));
  const pad = bob.getByTestId('gesture');
  await expect(pad).toHaveAttribute('data-state', 'centre');
  const box = (await pad.boundingBox())!;
  const thumb = (pointerId: number, side: 'left' | 'right') => ({
    pointerId,
    pointerType: 'touch',
    bubbles: true,
    clientX: box.x + box.width * (side === 'left' ? 0.25 : 0.75),
    clientY: box.y + box.height / 2,
  });

  await pad.dispatchEvent('pointerdown', thumb(1, 'left'));
  await pad.dispatchEvent('pointerdown', thumb(2, 'right'));
  await expect(pad).toHaveAttribute('data-state', 'right');
  // The second thumb lifts: the first is still holding left.
  await pad.dispatchEvent('pointerup', thumb(2, 'right'));
  await expect(pad).toHaveAttribute('data-state', 'left');
  // And the other way round: the first thumb lifts while a new one holds right.
  await pad.dispatchEvent('pointerdown', thumb(3, 'right'));
  await pad.dispatchEvent('pointerup', thumb(1, 'left'));
  await expect(pad).toHaveAttribute('data-state', 'right');
  await pad.dispatchEvent('pointerup', thumb(3, 'right'));
  await expect(pad).toHaveAttribute('data-state', 'centre');
});

test('a thumb that slid across the surface holds the side it is on now, not the side it landed on', async ({ browser }) => {
  const { ann, bob } = await room(browser);
  await chooseGame(ann, 'Jetski Dash');
  await gesture(ann.getByTestId('gesture'));
  const pad = bob.getByTestId('gesture');
  await expect(pad).toHaveAttribute('data-state', 'centre');
  const box = (await pad.boundingBox())!;
  const thumb = (pointerId: number, across: number) => ({
    pointerId,
    pointerType: 'touch',
    bubbles: true,
    clientX: box.x + box.width * across,
    clientY: box.y + box.height / 2,
  });

  await pad.dispatchEvent('pointerdown', thumb(1, 0.25));
  await pad.dispatchEvent('pointermove', thumb(1, 0.5));
  await pad.dispatchEvent('pointermove', thumb(1, 0.75));
  await pad.dispatchEvent('pointerdown', thumb(2, 0.25));
  await expect(pad).toHaveAttribute('data-state', 'left');
  // The second thumb lifts: the first one is over the right side by now.
  await pad.dispatchEvent('pointerup', thumb(2, 0.25));
  await expect(pad).toHaveAttribute('data-state', 'right');
});

test('a thumb that slides to the other half of the surface turns that way without lifting', async ({ browser }) => {
  const { ann, bob } = await room(browser);
  /** What Bob's phone tells the server it steers, each change once. */
  const steers: number[] = [];
  bob.on('websocket', (ws) => ws.on('framesent', ({ payload }) => {
    const msg = JSON.parse(String(payload));
    if (msg.t === 'input' && msg.d.value !== steers.at(-1)) steers.push(msg.d.value);
  }));
  // A socket is only heard from its opening on.
  await bob.reload();
  await expect(bob.getByRole('heading', { name: "You're in, Bob!" })).toBeVisible();
  await chooseGame(ann, 'Jetski Dash');
  await gesture(ann.getByTestId('gesture'));
  const pad = bob.getByTestId('gesture');
  await expect(pad).toHaveAttribute('data-state', 'centre');
  const box = (await pad.boundingBox())!;
  const thumb = (across: number) => ({ pointerId: 1, pointerType: 'touch', bubbles: true, clientX: box.x + box.width * across, clientY: box.y + box.height / 2 });

  await pad.dispatchEvent('pointerdown', thumb(0.8));
  await expect(pad).toHaveAttribute('data-state', 'right');
  for (const across of [0.7, 0.6, 0.45, 0.3, 0.2]) await pad.dispatchEvent('pointermove', thumb(across));
  await expect(pad).toHaveAttribute('data-state', 'left');
  await pad.dispatchEvent('pointerup', thumb(0.2));
  await expect(pad).toHaveAttribute('data-state', 'centre');
  // Each side is said once: a thumb moving within its half is no news.
  await expect.poll(() => steers).toEqual([0, 1, -1, 0]);
});

test('a phone whose clock jumps ahead mid game goes on steering', async ({ browser }) => {
  const { ann, bob } = await room(browser);
  await chooseGame(ann, 'Jetski Dash');
  await gesture(ann.getByTestId('gesture'));
  const pad = bob.getByTestId('gesture');
  await expect(pad).toHaveAttribute('data-state', 'centre');
  const box = (await pad.boundingBox())!;
  const thumb = { pointerId: 1, pointerType: 'touch', bubbles: true, clientX: box.x + box.width / 4, clientY: box.y + box.height / 2 };
  const hold = async (ms: number) => {
    await pad.dispatchEvent('pointerdown', thumb);
    await bob.waitForTimeout(ms);
    const state = await pad.getAttribute('data-state');
    await pad.dispatchEvent('pointerup', thumb);
    return state;
  };
  expect(await hold(300)).toBe('left');
  await bob.evaluate(() => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + 120_000;
  });
  // A phone asks the time again as it wakes, which is when its clock gets set: the round it is in has not ended.
  await bob.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
  await bob.waitForTimeout(300);
  expect(await hold(300)).toBe('left');
});
