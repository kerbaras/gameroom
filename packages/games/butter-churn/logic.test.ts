import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { butterChurn, CHURN_MS, MAX_BATCH } from './logic';

describe('Butter Churn', () => {
  it('ignores churning before the start', () => {
    playGame(butterChurn, 2, (g) => {
      g.input(0, { grams: 5 });
      expect(g.pad(0).grams).toBe(0);
      g.advance(3_000);
      g.input(0, { grams: 5 });
      expect(g.pad(0).grams).toBe(5);
      expect(g.pad(1).best).toBe(5);
    });
  });

  it('gives the win to whoever made the most butter', () => {
    const game = playGame(butterChurn, ['Ann', 'Bob', 'Cy'], (g) => {
      g.advance(3_000);
      for (let s = 0; s < 20; s++) {
        g.advance(1_000);
        g.input(0, { grams: 10 });
        g.input(1, { grams: 25 });
      }
      expect(g.tv().butter).toEqual({ p1: 200, p2: 500, p3: 0 });
      expect(g.scores).toBeNull();
      g.advance(1_500);
    });
    expect(game.scores).toEqual({ p1: 200, p2: 500, p3: 0 });
  });

  it('counts a batch that a slow link delivers just after the bell, and none after the weighing', () => {
    const game = playGame(butterChurn, 2, (g) => {
      g.advance(3_000 + CHURN_MS);
      g.input(0, { grams: 30 });
      g.advance(1_000);
      g.input(0, { grams: 30 });
      expect(g.tv().butter.p1).toBe(60);
      g.advance(500);
      g.input(0, { grams: 30 });
    });
    expect(game.scores).toEqual({ p1: 60, p2: 0 });
  });

  it('does not count more than a phone can be shaken', () => {
    playGame(butterChurn, 2, (g) => {
      g.advance(3_000 + 1_000);
      for (let i = 0; i < 10; i++) g.input(0, { grams: MAX_BATCH });
      expect(g.tv().butter.p1).toBe(34 + MAX_BATCH);
      // The allowance stops growing at the bell, however late the batches come.
      g.advance(CHURN_MS);
      for (let i = 0; i < 20; i++) g.input(0, { grams: MAX_BATCH });
      expect(g.tv().butter.p1).toBe(20 * 34 + MAX_BATCH);
    });
  });

  it('drops input that is not a whole batch of grams', () => {
    playGame(butterChurn, 2, (g) => {
      g.advance(4_000);
      for (const bad of [{ grams: 0 }, { grams: 2.5 }, { grams: MAX_BATCH + 1 }, { grams: '9' }, {}]) g.rawInput(0, bad);
      expect(g.tv().butter.p1).toBe(0);
    });
  });

  it('carries on without a player who left', () => {
    const game = playGame(butterChurn, 3, (g) => {
      g.advance(4_000);
      g.input(0, { grams: 8 });
      g.input(1, { grams: 12 });
      g.leave(1);
      expect(g.tv().butter).toEqual({ p1: 8, p3: 0 });
      g.input(1, { grams: 12 });
      expect(g.tv().butter).toEqual({ p1: 8, p3: 0 });
      g.advance(CHURN_MS + 1_500);
    });
    expect(game.scores).toEqual({ p1: 8, p3: 0 });
  });
});
