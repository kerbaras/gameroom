import { expect, type Page } from '@playwright/test';
import { chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

/** Saves what the TV shows under `EVIDENCE`, when that names a folder. */
const shot = async (tv: Page, name: string) => {
  if (process.env.EVIDENCE) await tv.screenshot({ path: `${process.env.EVIDENCE}/${name}.png` });
};

test('Boardwalk Bowl: a frame is not held for a phone that is gone', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  await chooseGame(ann, 'Boardwalk Bowl');
  await gesture(ann.getByTestId('gesture'));
  await expect(ann.getByText('Hold, swing, let go!')).toBeVisible({ timeout: 10_000 });

  // Bob's phone goes, and Ann bowls a strike: her frame is over.
  await bob.context().close();
  const pad = ann.getByTestId('gesture');
  const touch = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 195, clientY: 500 };
  await pad.dispatchEvent('pointerdown', touch);
  await ann.evaluate(async () => {
    for (let i = 0; i < 12; i++) {
      window.dispatchEvent(Object.assign(new Event('devicemotion'), { rotationRate: { alpha: 480, beta: 12, gamma: 0 } }));
      await new Promise((done) => setTimeout(done, 16));
    }
  });
  await pad.dispatchEvent('pointerup', touch);
  await expect(tv.getByTestId('bwl-lane').first().getByText('Strike!')).toBeVisible({ timeout: 8_000 });

  // The frame has 35 s on its clock; the next one starts well before that.
  await tv.waitForTimeout(8_000);
  await shot(tv, 'boardwalk-bowl');
  await expect(tv.getByText('Frame 2 of 5')).toBeVisible({ timeout: 2_000 });
});

test('Word Bomb: the bomb moves on from a holder whose phone is gone, who keeps their lives', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones = new Map<string, Page>();
  for (const name of ['Ann', 'Bob', 'Cleo']) phones.set(name, await openPhone(browser, joinUrl, name));
  await expectSeats(tv, ['Ann', 'Bob', 'Cleo']);
  await chooseGame(phones.get('Ann')!, 'Word Bomb');
  await gesture(phones.get('Ann')!.getByTestId('gesture'));

  const turn = tv.locator('[data-testid="wb-player"][data-pose="turn"] .wb__name');
  await expect(turn).toHaveCount(1, { timeout: 10_000 });
  const gone = await turn.innerText();
  await phones.get(gone)!.context().close();

  // The first fuse is 15 s; the bomb leaves a phone that is gone well before that, and takes no life.
  await tv.waitForTimeout(6_000);
  await shot(tv, 'word-bomb');
  await expect(turn).not.toHaveText(gone, { timeout: 2_000 });
  await expect(tv.getByTestId('wb-player').filter({ hasText: gone }).getByLabel('3 of 3 lives')).toBeVisible();
});
