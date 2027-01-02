import { expect, type Locator, type Page } from '@playwright/test';
import { PHONE, chooseGame, gesture, openPhone, openTv, test } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 1, color: 3, outfit: 2, accessory: 3 } },
  { name: 'Cleo', avatar: { animal: 3, color: 2, outfit: 4, accessory: 2 } },
];
const look = (i: number) => Object.values(CAST[i]!.avatar).join('.');

async function guess(phone: Page, text: string) {
  await phone.getByLabel('Your guess').fill(text);
  await phone.getByRole('button', { name: 'Send' }).tap();
}

test('each player stands by the board as the avatar they built, through to the results', async ({ browser }) => {
  test.setTimeout(180_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const { name, avatar } of CAST) {
    const context = await browser.newContext(PHONE);
    await context.addInitScript((saved) => localStorage.setItem('gameroom.avatar', JSON.stringify(saved)), avatar);
    const phone = await context.newPage();
    await phone.goto(joinUrl);
    await phone.getByLabel('Your name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).tap();
    await expect(phone.locator('.me')).toBeVisible();
    phones.push(phone);
  }
  await chooseGame(phones[0]!, 'Sketch and Guess');
  await gesture(phones[0]!.getByTestId('gesture'));

  const status = tv.getByTestId('sg-status');
  const actors = tv.getByTestId('sg-actor');
  // Three players draw twice each.
  for (let turn = 0; turn < 6; turn++) {
    await expect(status).toContainText('is picking a word', { timeout: 15_000 });
    await expect(actors).toHaveCount(CAST.length);
    for (const [i, { name }] of CAST.entries()) {
      const sprite = actors.nth(i).locator('.avatar');
      await expect(sprite).toHaveAttribute('data-avatar', look(i));
      await expect(sprite).toHaveAccessibleName(name);
    }
    const said = await status.innerText();
    const d = CAST.findIndex(({ name }) => said.includes(name));
    const [first, second] = [0, 1, 2].filter((i) => i !== d) as [number, number];
    await expect(actors.nth(d)).toHaveAttribute('data-action', 'look');

    const word = await phones[d]!.getByTestId('controller-option').innerText();
    await gesture(phones[d]!.getByTestId('gesture'), 'up');
    await expect(phones[d]!.getByTestId('controller-big')).toHaveText(word);
    await expect(actors.nth(d)).toHaveAttribute('data-action', 'ready');
    await expect(actors.nth(first)).toHaveAttribute('data-action', 'idle');

    // What the finger draws shows up on the TV, and undo takes it off again.
    const box = (await phones[d]!.getByTestId('controller-paper').boundingBox())!;
    await phones[d]!.mouse.move(box.x + 40, box.y + 40);
    await phones[d]!.mouse.down();
    await phones[d]!.mouse.move(box.x + 200, box.y + 160, { steps: 5 });
    await phones[d]!.mouse.up();
    await expect(tv.locator('.drawing polyline')).toHaveCount(1);
    await phones[d]!.getByRole('button', { name: 'Undo' }).tap();
    await expect(tv.locator('.drawing polyline')).toHaveCount(0);

    // A big phone on its side keeps room for the pens and undo beside the sheet.
    if (turn === 0) {
      const upright = phones[d]!.viewportSize()!;
      await phones[d]!.setViewportSize({ width: 932, height: 430 });
      expect((await phones[d]!.getByRole('button', { name: 'Undo' }).boundingBox())!.width).toBeGreaterThan(120);
      await phones[d]!.setViewportSize(upright);
    }

    // A wrong guess is said by the guesser's own avatar; a right one makes them cheer.
    await guess(phones[second]!, 'no idea');
    await expect(tv.locator('.sg__guess--wrong .avatar').last()).toHaveAttribute('data-avatar', look(second));
    await guess(phones[first]!, word);
    await expect(actors.nth(first)).toHaveAttribute('data-action', 'cheer');

    await guess(phones[second]!, word);
    await expect(status).toHaveText('The word was');
    await expect(actors.nth(d)).toHaveAttribute('data-action', 'win');
    await expect(actors.nth(second)).toHaveAttribute('data-action', 'win');
  }
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 15_000 });
});

/** WCAG contrast of an element's text against the nearest background painted behind it. */
const contrast = (text: Locator) =>
  text.evaluate((el) => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const rgba = (css: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      return ctx.getImageData(0, 0, 1, 1).data;
    };
    const luminance = (css: string) => {
      const [r, g, b] = [...rgba(css)].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    let behind: Element | null = el;
    while (behind && rgba(getComputedStyle(behind).backgroundColor)[3] === 0) behind = behind.parentElement;
    const [lo, hi] = [getComputedStyle(el).color, getComputedStyle(behind!).backgroundColor].map(luminance).sort((a, b) => a - b);
    return (hi! + 0.05) / (lo! + 0.05);
  });

test('what the phone says reads on every player colour', async ({ browser }) => {
  test.setTimeout(120_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  // One player in each of the eight avatar colours.
  for (let color = 0; color < 8; color++) {
    const context = await browser.newContext(PHONE);
    await context.addInitScript((saved) => localStorage.setItem('gameroom.avatar', JSON.stringify(saved)), { animal: color, color, outfit: 0, accessory: 0 });
    const phone = await context.newPage();
    await phone.goto(joinUrl);
    await phone.getByLabel('Your name').fill(`P${color}`);
    await phone.getByRole('button', { name: 'Join' }).tap();
    await expect(phone.locator('.me')).toBeVisible();
    phones.push(phone);
  }
  await chooseGame(phones[0]!, 'Sketch and Guess');
  await gesture(phones[0]!.getByTestId('gesture'));

  const status = tv.getByTestId('sg-status');
  const legible = async (text: Locator, what: string) => {
    await expect(text).toBeVisible();
    expect(await contrast(text), what).toBeGreaterThanOrEqual(4.5);
  };
  for (let turn = 0; turn < 3; turn++) {
    await expect(status).toContainText('is picking a word', { timeout: 15_000 });
    const d = Number((await status.innerText()).match(/P(\d)/)![1]);
    const drawer = phones[d]!;
    await legible(drawer.locator('.controller__note'), `P${d}: "Your turn to draw"`);
    const word = await drawer.getByTestId('controller-option').innerText();
    await gesture(drawer.getByTestId('gesture'), 'up');
    await expect(drawer.getByTestId('controller-big')).toHaveText(word);
    await legible(drawer.getByTestId('controller-big'), `P${d}: the word to draw`);

    const guessers = phones.filter((_, i) => i !== d);
    for (const [i, phone] of guessers.entries()) {
      await guess(phone, word);
      if (i === guessers.length - 1) break;
      const who = `P${phones.indexOf(phone)}`;
      await legible(phone.getByText('You got it!'), `${who}: "You got it!"`);
    }
    await expect(status).toHaveText('The word was');
    for (const [i, phone] of phones.entries()) await legible(phone.locator('.controller__note'), `P${i}: "Watch the TV"`);
  }
});

test('eight players with long names all read on the TV, clear of each other', async ({ browser }) => {
  test.setTimeout(120_000);
  const names = ['Maximilianoo', 'WWWWWWWWWWWW', 'Bartholomew', 'Guillermina', 'Cleopatra', 'Ann', 'Christopher', 'Guadalupe'];
  const { tv, joinUrl } = await openTv(browser);
  // The clock on every frame, for a number that is only up for a moment.
  await tv.evaluate(() => {
    const seen = new Set<number>();
    const look = () => {
      const clock = document.querySelector('.sg__clock');
      if (clock) seen.add(Number(clock.textContent));
      requestAnimationFrame(look);
    };
    look();
    Object.assign(window, { seen });
  });
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
  await expect(phones.at(-1)!.locator('.me')).toBeVisible();
  await chooseGame(phones[0]!, 'Sketch and Guess');
  await gesture(phones[0]!.getByTestId('gesture'));

  await expect(tv.getByTestId('sg-status')).toContainText('is picking a word', { timeout: 15_000 });
  const cut = () =>
    tv.locator('.sg__name, .sg__status').evaluateAll((lines) => lines.filter((line) => line.scrollWidth > line.clientWidth).map((line) => line.textContent));
  expect(await cut(), 'names cut short').toEqual([]);

  const word = await phones[0]!.getByTestId('controller-option').innerText();
  await gesture(phones[0]!.getByTestId('gesture'), 'up');
  const long = 'a completely wrong but long guess here';
  for (const phone of phones.slice(1, 4)) await guess(phone, 'nonsense');
  await guess(phones[5]!, long);
  await guess(phones[6]!, 'nothing');
  await expect(tv.locator('.sg__guess').last()).toContainText('Christopher: nothing');

  // The latest guesses show, each whole on one line or not at all, the long one included. The feed is what its lines
  // are offset from.
  const shown = await tv.locator('.sg__guess').evaluateAll((lines) => {
    const feed = document.querySelector<HTMLElement>('.sg__feed')!;
    return (lines as HTMLElement[])
      .filter((line) => line.offsetTop + line.offsetHeight > 0)
      .map((line) => {
        const bubble = line.querySelector('.sg__bubble')!;
        const inside = line.offsetTop >= 0 && line.offsetLeft + line.offsetWidth <= feed.clientWidth;
        return { text: line.textContent, whole: inside && bubble.scrollWidth <= bubble.clientWidth };
      });
  });
  expect(shown).toEqual([
    { text: 'Guillermina: nonsense', whole: true },
    { text: `Ann: ${long}`, whole: true },
    { text: 'Christopher: nothing', whole: true },
  ]);

  // The points a guess earns are over the head of who made it, not beside or under their heart.
  for (const phone of phones.slice(1, 7)) await guess(phone, word);
  const gains = tv.locator('.sg__gain');
  await expect(gains).toHaveCount(6);
  for (const actor of await tv.getByTestId('sg-actor').all()) {
    const gain = actor.locator('.sg__gain');
    if (!(await gain.count())) continue;
    const [over, body] = [(await gain.boundingBox())!, (await actor.locator('.sg__body').boundingBox())!];
    expect(Math.abs(over.x + over.width / 2 - (body.x + body.width / 2))).toBeLessThan(2);
  }

  expect(Math.max(...(await tv.evaluate(() => [...(window as unknown as { seen: Set<number> }).seen])))).toBe(70);
});
