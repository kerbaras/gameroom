import { expect, test, vi } from 'vitest';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame } from '@tapup/engine/testing';
import { WORDS } from './words';

test('a game resumed on a server that never dealt one still knows its words', async () => {
  const before = await import('./logic');
  const dealt = playGame(before.wordBomb, 2, () => {});
  const { prompt } = dealt.tv();
  const saved = structuredClone(dealt.save()!);

  // A server that restarted has a fresh module: nothing was dealt there, so nothing has loaded the dictionary.
  vi.resetModules();
  const { wordBomb } = await import('./logic');
  type Tv = ReturnType<typeof wordBomb.tvView>;
  const game = playGame<unknown, ControlInput, Tv, PhoneView>(wordBomb, saved, () => {});
  const text = [...WORDS].find((word) => word.includes(prompt))!;
  const send = () => game.input(0, { control: 'word', value: { text, done: true }, at: game.now(), turn: dealt.pad(0).turn });

  send();
  expect(game.tv().reject).toMatchObject({ reason: 'again' });
  await vi.dynamicImportSettled();
  send();
  expect(game.tv().players[0]).toMatchObject({ words: 1 });
});
