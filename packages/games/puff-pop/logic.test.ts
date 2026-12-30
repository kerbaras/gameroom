import { describe, expect, it } from 'vitest';
import { MAX_BATCH, type ControlInput } from '@tapup/engine';
import { playGame } from '@tapup/engine/testing';
import { BLOW_MS, READY_MS, puff, puffPop, SMALLEST } from './logic';

const air = (value: number) => ({ control: 'blow', value, at: 0 });

/** Sends `total` as player `i` in whole batches. */
const blow = (g: { input(i: number, input: ControlInput): void }, i: number, total: number) => {
  for (let left = total; left > 0; left -= MAX_BATCH.blow) g.input(i, air(Math.min(left, MAX_BATCH.blow)));
};

describe('puff', () => {
  it('pops each balloon as it fills and keeps the breath left over', () => {
    const lungs = { popped: 0, air: 0, full: 0 };
    puff(lungs, 99, [100, 50, 80]);
    expect(lungs).toEqual({ popped: 0, air: 99, full: 0.99 });
    puff(lungs, 1, [100, 50, 80]);
    expect(lungs).toEqual({ popped: 1, air: 0, full: 0 });
    puff(lungs, 70, [100, 50, 80]);
    expect(lungs).toEqual({ popped: 2, air: 20, full: 0.25 });
  });
});

describe('Puff Pop', () => {
  it('ignores blowing before the start', () => {
    playGame(puffPop, 2, (g) => {
      g.input(0, air(20));
      expect(g.pad(0)).toMatchObject({ big: '0', fill: 0 });
      g.advance(READY_MS);
      g.input(0, air(18));
      expect(g.pad(0)).toMatchObject({ big: '0', fill: 18 / SMALLEST });
    });
  });

  it('gives everyone the same balloons and the win to whoever pops the most', () => {
    const game = playGame(puffPop, ['Ann', 'Bob', 'Cy', 'Dee'], (g) => {
      g.advance(READY_MS);
      for (let s = 0; s < 10; s++) {
        g.advance(1_000);
        blow(g, 0, 60);
        blow(g, 1, 25);
        blow(g, 3, 60);
      }
      const { p1, p2, p3, p4 } = g.tv().balloons;
      expect(p4).toEqual(p1);
      expect(p1!.popped).toBeGreaterThan(p2!.popped);
      expect(p3).toEqual({ popped: 0, full: 0 });
      expect(g.scores).toBeNull();
      g.advance(BLOW_MS);
    });
    expect(game.scores!.p1).toBeGreaterThan(game.scores!.p2!);
    expect(game.scores!.p3).toBe(0);
  });

  it('counts a batch that a slow link delivers just after the bell, and none after the count', () => {
    const game = playGame(puffPop, 2, (g) => {
      g.advance(READY_MS + BLOW_MS);
      blow(g, 0, SMALLEST);
      expect(g.tv().balloons.p1).toEqual({ popped: 1, full: 0 });
      g.advance(1_500);
      blow(g, 0, 400);
    });
    expect(game.scores).toEqual({ p1: 1, p2: 0 });
  });

  it('does not count more than anyone can blow', () => {
    playGame(puffPop, 2, (g) => {
      g.advance(READY_MS + 1_000);
      for (let i = 0; i < 10; i++) g.input(0, air(MAX_BATCH.blow));
      expect(g.pad(0).made).toEqual({ blow: 80 + MAX_BATCH.blow });
    });
  });

  it('drops input that is not a whole batch of air', () => {
    playGame(puffPop, 2, (g) => {
      g.advance(READY_MS + 1_000);
      for (const bad of [air(0), air(2.5), air(MAX_BATCH.blow + 1), { ...air(1), value: '9' }, {}]) g.rawInput(0, bad);
      expect(g.pad(0).made).toEqual({});
    });
  });

  it('carries on without a player who left', () => {
    const game = playGame(puffPop, 3, (g) => {
      g.advance(READY_MS + 1_000);
      g.input(0, air(8));
      g.leave(1);
      expect(Object.keys(g.tv().balloons)).toEqual(['p1', 'p3']);
      g.input(1, air(12));
      g.advance(BLOW_MS + 1_500);
    });
    expect(game.scores).toEqual({ p1: 0, p3: 0 });
  });
});
