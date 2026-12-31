// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameUi } from '@tapup/engine/game-sdk';
import { fetchUi } from './games';

const BUILD = '/assets/index-AAA.js';
const ui = { Tv: () => null } as GameUi;
const gone = async (): Promise<GameUi> => {
  throw new TypeError('Failed to fetch dynamically imported module');
};

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
});
afterEach(() => vi.useRealTimers());

it('loads the page again once when a game fails twice on a site that answers', async () => {
  const reload = vi.fn();
  void fetchUi('count-up', gone, async () => BUILD, reload);
  await vi.advanceTimersByTimeAsync(900);
  expect(reload).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(reload).toHaveBeenCalledTimes(1);
});

it.each([
  ['refuses', async () => undefined],
  ['never answers', () => new Promise<undefined>(() => {})],
])('keeps the page while the site %s, and loads it again once the site is back', async (_, unreachable) => {
  let site: () => Promise<string | undefined> = unreachable;
  const reload = vi.fn();
  void fetchUi('count-up', gone, () => site(), reload);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(reload).not.toHaveBeenCalled();

  site = async () => BUILD;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(reload).toHaveBeenCalledTimes(1);
});

it('shows a game that arrives when the site is back, without loading the page again', async () => {
  let load = gone;
  const reload = vi.fn();
  const game = fetchUi('count-up', () => load(), async () => undefined, reload);
  await vi.advanceTimersByTimeAsync(10_000);
  load = async () => ui;
  await vi.advanceTimersByTimeAsync(5_000);
  expect(await game).toBe(ui);
  expect(reload).not.toHaveBeenCalled();
});
