import { describe, expect, it } from 'vitest';
import { MAX_BATCH } from '@tapup/engine';
import { playGame } from '@tapup/engine/testing';
import { butterChurn, CHURN_MS } from './logic';

const churn = (value: number) => ({ control: 'churn', value, at: 0 });

describe('Butter Churn', () => {
  it('ignores churning before the start', () => {
    playGame(butterChurn, 2, (g) => {
      g.input(0, churn(5));
      expect(g.pad(0).made).toEqual({});
      g.advance(3_000);
      g.input(0, churn(5));
      expect(g.pad(0).made).toEqual({ churn: 5 });
      expect(g.tv().butter).toEqual({ p1: 5, p2: 0 });
    });
  });

  it('gives the win to whoever made the most butter', () => {
    const game = playGame(butterChurn, ['Ann', 'Bob', 'Cy'], (g) => {
      g.advance(3_000);
      for (let s = 0; s < 20; s++) {
        g.advance(1_000);
        g.input(0, churn(10));
        g.input(1, churn(25));
      }
      expect(g.tv().butter).toEqual({ p1: 200, p2: 500, p3: 0 });
      expect(g.scores).toBeNull();
      g.advance(3_000);
    });
    expect(game.scores).toEqual({ p1: 200, p2: 500, p3: 0 });
  });

  it('counts a batch that a slow link delivers just after the bell, and none once the winner shows', () => {
    const game = playGame(butterChurn, 2, (g) => {
      g.advance(3_000 + CHURN_MS);
      g.input(0, churn(30));
      g.advance(1_000);
      g.input(0, churn(30));
      expect(g.tv().butter.p1).toBe(60);
      g.advance(500);
      expect(g.now()).toBe(g.tv().weighedAt);
      g.input(0, churn(30));
      expect(g.tv().butter.p1).toBe(60);
      expect(g.scores).toBeNull();
      g.advance(5_000);
    });
    expect(game.scores).toEqual({ p1: 60, p2: 0 });
  });

  it('ends the round once there is nobody left to beat', () => {
    const game = playGame(butterChurn, 3, (g) => {
      g.advance(4_000);
      g.input(0, churn(8));
      g.leave(1);
      expect(g.tv().endsAt).toBeGreaterThan(g.now());
      g.leave(2);
      expect(g.tv().endsAt).toBe(g.now());
      // The butter is final: more of it changes nothing, not even while the last player cheers.
      g.input(0, churn(12));
      g.advance(g.tv().weighedAt - g.now());
      g.input(0, churn(12));
      expect(g.tv().butter).toEqual({ p1: 8 });
      g.advance(4_000);
    });
    expect(game.scores).toEqual({ p1: 8 });
  });

  it('does not count more than a phone can be shaken', () => {
    playGame(butterChurn, 2, (g) => {
      g.advance(3_000 + 1_000);
      for (let i = 0; i < 10; i++) g.input(0, churn(MAX_BATCH.shake));
      expect(g.tv().butter.p1).toBe(34 + MAX_BATCH.shake);
      // The allowance stops growing at the bell, however late the batches come.
      g.advance(CHURN_MS);
      for (let i = 0; i < 20; i++) g.input(0, churn(MAX_BATCH.shake));
      expect(g.tv().butter.p1).toBe(20 * 34 + MAX_BATCH.shake);
    });
  });

  it('drops input that is not a whole batch of grams', () => {
    playGame(butterChurn, 2, (g) => {
      g.advance(4_000);
      for (const bad of [churn(0), churn(2.5), churn(MAX_BATCH.shake + 1), { ...churn(1), value: '9' }, {}]) g.rawInput(0, bad);
      expect(g.tv().butter.p1).toBe(0);
    });
  });

  it('carries on without a player who left', () => {
    const game = playGame(butterChurn, 3, (g) => {
      g.advance(4_000);
      g.input(0, churn(8));
      g.input(1, churn(12));
      g.leave(1);
      expect(g.tv().butter).toEqual({ p1: 8, p3: 0 });
      g.input(1, churn(12));
      expect(g.tv().butter).toEqual({ p1: 8, p3: 0 });
      g.advance(CHURN_MS + 3_000);
    });
    expect(game.scores).toEqual({ p1: 8, p3: 0 });
  });
});
