import { expect, test } from '@playwright/test';
import { SONGS } from '../packages/games/conductor/song';
import { buttonCount, chooseGame, gesture, openPhone, openTv } from './harness';

test('Conductor: a player who taps on every cue outscores one who never taps, through to the results', async ({ browser }) => {
  test.setTimeout(150_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expect(tv.getByTestId('seat')).toHaveCount(2);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'Conductor');
  await gesture(ann.getByTestId('gesture'));

  // Each musician is the character that player built, and each has a different instrument.
  await expect(tv.locator('.cnd-seat')).toHaveCount(2);
  for (const [i, look] of looks.entries()) await expect(tv.locator('.cnd-seat').nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  const roles = await Promise.all([ann, bob].map((phone) => phone.getByTestId('conductor-pad').getAttribute('aria-label')));
  expect(roles[0]).not.toBe(roles[1]);
  // The phone is one tap surface with its instrument on it: no lane, nothing to read, eyes stay on the TV.
  for (const phone of [ann, bob]) {
    expect(await buttonCount(phone)).toBeLessThanOrEqual(2);
    await expect(phone.locator('.cnd-pad__instrument')).toBeVisible();
    await expect(phone.locator('.cnd-note')).toHaveCount(0);
    await expect(phone.getByTestId('conductor-pad')).toHaveText('');
  }
  await expect(ann.locator('.cnd-pad__cue')).toBeVisible();

  // Ann's thumb: she watches the TV and touches her phone on the frame each of her notes reaches the line there.
  await tv.exposeFunction('annTaps', () =>
    ann.evaluate(() => {
      const pad = document.querySelector('.cnd-pad')!;
      const init = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 195, clientY: 400 };
      pad.dispatchEvent(new PointerEvent('pointerdown', init));
      pad.dispatchEvent(new PointerEvent('pointerup', init));
    }),
  );
  await tv.evaluate(() => {
    const tapped = new WeakSet<Element>();
    requestAnimationFrame(function frame() {
      for (const note of document.querySelectorAll<HTMLElement>('[data-testid="seat-0"] .cnd-note')) {
        if (tapped.has(note) || parseFloat(note.style.top) < 99.5) continue;
        tapped.add(note);
        void (window as unknown as { annTaps: () => Promise<void> }).annTaps();
      }
      requestAnimationFrame(frame);
    });
  });

  // Cues fall on the TV only, Ann's taps land, and her phone answers each with a flash.
  await expect(tv.locator('.cnd-note').first()).toBeVisible({ timeout: 10_000 });
  await expect(tv.getByTestId('seat-0').locator('.cnd-seat__call')).toHaveAttribute('data-grade', /[pg]/, { timeout: 15_000 });
  await expect(ann.locator('.cnd-pad__flash')).toHaveAttribute('data-grade', /[pgo]/);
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
