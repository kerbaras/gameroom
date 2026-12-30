import { describe, expect, it } from 'vitest';
import { MAX_BATCH } from '@tapup/engine';
import { playGame } from '@tapup/engine/testing';
import { BOTTLE_FIZZ, fizzShake, popsOf, pressureOf, SHAKE_MS } from './logic';

const shake = (value: number) => ({ control: 'shake', value, at: 0 });

describe('Fizz Shake', () => {
  it('ignores shaking before the start', () => {
    playGame(fizzShake, 2, (g) => {
      g.input(0, shake(5));
      expect(g.pad(0).made).toEqual({});
      g.advance(3_000);
      g.input(0, shake(5));
      expect(g.pad(0).made).toEqual({ shake: 5 });
      expect(g.tv().fizz).toEqual({ p1: 5, p2: 0 });
    });
  });

  it('pops a bottle each time it is full and starts the next one with what is left over', () => {
    expect(popsOf(BOTTLE_FIZZ - 1)).toBe(0);
    expect(popsOf(BOTTLE_FIZZ)).toBe(1);
    expect(pressureOf(BOTTLE_FIZZ)).toBe(0);
    expect(popsOf(BOTTLE_FIZZ * 2 + 10)).toBe(2);
    expect(pressureOf(BOTTLE_FIZZ * 2 + 10)).toBe(10 / BOTTLE_FIZZ);
  });

  it('scores bottles popped, not fizz: a bottle that is nearly full counts for nothing', () => {
    const game = playGame(fizzShake, ['Ann', 'Bob', 'Cy'], (g) => {
      g.advance(3_000);
      for (let s = 0; s < 10; s++) {
        g.advance(1_000);
        g.input(0, shake(12)); // 120: three bottles
        g.input(1, shake(20)); // 200: five bottles
      }
      g.input(2, shake(BOTTLE_FIZZ - 1));
      expect(g.scores).toBeNull();
      g.advance(SHAKE_MS);
    });
    expect(game.scores).toEqual({ p1: 3, p2: 5, p3: 0 });
  });

  it('counts a batch that a slow link delivers just after the bell, and none after the count', () => {
    const game = playGame(fizzShake, 2, (g) => {
      g.advance(3_000 + SHAKE_MS);
      g.input(0, shake(30));
      g.advance(1_000);
      g.input(0, shake(30));
      expect(g.tv().fizz.p1).toBe(60);
      g.advance(500);
      g.input(0, shake(30));
    });
    expect(game.scores).toEqual({ p1: 1, p2: 0 });
  });

  it('does not count more fizz than a phone could have shaken up', () => {
    playGame(fizzShake, 2, (g) => {
      g.advance(3_000);
      for (let i = 0; i < 20; i++) g.input(0, shake(MAX_BATCH.shake));
      expect(g.tv().fizz.p1).toBe(MAX_BATCH.shake);
      g.rawInput(0, shake(MAX_BATCH.shake + 1));
      g.rawInput(0, shake(0.5));
      expect(g.tv().fizz.p1).toBe(MAX_BATCH.shake);
    });
  });

  it('carries on when a player leaves', () => {
    const game = playGame(fizzShake, 3, (g) => {
      g.advance(4_000);
      g.input(0, shake(BOTTLE_FIZZ));
      g.leave(1);
      expect(g.tv().fizz).toEqual({ p1: BOTTLE_FIZZ, p3: 0 });
      g.advance(SHAKE_MS + 5_000);
    });
    expect(game.scores).toEqual({ p1: 1, p3: 0 });
  });
});
