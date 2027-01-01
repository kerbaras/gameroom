import { expect, type Browser, type Page } from '@playwright/test';
import type { Avatar } from '@tapup/engine/avatar';
import type { RoomState, ServerMsg } from '@tapup/shared/protocol';
import { chooseGame, expectSeats, gesture, hold, openPhone, openTv, test } from './harness';

/** Plays Count Up with `names`, the first as host; `taps` phones each tap once, in order. `prepare` runs on each phone before it loads. */
async function countUp(browser: Browser, names: string[], taps = 0, prepare?: (phone: Page) => Promise<void>) {
  // A game of Count Up runs about 19 s on the server's clock, too close to the default 30 s on a busy machine.
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name, undefined, false, prepare));
  const host = phones[0]!;
  const remote = host.getByTestId('gesture');
  await chooseGame(host, 'Count Up');
  await gesture(remote);
  await expect(host.getByRole('button', { name: 'Tap anywhere, fast' })).toBeEnabled({ timeout: 10_000 });
  for (const phone of phones.slice(0, taps)) await gesture(phone.getByTestId('gesture'));
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 25_000 });
  return { tv, phones };
}

test('tied players share a place on the TV, the same one their phones tell them', async ({ browser }) => {
  // Ann taps once; Bob and Cy do not, so they tie behind her.
  const { tv, phones } = await countUp(browser, ['Ann', 'Bob', 'Cy'], 1);
  await expect(tv.locator('.results__rank')).toHaveText(['1', '2', '2']);
  await expect(phones[0]!.locator('.in__title')).toHaveText('You won!');
  await expect(phones[1]!.locator('.in__title')).toHaveText('You came 2nd');
  await expect(phones[2]!.locator('.in__title')).toHaveText('You came 2nd');
});

test('on the phone, neither the winner\'s jump nor the ears of the others reach the tag over them', async ({ browser }) => {
  // The Bunny has the tallest ears, so it reaches highest standing and jumping.
  const bunny: Avatar = { animal: 2, color: 0, outfit: 0, accessory: 0 };
  const { phones } = await countUp(browser, ['Ann', 'Bob'], 1, async (phone) => {
    await phone.addInitScript((look) => localStorage.setItem('gameroom.avatar', look), JSON.stringify(bunny));
  });
  for (const [phone, title] of [[phones[0]!, 'You won!'], [phones[1]!, 'You came 2nd']] as const) {
    await expect(phone.locator('.in__title')).toHaveText(title);
    // The highest the character is drawn over three seconds, longer than either clip.
    const top = await phone.locator('.badge').evaluate(async (badge) => {
      let top = Infinity;
      const until = performance.now() + 3000;
      while (performance.now() < until) {
        for (const path of badge.querySelectorAll('path')) top = Math.min(top, path.getBoundingClientRect().top);
        await new Promise(requestAnimationFrame);
      }
      return top;
    });
    const tag = (await phone.locator('.room-tag').boundingBox())!;
    expect(top, title).toBeGreaterThanOrEqual(tag.y + tag.height);
  }
});

test('a game nobody scored in crowns nobody, on the TV or on the phones', async ({ browser }) => {
  const { tv, phones } = await countUp(browser, ['Ann', 'Bob', 'Cy']);
  await expect(tv.locator('.results__rank')).toHaveText(['–', '–', '–']);
  await expect(tv.locator('.results__row--first')).toHaveCount(0);
  for (const phone of phones) await expect(phone.locator('.in__title')).toHaveText('No winner');
});

test('players tied on the top score all win', async ({ browser }) => {
  const { tv, phones } = await countUp(browser, ['Ann', 'Bob', 'Cy'], 2);
  await expect(tv.locator('.results__rank')).toHaveText(['1', '1', '3']);
  await expect(tv.locator('.results__row--first')).toHaveCount(2);
  await expect(phones[0]!.locator('.in__title')).toHaveText('You won!');
  await expect(phones[1]!.locator('.in__title')).toHaveText('You won!');
  await expect(phones[2]!.locator('.in__title')).toHaveText('You came 3rd');
});

test('the results screen still shows how to join, so a player who dropped can scan back in', async ({ browser }) => {
  const { tv, phones } = await countUp(browser, ['Ann', 'Bob']);
  await Promise.all(phones.map((phone) => phone.context().close()));
  await expect(tv.getByTestId('results')).toBeVisible();
  await expect(tv.getByTestId('qr')).toBeVisible();
  await expect(tv.getByTestId('code')).toHaveText(/^\s*([A-Z]\s*){4}$/);
  const box = async (id: string) => (await tv.getByTestId(id).boundingBox())!;
  expect((await box('qr')).x + (await box('qr')).width).toBeLessThanOrEqual((await box('results')).x);
});

test('a host still mashing when the game ends neither restarts it nor leaves the results', async ({ browser }) => {
  const { tv, phones } = await countUp(browser, ['Ann', 'Bob']);
  const host = phones[0]!;
  // The thumb keeps tapping where it was, which is now a button: once on each, for a second and a half.
  for (const name of ['Play again', 'Home']) {
    const button = host.getByRole('button', { name });
    const box = (await button.boundingBox())!;
    for (let tap = 0; tap < 15; tap++) {
      await host.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await host.waitForTimeout(100);
    }
    await expect(button, `after mashing ${name}`).toBeVisible();
    await expect(tv.getByTestId('results'), `after mashing ${name}`).toBeVisible();
  }
  // Meaning it still works: a press that stays down starts the next game.
  await hold(host.getByRole('button', { name: 'Play again' }));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'count-up');
});

const TV_SIZES = [[960, 540], [1280, 720], [1920, 1080], [1024, 768], [2560, 1080]] as const;

test('eight players all fit on the TV results screen, clear of the hint under them', async ({ browser }) => {
  // The layout needs a full room on the results screen, not a game: eight real phones take their seats and
  // the TV is then told the room's game has ended, so the test never waits out a game's clock.
  let room: RoomState | undefined;
  let endGame = () => {};
  const { tv, joinUrl } = await openTv(browser, 'ws', (page) =>
    page.routeWebSocket(/./, (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        const msg = JSON.parse(String(message)) as ServerMsg;
        if (msg.t === 'room') room = msg.d;
        socket.send(message);
      });
      endGame = () => {
        const results = Object.fromEntries(room!.players.map((p, i) => [p.id, (i + 1) * 12]));
        const msg: ServerMsg = { t: 'room', d: { ...room!, phase: 'results', gameId: 'count-up', results } };
        socket.send(JSON.stringify(msg));
      };
    }),
  );
  const names = ['Ann', 'Bob', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal'];
  for (const name of names) await openPhone(browser, joinUrl, name);
  await expectSeats(tv, names);
  endGame();
  await expect(tv.getByTestId('result')).toHaveCount(8);
  // The screen slides up into place as it arrives: measure where it comes to rest, not a frame of the slide.
  await tv.locator('.results .tv__hint').evaluate(async (hint) => {
    const sliding = document.getAnimations().filter((a) => (a.effect as KeyframeEffect).target?.contains(hint));
    await Promise.all(sliding.map((a) => a.finished));
  });
  const box = (selector: string) => tv.locator(selector).last().evaluate((el) => el.getBoundingClientRect().toJSON());
  for (const [width, height] of TV_SIZES) {
    await tv.setViewportSize({ width, height });
    const size = `${width}x${height}`;
    const [title, lastRow, hint] = [await box('.results__title'), await box('[data-testid=result]'), await box('.results .tv__hint')];
    expect(title.top, size).toBeGreaterThanOrEqual(0);
    expect(lastRow.bottom, size).toBeLessThanOrEqual(hint.top);
    expect(hint.bottom, size).toBeLessThanOrEqual(height);
    // Squeezed rows stay readable: a name is never smaller than the hint's own text.
    const fontSize = (selector: string) =>
      tv.locator(selector).last().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(await fontSize('.results__name'), size).toBeGreaterThanOrEqual(await fontSize('.results .tv__hint'));
  }
});

/**
 * Seats `names` and shows the TV and every phone the results `end` makes of the real room, so a test of how results
 * read never waits out a game's clock. `looks` are the avatars the phones join with.
 */
async function showResults(browser: Browser, names: string[], end: (room: RoomState) => Partial<RoomState>, looks: Avatar[] = []) {
  const screens: Array<{ seated(): boolean; show(): void }> = [];
  const listen = (page: Page) =>
    page.routeWebSocket(/./, (socket) => {
      let room: RoomState | undefined;
      const server = socket.connectToServer();
      server.onMessage((message) => {
        const msg = JSON.parse(String(message)) as ServerMsg;
        if (msg.t === 'room') room = msg.d;
        socket.send(message);
      });
      screens.push({
        seated: () => room?.players.length === names.length,
        show() {
          const msg: ServerMsg = { t: 'room', d: { ...room!, phase: 'results', ...end(room!) } };
          socket.send(JSON.stringify(msg));
        },
      });
    });
  const { tv, joinUrl } = await openTv(browser, 'ws', listen);
  const phones: Page[] = [];
  for (const [i, name] of names.entries()) {
    phones.push(
      await openPhone(browser, joinUrl, name, 'ws', false, async (phone) => {
        await listen(phone);
        if (looks[i]) await phone.addInitScript((look) => localStorage.setItem('gameroom.avatar', look), JSON.stringify(looks[i]));
      }),
    );
  }
  await expectSeats(tv, names);
  // A phone hears of the last seat a moment after the TV draws it.
  await expect.poll(() => screens.filter((screen) => screen.seated()).length).toBe(names.length + 1);
  for (const screen of screens.filter((screen) => screen.seated())) screen.show();
  await expect(tv.getByTestId('result').first()).toBeVisible();
  return { tv, phones };
}
const scoresOf = (room: RoomState, scores: number[]) => Object.fromEntries(room.players.map((p, i) => [p.id, scores[i]!]));

test('a drawn game of Toybox Tussle is a draw on every phone, and the TV crowns nobody', async ({ browser }) => {
  const { tv, phones } = await showResults(browser, ['Ann', 'Bob'], (room) => ({ gameId: 'toybox-tussle', results: scoresOf(room, [1, 1]) }));
  for (const phone of phones) await expect(phone.locator('.in__title')).toHaveText('A draw!');
  await expect(tv.locator('.results__rank')).toHaveText(['1', '1']);
  await expect(tv.locator('.results__row--first')).toHaveCount(0);
});

test('two crews are placed as crews: a row each on the TV, and each phone hears how its crew did', async ({ browser }) => {
  const names = ['Ann', 'Bob', 'Cy', 'Dee', 'Eli'];
  const { tv, phones } = await showResults(browser, names, (room) => ({
    gameId: 'star-crew',
    results: scoresOf(room, [530, 530, 530, 610, 610]),
    teams: scoresOf(room, [0, 0, 0, 1, 1]),
  }));
  await expect(tv.locator('.results__rank')).toHaveText(['1', '2']);
  await expect(tv.locator('.results__name')).toHaveText(['Dee', 'Eli', 'Ann', 'Bob', 'Cy']);
  await expect(tv.locator('.results__score')).toHaveText(['610', '530']);
  await expect(tv.getByTestId('result').first().locator('.results__avatar')).toHaveCount(2);
  await expect(tv.locator('.results__row--first')).toHaveCount(1);
  await expect(phones[0]!.locator('.in__title')).toHaveText('Your team came 2nd');
  await expect(phones[4]!.locator('.in__title')).toHaveText('Your team won!');
});

// Eight on one team, as in Peak Pals, with names as long as a name may be; in the second room one is of the widest letters.
const LONG_NAMES = ['Ann', 'Guadalupe_99', 'Maximiliano1', 'Bartholomew', 'Wilhelmina W', 'Christopher7', 'Li', 'Sebastian_XL'];
for (const [names, least] of [[LONG_NAMES, 1], [[...LONG_NAMES.slice(0, 7), 'WWWWWWWWWWWW'], 0.7]] as const) {
test(`every player of a team is named in full on the TV results, beside their own avatar: ${names[7]}`, async ({ browser }) => {
  const { tv } = await showResults(browser, [...names], (room) => ({
    gameId: 'peak-pals',
    results: scoresOf(room, names.map(() => 1400)),
    teams: scoresOf(room, names.map(() => 0)),
  }));
  await expect(tv.getByTestId('result')).toHaveCount(1);
  await expect(tv.locator('.results__name')).toHaveText(names);
  await tv.evaluate(() => document.fonts.ready);
  for (const [width, height] of TV_SIZES) {
    await tv.setViewportSize({ width, height });
    const size = `${width}x${height}`;
    const row = (await tv.getByTestId('result').boundingBox())!;
    const hint = (await tv.locator('.results .tv__hint').boundingBox())!;
    expect(row.y + row.height, size).toBeLessThanOrEqual(hint.y);
    const score = (await tv.locator('.results__score').boundingBox())!;
    const members = await tv.locator('.results__member').evaluateAll((members) =>
      members.map((member) => {
        const name = member.querySelector('.results__name')!;
        const text = document.createRange();
        text.selectNodeContents(name);
        const [avatar, box, drawn] = [member.querySelector('.results__avatar')!, name, text].map((part) => part.getBoundingClientRect().toJSON());
        return { avatar, box, drawn, lines: text.getClientRects().length, fontSize: parseFloat(getComputedStyle(name).fontSize) };
      }),
    );
    const hintSize = await tv.locator('.results .tv__hint').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    for (const [i, { avatar, box, drawn, lines, fontSize }] of members.entries()) {
      const who = `${names[i]} at ${size}`;
      // The whole name is drawn, on one line, inside its own place: nothing is clipped at its edge.
      expect(lines, who).toBe(1);
      expect(drawn.right, who).toBeLessThanOrEqual(box.right + 0.5);
      expect(box.right, who).toBeLessThanOrEqual(score.x);
      expect(drawn.top, who).toBeGreaterThanOrEqual(row.y);
      expect(drawn.bottom, who).toBeLessThanOrEqual(row.y + row.height);
      // It starts beside its own avatar, on the avatar's line.
      expect(drawn.left, who).toBeGreaterThanOrEqual(avatar.right);
      expect((drawn.top + drawn.bottom) / 2, who).toBeGreaterThan(avatar.top);
      expect((drawn.top + drawn.bottom) / 2, who).toBeLessThan(avatar.bottom);
      // The names are one size, which stays readable: the hint's own, or seven tenths of it to fit the widest letters.
      expect(fontSize, who).toBe(members[0]!.fontSize);
      expect(fontSize, who).toBeGreaterThanOrEqual(hintSize * least);
    }
  }
});
}

test('an avatar standing still stays inside its row of the results, a rabbit\'s ears included', async ({ browser }) => {
  const names = ['Ann', 'Bob', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal'];
  // Rabbits are the tallest; the frog wears the tallest hat, a sprout. Nobody scored, so nobody jumps.
  const looks = names.map((_, i): Avatar => (i === 1 ? { animal: 1, color: i, outfit: 0, accessory: 4 } : { animal: 2, color: i, outfit: 0, accessory: 0 }));
  const { tv } = await showResults(browser, names, (room) => ({ gameId: 'count-up', results: scoresOf(room, names.map(() => 0)) }), looks);
  await expect(tv.getByTestId('result')).toHaveCount(8);
  for (const [width, height] of TV_SIZES) {
    await tv.setViewportSize({ width, height });
    // How far each avatar's drawing reaches above the inside of its row, in pixels.
    const above = await tv.getByTestId('result').evaluateAll((rows) =>
      rows.map((row) => {
        const inside = row.getBoundingClientRect().top + row.clientTop;
        const tops = [...row.querySelectorAll('.results__avatar > path')].map((path) => path.getBoundingClientRect().top);
        return Math.round(inside - Math.min(...tops));
      }),
    );
    for (const px of above) expect(px, `${width}x${height}`).toBeLessThanOrEqual(0);
  }
});

test('a room state with no teams, from a server not yet on this build, still shows the results a player a row', async ({ browser }) => {
  const { tv, phones } = await showResults(browser, ['Ann', 'Bob'], (room) => ({ gameId: 'star-crew', results: scoresOf(room, [3, 1]), teams: undefined }));
  await expect(tv.locator('.results__rank')).toHaveText(['1', '2']);
  await expect(tv.locator('.results__name')).toHaveText(['Ann', 'Bob']);
  await expect(phones[0]!.locator('.in__title')).toHaveText('You won!');
  await expect(phones[1]!.locator('.in__title')).toHaveText('You came 2nd');
});
