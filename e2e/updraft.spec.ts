import { expect, type Locator, type Page } from '@playwright/test';
import { buttonCount, buttons, chooseGame, endGame, expectSeats, gesture, openPhone, openTv, test, type Transport } from './harness';

const finger = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
const touchDown = (pad: Locator) => pad.dispatchEvent('pointerdown', finger);
const lift = (pad: Locator) => pad.dispatchEvent('pointerup', finger);

async function startUpdraft(browser: Parameters<typeof openTv>[0], transport?: Transport) {
  const { tv, joinUrl } = await openTv(browser, transport);
  const phones: Page[] = [];
  for (const name of ['Ann', 'Bob']) {
    // Motion refused: the game is played by touch alone.
    const phone = await openPhone(browser, joinUrl, name, transport, true);
    await expect(phone.getByRole('heading', { name: `You're in, ${name}!` })).toBeVisible();
    phones.push(phone);
  }
  await expectSeats(tv, ['Ann', 'Bob']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((seats) => seats.map((seat) => seat.getAttribute('data-avatar')));
  const [ann, bob] = phones as [Page, Page];
  await chooseGame(ann, 'Updraft');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'updraft');
  return { tv, ann, bob, looks };
}

for (const transport of ['ws', 'sse'] as const) {
  test(`Updraft over ${transport}: holding the phone climbs, letting go sinks, with no buttons to find`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { tv, ann, bob, looks } = await startUpdraft(browser, transport);

    // The game owns the screen and draws its own scene.
    await expect(tv.locator('.tv__bar, .lobby, .home')).toHaveCount(0);
    const sky = tv.getByTestId('ud-sky');
    expect(await sky.evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([1280, 720]);
    await expect(tv.getByTestId('ud-flyer')).toHaveCount(2);
    // Each player flies as the character they joined with: the score chips show the avatars the lobby seated.
    expect(looks).toHaveLength(2);
    for (const look of looks) await expect(tv.locator(`[data-testid="ud-flyer"] .avatar[data-avatar="${look}"]`)).toHaveCount(1);
    await expect(buttons(ann)).toHaveCount(1); // End game
    expect(await buttonCount(bob)).toBe(0);

    const pad = bob.getByTestId('gesture');
    await expect(pad).toHaveAttribute('data-state', 'off');
    await expect(tv.getByTestId('ud-banner')).toHaveText('Go!', { timeout: 10_000 });

    // A bird nobody holds sinks to the floor; Bob holding his climbs away from it, and the TV shows the two apart.
    const tags = await tv
      .getByTestId('ud-flyer')
      .evaluateAll((chips) => chips.map((chip) => (chip as HTMLElement).style.getPropertyValue('--player')));
    const planeRows = () =>
      sky.evaluate(async (host: HTMLElement, tags: string[]) => {
        // The stage's canvas is only sure to hold its picture in the frame that drew it, so copy it in that frame.
        await new Promise(requestAnimationFrame);
        const canvas = host.querySelector('canvas')!;
        const copy = document.createElement('canvas');
        copy.width = Math.round(canvas.width * 0.4);
        copy.height = canvas.height;
        const g = copy.getContext('2d')!;
        g.drawImage(canvas, 0, 0);
        const { data, width, height } = g.getImageData(0, 0, copy.width, copy.height);
        const rows = new Set<number>();
        // Each bird flies under a name tag in its player's colour, which nothing in the painted sky shares.
        const colours = tags.map((tag) => [1, 3, 5].map((i) => parseInt(tag.slice(i, i + 2), 16)));
        for (let i = 0; i < data.length; i += 4) {
          if (colours.some(([r, g, b]) => data[i] === r && data[i + 1] === g && data[i + 2] === b)) rows.add(Math.floor(i / 4 / width));
        }
        return { top: Math.min(...rows) / height, bottom: Math.max(...rows) / height };
      }, tags);
    // The phone's very edges are part of the control, upright and on its side, so a thumb needs no aim.
    for (const [width, height] of [[844, 390], [390, 844]] as const) {
      await bob.setViewportSize({ width, height });
      const reached = () => bob.evaluate(() => {
        const { innerWidth: w, innerHeight: h } = window;
        const spots: [number, number][] = [[1, h / 2], [w - 2, h / 2], [w / 2, 80]];
        return spots.map(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.gesture'));
      });
      // A resized page takes a frame to settle.
      await expect.poll(reached).toEqual([true, true, true]);
      expect(await bob.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    expect(await bob.evaluate(() => !!document.elementFromPoint(195, 838)?.closest('.gesture'))).toBe(true);
    await touchDown(pad);
    await expect(pad).toHaveAttribute('data-state', 'on');
    await expect.poll(async () => (await planeRows()).top, { timeout: 5_000 }).toBeLessThan(0.3);
    expect((await planeRows()).bottom).toBeGreaterThan(0.75);

    await lift(pad);
    await expect(pad).toHaveAttribute('data-state', 'off');
    await expect.poll(async () => (await planeRows()).top, { timeout: 5_000 }).toBeGreaterThan(0.75);

    // A phone reloaded mid-climb comes back with no finger on it: the plane must not stay stuck climbing.
    await touchDown(pad);
    await expect.poll(async () => (await planeRows()).top, { timeout: 5_000 }).toBeLessThan(0.3);
    await bob.reload();
    await expect(bob.getByTestId('gesture')).toHaveAttribute('data-state', 'off');
    await expect.poll(async () => (await planeRows()).top, { timeout: 8_000 }).toBeGreaterThan(0.75);

    await endGame(ann);
    await expect(tv.getByTestId('stage')).toHaveCount(0);
  });
}

test('Updraft with a full room: every score chip names its player', async ({ browser }) => {
  test.setTimeout(90_000);
  // Long names, and twelve of the widest letters: the longest name the join form takes.
  const names = ['Maximiliano', 'Guillermina', 'WWWWWWWWWWWW', 'Christopher', 'Bartholomew', 'Ana Sofia', 'Bob', 'Q'];
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of names) {
    const phone = await openPhone(browser, joinUrl, name, undefined, true);
    await expect(phone.getByRole('heading', { name: `You're in, ${name}!` })).toBeVisible();
    phones.push(phone);
  }
  await expectSeats(tv, names);
  await chooseGame(phones[0]!, 'Updraft');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'updraft');

  // Each chip shows its player's whole name beside the score, and the row of eight fits the screen.
  const chipNames = tv.getByTestId('ud-name');
  await expect(chipNames).toHaveText(names);
  expect(await chipNames.evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth && el.clientWidth > 0))).toBe(true);
  const chips = await tv.getByTestId('ud-flyer').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map(({ left, right }) => ({ left, right })));
  expect(chips[0]!.left).toBeGreaterThanOrEqual(0);
  expect(chips[7]!.right).toBeLessThanOrEqual(1280);

  await endGame(phones[0]!);
  await expect(tv.getByTestId('stage')).toHaveCount(0);
});
