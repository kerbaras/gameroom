import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { countUp } from './logic';

const tap = (value: number) => ({ control: 'tap', value, at: 0 });

describe('Count Up', () => {
  it('counts taps after the ready countdown and ends with the totals', () => {
    const game = playGame(countUp, ['Ann', 'Bob'], (g) => {
      g.input(0, tap(5)); // too early: still counting down
      expect(g.pad(0).made).toEqual({});

      g.advance(3_000);
      g.input(0, tap(3));
      g.input(1, tap(2));
      g.input(1, tap(2));
      expect(g.tv().taps).toEqual({ p1: 3, p2: 4 });
      expect(g.pad(0).made).toEqual({ tap: 3 });
      expect(g.scores).toBeNull();

      g.advance(15_000);
    });
    expect(game.scores).toEqual({ p1: 3, p2: 4 });
  });

  it('drops input that fails the schema', () => {
    playGame(countUp, 2, (g) => {
      g.advance(3_000);
      g.rawInput(0, tap(9_999));
      g.rawInput(0, { ...tap(1), value: 'many' });
      g.rawInput(0, null);
      expect(g.pad(0).made).toEqual({});
    });
  });

  it('keeps going when a player leaves', () => {
    const game = playGame(countUp, 3, (g) => {
      g.advance(3_000);
      g.input(0, tap(1));
      g.leave(1);
      g.input(1, tap(4));
      g.advance(15_000);
    });
    expect(game.scores).toEqual({ p1: 1, p3: 0 });
  });
});
