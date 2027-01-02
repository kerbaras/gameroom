import { expect, type Page } from '@playwright/test';
import { chooseGame, gesture, openPhone, openTv, test } from './harness';

// Long names, and twelve of the widest letters: the longest name the join form takes.
const NAMES = ['Guadalupe_99', 'Christopher', 'Maximilian12', 'WWWWWWWWWWWW', 'Ann', 'Bartholomew', 'Bob', 'Guillermina'];
const GAMES = [
  ['Paper Planes', 'paper-planes', 'pln-name'],
  ['Jetski Dash', 'jetski-dash', 'jd-name'],
  ['Star Scoop', 'star-scoop', 'ss-name'],
  ['Bumper Buddies', 'bumper-buddies', 'bump-name'],
  ['Star Crew', 'star-crew', 'sc-name'],
  ['Go Go Freeze', 'go-go-freeze', 'ggf-name'],
] as const;

for (const [title, id, testId] of GAMES) {
  for (const count of [4, 8]) {
    test(`${title} with ${count} long names: the TV shows every name whole`, async ({ browser }) => {
      test.setTimeout(90_000);
      const names = NAMES.slice(0, count);
      const { tv, joinUrl } = await openTv(browser);
      const phones: Page[] = [];
      for (const name of names) phones.push(await openPhone(browser, joinUrl, name, undefined, true));
      await expect(tv.getByTestId('seat')).toHaveCount(count);
      await chooseGame(phones[0]!, title);
      await gesture(phones[0]!.getByTestId('gesture'));
      await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', id);

      const shown = tv.getByTestId(testId);
      await expect(shown).toHaveCount(count);
      expect((await shown.allTextContents()).sort()).toEqual([...names].sort());
      for (const width of [1280, 1920]) {
        await tv.setViewportSize({ width, height: (width * 9) / 16 });
        // Not cut, and inside the screen.
        await expect
          .poll(() =>
            shown.evaluateAll((els) =>
              els
                .filter((el) => el.scrollWidth > el.clientWidth || el.clientWidth === 0 || el.getBoundingClientRect().left < 0 || el.getBoundingClientRect().right > innerWidth)
                .map((el) => el.textContent),
            ),
          )
          .toEqual([]);
      }
    });
  }
}
