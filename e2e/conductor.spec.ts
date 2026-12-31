import { expect, type Page } from '@playwright/test';
import { SONGS } from '@tapup/games/conductor/song';
import { buttonCount, chooseGame, gesture, openPhone, openTv, test } from './harness';

/** A thumb that watches the TV and touches its phone on the frame each note in its lane reaches the line there. */
async function playAlong(tv: Page, phone: Page, slot: number) {
  const thumb = `thumb${slot}`;
  await tv.exposeFunction(thumb, () =>
    phone.evaluate(() => {
      const pad = document.querySelector('[data-testid="gesture"]');
      const init = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 195, clientY: 400 };
      pad?.dispatchEvent(new PointerEvent('pointerdown', init));
      pad?.dispatchEvent(new PointerEvent('pointerup', init));
    }),
  );
  await tv.evaluate(
    ({ thumb, slot }) => {
      const tapped = new WeakSet<Element>();
      requestAnimationFrame(function frame() {
        for (const note of document.querySelectorAll<HTMLElement>(`[data-testid="seat-${slot}"] .cnd-note`)) {
          if (tapped.has(note) || parseFloat(note.style.top) < 99.5) continue;
          tapped.add(note);
          void (window as unknown as Record<string, () => Promise<void>>)[thumb]!();
        }
        requestAnimationFrame(frame);
      });
    },
    { thumb, slot },
  );
}

test('Conductor: a player who taps on every cue outscores one who never taps, through to the results', async ({ browser }) => {
  test.setTimeout(150_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expect(tv.getByTestId('seat')).toHaveCount(2);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'Conductor');
  await gesture(ann.getByTestId('gesture'));

  // Each musician is the character that player built.
  await expect(tv.locator('.cnd-seat')).toHaveCount(2);
  for (const [i, look] of looks.entries()) await expect(tv.locator('.cnd-seat').nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  // The phone is one tap surface with its instrument on it: no lane, eyes stay on the TV.
  for (const phone of [ann, bob]) {
    expect(await buttonCount(phone)).toBeLessThanOrEqual(2);
    await expect(phone.locator('.cnd-pad__instrument')).toBeVisible();
    await expect(phone.locator('.cnd-note')).toHaveCount(0);
  }

  await expect(ann.locator('.cnd-pad__cue')).toBeVisible();

  await playAlong(tv, ann, 0);

  // Cues fall on the TV only, Ann's taps land, and her phone answers each with a flash.
  await expect(tv.locator('.cnd-note').first()).toBeVisible({ timeout: 10_000 });
  await expect(tv.getByTestId('seat-0').locator('.cnd-seat__call')).toHaveAttribute('data-grade', /[pg]/, { timeout: 15_000 });
  await expect(ann.locator('.cnd-pad__flash')).toHaveAttribute('data-grade', /[pgo]/);
  // Each phone names its own instrument.
  const roles = await Promise.all([ann, bob].map((phone) => phone.locator('.cnd-pad').getAttribute('aria-label')));
  expect(roles[0]).toBeTruthy();
  expect(roles[0]).not.toBe(roles[1]);
  await expect(tv.getByTestId('seat-0')).toContainText('in a row', { timeout: 20_000 });
  await expect(tv.locator('.cnd__headline')).toContainText('solo', { timeout: 30_000 });

  await expect(tv.locator('.cnd[data-phase="encore"]')).toBeVisible({ timeout: 100_000 });
  const scores = await tv.locator('.cnd-seat__name small').allInnerTexts();
  expect(parseInt(scores[0]!)).toBeGreaterThanOrEqual(85);
  expect(scores[1]).toBe('0%');

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 15_000 });
  await expect(tv.getByTestId('result').first()).toContainText('Ann');
});

/** The widest name the join form allows. */
const LONG_NAME = 'WWWWWWWWWWWW';

for (const names of [
  [LONG_NAME, 'Guadalupe_99', 'Bo', 'Christopher'],
  [LONG_NAME, 'Guadalupe_99', 'Bo', 'Christopher', 'Ann', 'Zed', 'Dmitri', 'Max'],
]) {
  test(`Conductor: ${names.length} players with the widest name keep the top bar and the seat tags on the TV`, async ({ browser }) => {
    test.setTimeout(60_000);
    const { tv, joinUrl } = await openTv(browser);
    const phones = [];
    for (const name of names) {
      phones.push(await openPhone(browser, joinUrl, name));
      await expect(tv.getByTestId('seat')).toHaveCount(phones.length);
    }
    await chooseGame(phones[0]!, 'Conductor');
    await gesture(phones[0]!.getByTestId('gesture'));

    // The first solo is the first player's: the longest headline the game shows.
    const headline = tv.locator('.cnd__headline', { hasText: LONG_NAME });
    await expect(headline).toBeVisible({ timeout: 30_000 });
    await headline.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    // The song is drawn at random, so lay the bar out with each one in turn.
    for (const { name } of SONGS) {
      await tv.locator('.cnd__song').evaluate((el, song) => (el.lastChild!.textContent = song), name);
      const [song, title, crowd] = await tv.locator('.cnd__top > *').evaluateAll((els) =>
        els.map((el) => {
          const { left, right, top, bottom } = el.getBoundingClientRect();
          return { left, right, top, bottom };
        }),
      );
      const bar = (await tv.locator('.cnd__top').boundingBox())!;
      expect(song!.right, name).toBeLessThanOrEqual(title!.left);
      expect(title!.right, name).toBeLessThanOrEqual(crowd!.left);
      // The crowd keeps the same margin from the edge of the TV as the song.
      expect(crowd!.right, name).toBeLessThanOrEqual(1280 - song!.left);
      expect(title!.top, name).toBeGreaterThanOrEqual(bar.y);
      expect(title!.bottom, name).toBeLessThanOrEqual(bar.y + bar.height);
    }

    // A tag stays inside its seat, shows its instrument whole, and a name too wide for it ends in an ellipsis.
    const tags = await tv.locator('.cnd-seat__name').evaluateAll((els) =>
      els.map((el) => {
        const name = el.querySelector('span')!;
        const instrument = el.querySelector('small')!;
        return {
          name: name.textContent,
          cut: name.scrollWidth > name.clientWidth,
          ellipsis: getComputedStyle(name).textOverflow === 'ellipsis',
          instrumentCut: instrument.scrollWidth > instrument.clientWidth || el.scrollWidth > el.clientWidth,
          width: el.getBoundingClientRect().width,
          seat: el.parentElement!.getBoundingClientRect().width,
        };
      }),
    );
    expect(tags.map((tag) => tag.name)).toEqual(names);
    for (const tag of tags) {
      expect(tag.width, tag.name!).toBeLessThanOrEqual(tag.seat);
      expect(tag.instrumentCut, tag.name!).toBe(false);
      expect(tag.ellipsis, tag.name!).toBe(true);
      // Only the widest name is ever shortened.
      expect(tag.cut, tag.name!).toBe(tag.name === LONG_NAME);
    }
  });
}

const BAND = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 1, color: 3, outfit: 2, accessory: 3 } },
  { name: 'Cleo', avatar: { animal: 3, color: 2, outfit: 4, accessory: 2 } },
  { name: 'Dee', avatar: { animal: 4, color: 5, outfit: 3, accessory: 4 } },
];

for (const [swipesUp, level, stage] of [[0, 'open-mic', 'dusk'], [1, 'headliner', 'headline'], [2, 'lights-out', 'dark']] as const) {
  test(`Conductor: ${level} is played from the level the host picked, with the same tap`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { tv, joinUrl } = await openTv(browser);
    const shot = async (name: string) => {
      if (process.env.LEVEL_SHOTS) await tv.screenshot({ path: `${process.env.LEVEL_SHOTS}/conductor-${level}-${name}.png` });
    };
    const phones: Page[] = [];
    for (const { name, avatar } of BAND) {
      phones.push(await openPhone(browser, joinUrl, name, undefined, false, async (phone) => {
        await phone.addInitScript((look) => localStorage.setItem('gameroom.avatar', JSON.stringify(look)), avatar);
      }));
    }
    const host = phones[0]!.getByTestId('gesture');
    await chooseGame(phones[0]!, 'Conductor');
    for (let i = 0; i < swipesUp; i++) await gesture(host, 'up');
    await gesture(host);

    const stageNow = tv.locator('.cnd');
    await expect(stageNow).toHaveAttribute('data-stage', stage);
    // Everybody plays but Bob, who has lost his phone.
    for (const slot of [0, 2, 3]) await playAlong(tv, phones[slot]!, slot);

    await expect(tv.locator('.cnd-note').first()).toBeAttached({ timeout: 10_000 });
    // Only the dark stage hides a cue that is still to come.
    const hidden = () => tv.locator('.cnd-note:not([data-late])').evaluateAll((notes) => notes.filter((note) => getComputedStyle(note).opacity === '0').length);
    if (stage === 'dark') await expect.poll(hidden, { timeout: 10_000 }).toBeGreaterThan(0);
    else expect(await hidden()).toBe(0);
    for (const phone of phones) await expect(phone.locator('.cnd-pad__instrument')).toBeVisible();

    await tv.waitForTimeout(5_000);
    await shot('warmup');
    await expect(stageNow).toHaveAttribute('data-section', 'solo', { timeout: 20_000 });
    await tv.waitForTimeout(1_500);
    await shot('solo');
    await expect(stageNow).toHaveAttribute('data-section', 'chorus', { timeout: 60_000 });
    await tv.waitForTimeout(2_500);
    await shot('chorus');
    if (stage !== 'dark') expect(await hidden()).toBe(0);

    await expect(stageNow).toHaveAttribute('data-phase', 'encore', { timeout: 100_000 });
    const scores = (await tv.locator('.cnd-seat__name small').allInnerTexts()).map((text) => parseInt(text));
    for (const slot of [0, 2, 3]) expect(scores[slot], BAND[slot]!.name).toBeGreaterThanOrEqual(80);
    expect(scores[1]).toBe(0);
    await tv.waitForTimeout(1_000);
    await shot('encore');
    await expect(tv.getByTestId('results')).toBeVisible({ timeout: 15_000 });
    await expect(tv.getByTestId('result').last()).toContainText('Bob');
  });
}
