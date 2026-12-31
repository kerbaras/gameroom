import { expect, type Page } from '@playwright/test';
import type { SwipeDir } from '@tapup/engine';
import { step } from '@tapup/games/memory-match/logic';
import { PHONE, buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 1, color: 3, outfit: 2, accessory: 3 } },
  { name: 'Cleo', avatar: { animal: 3, color: 2, outfit: 4, accessory: 2 } },
];
const DIRS: SwipeDir[] = ['left', 'right', 'up', 'down'];
const look = (name: string) => Object.values(CAST.find((player) => player.name === name)!.avatar).join('.');

/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' });
};

/** The boards the host picks from, and what three players are dealt on each. */
const BOARDS = [
  { level: 'Classic', rows: 4, total: 16, twins: 0 },
  { level: 'Big Board', rows: 5, total: 30, twins: 0 },
  { level: 'Look-alikes', rows: 4, total: 16, twins: 8 },
];

for (const [ups, { level, rows, total, twins }] of BOARDS.entries()) {
  test(`${level}: each player is the avatar they built: in turn, on the scores and on the pairs they find, through to the results`, async ({ browser }) => {
    test.setTimeout(300_000);
    const { tv, joinUrl } = await openTv(browser);
    const phones: Page[] = [];
    for (const { name, avatar } of CAST) {
      const context = await browser.newContext(PHONE);
      await context.addInitScript((built) => localStorage.setItem('gameroom.avatar', JSON.stringify(built)), avatar);
      const phone = await context.newPage();
      await phone.goto(joinUrl);
      await phone.getByLabel('Your name').fill(name);
      await phone.getByRole('button', { name: 'Join' }).tap();
      await expect(phone.locator('.me')).toBeVisible();
      phones.push(phone);
    }
    await chooseGame(phones[0]!, 'Memory Match');
    await expect(tv.locator('.home__tile--focus [data-testid="home-level"]')).toHaveText(BOARDS.map((board) => board.level));
    for (let i = 0; i < ups; i++) await gesture(phones[0]!.getByTestId('gesture'), 'up');
    await expect(tv.locator('.home__tile--focus [data-testid="home-level"][aria-current="true"]')).toHaveText(level);
    await shot(tv, `${ups + 1}-picked`);
    // The phone is the same on every board: no words or buttons of the level's own.
    await expect(phones[0]!.locator('body')).not.toContainText(level);
    await gesture(phones[0]!.getByTestId('gesture'));
    await expect(tv.getByTestId('launch-level')).toHaveText(level);

    const scores = tv.getByTestId('mm-score');
    await expect(scores).toHaveCount(CAST.length);
    for (const [i, { name }] of CAST.entries()) {
      await expect(scores.nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look(name));
      await expect(scores.nth(i).locator('.avatar')).toHaveAccessibleName(name);
    }

    const cards = tv.locator('.mm-card');
    await expect(cards).toHaveCount(total);
    // Every card lies whole on the screen, in the board's rows.
    const boxes = await cards.evaluateAll((all) => all.map((card) => card.getBoundingClientRect().toJSON() as DOMRect));
    expect(new Set(await cards.evaluateAll((all) => all.map((card) => (card as HTMLElement).offsetTop))).size).toBe(rows);
    const screen = tv.viewportSize()!;
    for (const box of boxes) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(screen.height);
      expect(box.right).toBeLessThan(await tv.locator('.mm__side').evaluate((side) => side.getBoundingClientRect().left));
    }
    await shot(tv, `${ups + 1}-dealt`);
    /** The face of every card that has been seen, by its place on the table. */
    const seen = new Map<number, string>();

    /** Swipes the phone in turn until the TV's cursor is on a card, the way a player does, and flips it. */
    const flip = async (phone: Page, card: number) => {
      const board = phone.getByTestId('gesture');
      const open = await cards.evaluateAll((all) => all.map((c) => !c.classList.contains('mm-card--up')));
      let at = await cards.evaluateAll((all) => all.findIndex((c) => c.classList.contains('mm-card--cursor')));
      // The shortest run of swipes from the cursor to the card.
      const routes = new Map<number, SwipeDir[]>([[at, []]]);
      for (const [from, route] of routes) {
        for (const dir of DIRS) {
          const to = step(open, from, dir, rows);
          if (!routes.has(to)) routes.set(to, [...route, dir]);
        }
      }
      for (const dir of routes.get(card)!) {
        await gesture(board, dir);
        at = step(open, at, dir, rows);
        await expect(cards.nth(at)).toContainClass('mm-card--cursor');
      }
      await gesture(board);
      await expect(cards.nth(card)).toContainClass('mm-card--up');
      seen.set(card, (await cards.nth(card).locator('.mm-card__sprite').getAttribute('data-face'))!);
    };

    let shots = 0;
    for (let turn = 0; turn < total * 2; turn++) {
      await expect(tv.locator('.mm__board--miss')).toHaveCount(0, { timeout: 10_000 });
      if (await tv.getByText('All pairs found!').count()) break;
      const name = (await tv.locator('.mm__status b').innerText()).trim();
      const phone = phones[CAST.findIndex((player) => player.name === name)]!;
      await expect(phone.getByText('Your turn')).toBeVisible();
      // The phone shows no table and no buttons of the game's own: the host has End game, the others nothing.
      await expect(phone.getByTestId('gesture')).toHaveCount(1);
      expect(await buttonCount(phone)).toBe(phone === phones[0] ? 1 : 0);

      // The player in turn stands in the turn panel and at the card their phone points at.
      await expect(tv.locator('.mm__turn .avatar')).toHaveAttribute('data-avatar', look(name));
      await expect(tv.locator('.mm__pointer .avatar')).toHaveAttribute('data-avatar', look(name));

      const won = await cards.evaluateAll((all) => all.map((card) => card.classList.contains('mm-card--won')));
      const open = [...won.keys()].filter((i) => !won[i]);
      const twin = (i: number) => open.find((j) => j !== i && seen.get(j) === seen.get(i));
      const first = open.find((i) => seen.has(i) && twin(i) !== undefined) ?? open.find((i) => !seen.has(i))!;
      await flip(phone, first);
      const second = twin(first) ?? open.find((i) => i !== first && !seen.has(i)) ?? open.find((i) => i !== first)!;
      await flip(phone, second);

      if (seen.get(first) !== seen.get(second) && shots < 3) await shot(tv, `${ups + 1}-miss-${++shots}`);
      if (seen.get(first) === seen.get(second)) {
        // Whoever found the pair stands on both of its cards.
        for (const card of [first, second]) {
          await expect(cards.nth(card).locator('.mm-card__owner')).toHaveAttribute('data-avatar', look(name));
        }
      }
    }

    await expect(tv.getByTestId('mm-status')).toHaveText('All pairs found!');
    await expect(tv.locator('.mm-card__owner')).toHaveCount(total);
    // A board of look-alikes is half creatures and half their twins, and each pair found is two cards of one colouring.
    await expect(tv.locator('.mm-card__sprite[data-face$=" twin"]')).toHaveCount(twins);
    expect(new Set(seen.values()).size).toBe(total / 2);
    await shot(tv, `${ups + 1}-found`);
    await expect(tv.locator('.mm__winners .avatar').first()).toBeVisible();
    await expect(tv.getByTestId('results')).toBeVisible({ timeout: 10_000 });
  });
}

test('Memory Match with a full room: the scores and the turn card show every name whole', async ({ browser }) => {
  test.setTimeout(90_000);
  // Long names, and twelve of the widest letters: the longest name the join form takes.
  const names = ['Maximiliano', 'Guillermina', 'WWWWWWWWWWWW', 'Christopher', 'Bartholomew', 'Ana Sofia', 'Bob', 'Q'];
  const { tv, joinUrl } = await openTv(browser);
  const first = await openPhone(browser, joinUrl, names[0]!, undefined, true);
  for (const name of names.slice(1)) await openPhone(browser, joinUrl, name, undefined, true);
  await expectSeats(tv, names);
  await chooseGame(first, 'Memory Match');
  await gesture(first.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'memory-match');

  const shown = tv.locator('.mm__name');
  await expect(shown).toHaveText(names);
  const cut = await shown.evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth || el.clientWidth === 0).map((el) => el.textContent));
  expect(cut).toEqual([]);
  // The turn card passes from player to player as turns time out: its name fits whoever holds it.
  const turn = tv.locator('[data-testid="mm-status"] b');
  await expect(turn).toBeVisible();
  expect(await turn.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth > 0)).toBe(true);
});
