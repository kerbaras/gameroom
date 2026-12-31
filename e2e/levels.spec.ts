import { expect, type Page } from '@playwright/test';
import { PHONE, buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' });
};

async function room(browser: Parameters<typeof openTv>[0]) {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', undefined, true);
  const bob = await openPhone(browser, joinUrl, 'Bob', undefined, true);
  await expectSeats(tv, ['Ann', 'Bob']);
  return { tv, ann, bob };
}

const picked = (tv: Page) => tv.locator('.home__tile--focus [data-testid="home-level"][aria-current="true"]');

test('the host swipes up and down to pick a level, and the phone gains nothing to look at', async ({ browser }) => {
  const { tv, ann } = await room(browser);
  const remote = ann.getByTestId('gesture');
  const before = await buttonCount(ann);
  await chooseGame(ann, 'Updraft');
  const words = await ann.locator('body').innerText();

  await expect(tv.locator('.home__tile--focus [data-testid="home-level"]')).toHaveText(['Breeze', 'Narrows', 'Quake']);
  await expect(picked(tv)).toHaveText('Breeze');
  await gesture(remote, 'up');
  await expect(picked(tv)).toHaveText('Narrows');
  await gesture(remote, 'up');
  await expect(picked(tv)).toHaveText('Quake');
  // There is no level past the last, and an up or down swipe never moves to another game.
  await gesture(remote, 'up');
  await expect(picked(tv)).toHaveText('Quake');
  await expect(tv.locator('.home__tile--focus')).toContainText('Updraft');
  await gesture(remote, 'down');
  await expect(picked(tv)).toHaveText('Narrows');

  // The phone is what it was: the same words and buttons whatever the level.
  expect(await ann.locator('body').innerText()).toBe(words);
  expect(await buttonCount(ann)).toBe(before);

  // The room keeps a game's level while the host looks at another.
  await gesture(remote, 'left');
  await expect(tv.locator('.home__tile--focus')).not.toContainText('Updraft');
  await gesture(remote, 'right');
  await expect(picked(tv)).toHaveText('Narrows');

  // Arrow keys pick one too.
  await remote.focus();
  await ann.keyboard.press('ArrowDown');
  await expect(picked(tv)).toHaveText('Breeze');
});

/** Joins as the host on a phone whose every message, either way, takes `ms` to arrive. */
async function laggingHost(browser: Parameters<typeof openTv>[0], joinUrl: string, ms: number) {
  const host = await (await browser.newContext(PHONE)).newPage();
  await host.routeWebSocket(/./, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => setTimeout(() => server.send(message), ms));
    server.onMessage((message) => setTimeout(() => socket.send(message), ms));
  });
  await host.goto(joinUrl);
  await host.getByLabel('Your name').fill('Ann');
  await host.getByRole('button', { name: 'Join' }).tap();
  await expect(host.getByTestId('gesture')).toBeVisible();
  return host;
}

for (const lag of [60, 150]) {
  test(`on a link ${lag} ms slow each way, a level picked just before swiping away and back is the one that starts`, async ({ browser }) => {
    const { tv, joinUrl } = await openTv(browser);
    const ann = await laggingHost(browser, joinUrl, lag);
    await openPhone(browser, joinUrl, 'Bob', undefined, true);
    await expectSeats(tv, ['Ann', 'Bob']);
    const remote = ann.getByTestId('gesture');
    await chooseGame(ann, 'Updraft');
    await expect(picked(tv)).toHaveText('Breeze');

    // All three swipes leave the phone before the room has answered the first.
    await gesture(remote, 'up');
    await gesture(remote, 'left');
    await gesture(remote, 'right');
    await expect(picked(tv)).toHaveText('Narrows');
    // Nor does the room's level come back once the phone stops waiting for its answers.
    await tv.waitForTimeout(2_500);
    await expect(picked(tv)).toHaveText('Narrows');
    await shot(tv, `lag-${lag}-picked`);

    await gesture(remote);
    await expect(tv.getByTestId('launch-level')).toHaveText('Narrows');
    await shot(tv, `lag-${lag}-launch`);
  });
}

test('a game without levels shows none, and swiping up or down on it does nothing', async ({ browser }) => {
  const { tv, ann } = await room(browser);
  await chooseGame(ann, 'Count Up');
  const tile = tv.locator('.home__tile--focus');
  await expect(tile).toContainText('Count Up');
  await expect(tile.getByTestId('home-levels')).toHaveCount(0);
  await gesture(ann.getByTestId('gesture'), 'up');
  await gesture(ann.getByTestId('gesture'), 'left');
  // Had the swipe up moved the selection, this would be two games along.
  await gesture(ann.getByTestId('gesture'), 'right');
  await expect(tile).toContainText('Count Up');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('launch-level')).toBeEmpty();
});

const COURSES = [
  { name: 'Breeze', gates: 18, sways: false },
  { name: 'Narrows', gates: 22, sways: false },
  { name: 'Quake', gates: 26, sways: true },
];

for (const [ups, { name, gates, sways }] of COURSES.entries()) {
  test(`Updraft is flown on ${name} when the host picks it`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { tv, ann, bob } = await room(browser);
    await chooseGame(ann, 'Updraft');
    for (let i = 0; i < ups; i++) await gesture(ann.getByTestId('gesture'), 'up');
    await expect(picked(tv)).toHaveText(name);
    await shot(tv, `${ups + 1}-${name.toLowerCase()}-picked`);

    await gesture(ann.getByTestId('gesture'));
    await expect(tv.getByTestId('launch-level')).toHaveText(name);
    await shot(tv, `${ups + 1}-${name.toLowerCase()}-launch`);

    await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'updraft');
    await expect(tv.getByTestId('ud-banner')).toHaveText('Go!', { timeout: 10_000 });
    // The course the TV was sent is the picked level's.
    const sky = tv.getByTestId('ud-sky');
    await expect(sky).toHaveAttribute('data-gates', String(gates));
    await expect(sky).toHaveAttribute('data-sways', String(sways));

    // Bob flies it: holding climbs, and the gates come by.
    const pad = bob.getByTestId('gesture');
    await pad.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true });
    await tv.waitForTimeout(700);
    await pad.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true });
    await tv.waitForTimeout(sways ? 4_500 : 3_500);
    await shot(tv, `${ups + 1}-${name.toLowerCase()}-playing`);
    await tv.waitForTimeout(1_000);
    await shot(tv, `${ups + 1}-${name.toLowerCase()}-playing-later`);
  });
}
