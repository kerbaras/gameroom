import { expect, type Page } from '@playwright/test';
import { WORDS } from '@tapup/games/word-bomb/words';
import { PHONE, chooseGame, expectApart, gesture, openPhone, openTv, test } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 1, color: 3, outfit: 2, accessory: 3 } },
  { name: 'Cleo', avatar: { animal: 3, color: 2, outfit: 4, accessory: 2 } },
];
const look = (avatar: (typeof CAST)[number]['avatar']) => Object.values(avatar).join('.');

test('each player stands under the bomb as the avatar they built, through to the results', async ({ browser }) => {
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
  await chooseGame(phones[0]!, 'Word Bomb');
  await gesture(phones[0]!.getByTestId('gesture'));

  const stage = tv.locator('.wb');
  // The game seats players in its own order, so each seat is found by the name on it.
  const seat = (i: number) => tv.getByTestId('wb-player').filter({ hasText: CAST[i]!.name });
  await expect(tv.getByTestId('wb-player')).toHaveCount(CAST.length, { timeout: 10_000 });
  for (const [i, { name, avatar }] of CAST.entries()) {
    const sprite = seat(i).locator('.avatar');
    await expect(sprite).toHaveAttribute('data-avatar', look(avatar));
    await expect(sprite).toHaveAccessibleName(name);
  }

  // Ann always answers; the others let the fuse burn until they are out.
  const used = new Set<string>();
  const turn = tv.locator('[data-testid="wb-player"][data-pose="turn"] .wb__name');
  const holder = async () => {
    for (;;) {
      if ((await stage.getAttribute('data-phase')) === 'done') return -1;
      const name = (await turn.count()) ? await turn.innerText() : '';
      const i = CAST.findIndex((player) => player.name === name);
      if (i >= 0) return i;
      await tv.waitForTimeout(100);
    }
  };
  for (let i = await holder(); i >= 0; i = await holder()) {
    // The call names whoever holds the bomb, with their face.
    await expect(tv.getByTestId('wb-call').locator('.avatar')).toHaveAttribute('data-avatar', look(CAST[i]!.avatar));
    await expect(tv.getByTestId('wb-bomb').locator('[data-sprite="bomb"]')).toBeVisible();
    if (i === 0) {
      const prompt = (await tv.getByTestId('wb-prompt').innerText()).toLowerCase();
      const word = [...WORDS].find((w) => w.includes(prompt) && !used.has(w))!;
      used.add(word);
      await expect(phones[0]!.getByTestId('controller-big')).toHaveText(prompt.toUpperCase());
      const field = phones[0]!.getByTestId('controller-field');
      await field.fill(word);
      await field.press('Enter');
      await expect(seat(0)).not.toHaveAttribute('data-pose', 'turn');
    } else {
      await expect(seat(i)).toHaveAttribute('data-pose', /hit|out/, { timeout: 30_000 });
      await expect(stage).not.toHaveAttribute('data-phase', 'boom', { timeout: 10_000 });
    }
  }

  await expect(seat(0)).toHaveAttribute('data-pose', 'win');
  await expect(seat(1)).toHaveAttribute('data-pose', 'out');
  await expect(seat(2)).toHaveAttribute('data-pose', 'out');
  // The trophies beside the winner and the lives under each player are the sprite kit's.
  await expect(tv.getByTestId('wb-bomb').locator('[data-sprite="trophy"]')).toHaveCount(2);
  await expect(seat(0).locator('[data-sprite="heart"]')).toHaveCount(3);
  await expect(seat(0).locator('[data-sprite="coin"]')).toBeVisible();
  const champ = tv.getByTestId('wb-bomb').locator('.avatar');
  await expect(champ).toHaveAttribute('data-avatar', look(CAST[0]!.avatar));
  await expect(champ).toHaveAccessibleName('Ann');
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 10_000 });
});

/** The widest names a phone can send, and short ones beside them. */
const CROWD = ['WWWWWWWWWWWW', 'Maximiliano1', 'Christopher2', 'Bartholomew3', 'Al', 'Bea', 'Cy', 'Dee'];
/** A 16:9 TV and a 4:3 one. */
const SCREENS = [
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
];

test('a full room with long names and a long word fits the TV, and the blast never shows the page behind it', async ({ browser }) => {
  test.setTimeout(120_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of CROWD) phones.push(await openPhone(browser, joinUrl, name));
  await expect(phones.at(-1)!.locator('.me')).toBeVisible();
  await chooseGame(phones[0]!, 'Word Bomb');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('wb-player')).toHaveCount(CROWD.length, { timeout: 10_000 });

  const call = tv.getByTestId('wb-call');
  const holder = CROWD.indexOf(await tv.locator('[data-pose="turn"] .wb__name').innerText());
  expect(CROWD[holder]).toBe(await call.locator('b').innerText());
  // How far the letters of a line run past the box that holds them.
  const spill = (line: ReturnType<Page['locator']>) =>
    line.evaluate((el) => {
      const letters = document.createRange();
      letters.selectNodeContents(el);
      const [box, text] = [el.getBoundingClientRect(), letters.getBoundingClientRect()];
      return Math.round(Math.max(box.left - text.left, text.right - box.right, 0));
    });

  const field = phones[holder]!.getByTestId('controller-field');
  // The asked letters light up inside the word, on the same row as the rest of it.
  const prompt = (await tv.getByTestId('wb-prompt').innerText()).toLowerCase();
  await field.fill(`was${prompt}was`);
  await expect(tv.getByTestId('wb-typing')).toHaveText(`was${prompt}was`);
  const rows = await tv.getByTestId('wb-typing').evaluate((el) => {
    const letters = document.createRange();
    letters.selectNodeContents(el);
    return Math.round(letters.getBoundingClientRect().height / el.querySelector('mark')!.getBoundingClientRect().height);
  });
  expect(rows).toBe(1);
  await field.fill('w'.repeat(30));
  await expect(tv.getByTestId('wb-typing')).toHaveText('w'.repeat(30));
  for (const screen of SCREENS) {
    await tv.setViewportSize(screen);
    const at = `${screen.width}x${screen.height}`;
    await expectApart(call, tv.locator('.wb__title'));
    // The fuse burns beside the call, not across it, and stays on the screen.
    await expectApart(call, tv.getByTestId('wb-fuse'));
    expect((await tv.getByTestId('wb-fuse').boundingBox())!.y, at).toBeGreaterThanOrEqual(0);
    // Every name is whole: under each player and in the call.
    await expect.poll(() => spill(call.locator('.wb__who')), at).toBe(0);
    for (const name of await tv.locator('.wb__name').all()) await expect.poll(() => spill(name), `${at} ${await name.innerText()}`).toBe(0);
    await expect.poll(() => spill(tv.getByTestId('wb-typing')), at).toBe(0);
    // Whoever holds the bomb stands taller, without touching the players beside them.
    const chars = await tv.locator('.wb__char').all();
    for (let i = 1; i < chars.length; i++) await expectApart(chars[i - 1]!, chars[i]!);
  }

  // The word is not one: it stays on the TV crossed out beside what was wrong, whole on the narrow screen too.
  await field.press('Enter');
  await expect(tv.locator('.wb__reject')).toBeVisible();
  await expect.poll(() => spill(tv.getByTestId('wb-typing'))).toBe(0);

  // Nobody sends a word: the bomb goes off, and the shaking scene still covers the whole screen.
  const bare = await tv.evaluate(async () => {
    const scene = document.querySelector<HTMLElement>('.wb')!;
    while (scene.dataset.phase !== 'boom') await new Promise(requestAnimationFrame);
    let worst = 0;
    for (const until = performance.now() + 600; performance.now() < until; ) {
      const box = scene.getBoundingClientRect();
      worst = Math.max(worst, box.left, box.top, innerWidth - box.right, innerHeight - box.bottom);
      await new Promise(requestAnimationFrame);
    }
    return worst;
  });
  expect(bare).toBeLessThanOrEqual(0);
});
