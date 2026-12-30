import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { BLOW_MS, MAX_BATCH, READY_MS, puff, puffPop } from './logic';

/** Sends `air` as player `i` in whole batches. */
const blow = (g: { input(i: number, input: { air: number }): void }, i: number, air: number) => {
  for (let left = air; left > 0; left -= MAX_BATCH) g.input(i, { air: Math.min(left, MAX_BATCH) });
};

describe('puff', () => {
  it('pops each balloon as it fills and keeps the breath left over', () => {
    expect(puff({ popped: 0, air: 0 }, 99, [100, 50])).toEqual({ popped: 0, air: 99 });
    expect(puff({ popped: 0, air: 99 }, 1, [100, 50])).toEqual({ popped: 1, air: 0 });
    expect(puff({ popped: 0, air: 90 }, 70, [100, 50, 80])).toEqual({ popped: 2, air: 10 });
  });
});

describe('Puff Pop', () => {
  it('ignores blowing before the start', () => {
    playGame(puffPop, 2, (g) => {
      g.input(0, { air: 20 });
      expect(g.pad(0)).toMatchObject({ popped: 0, air: 0, heard: 0 });
      g.advance(READY_MS);
      g.input(0, { air: 20 });
      expect(g.pad(0)).toMatchObject({ popped: 0, air: 20, heard: 20 });
    });
  });

  it('gives everyone the same balloons and the win to whoever pops the most', () => {
    const game = playGame(puffPop, ['Ann', 'Bob', 'Cy'], (g) => {
      g.advance(READY_MS);
      const { sizes } = g.pad(0);
      expect(g.pad(1).sizes).toEqual(sizes);
      for (let s = 0; s < 10; s++) {
        g.advance(1_000);
        blow(g, 0, 60);
        blow(g, 1, 25);
      }
      expect(g.pad(0)).toMatchObject(puff({ popped: 0, air: 0 }, 600, sizes));
      expect(g.tv().balloons.p1!.popped).toBeGreaterThan(g.tv().balloons.p2!.popped);
      expect(g.tv().balloons.p3).toEqual({ popped: 0, full: 0 });
      expect(g.scores).toBeNull();
      g.advance(BLOW_MS);
    });
    expect(game.scores!.p1).toBeGreaterThan(game.scores!.p2!);
    expect(game.scores!.p3).toBe(0);
  });

  it('shows the TV how full each balloon is', () => {
    playGame(puffPop, 2, (g) => {
      g.advance(READY_MS + 1_000);
      const [first] = g.pad(0).sizes;
      g.input(0, { air: 30 });
      expect(g.tv().balloons.p1).toEqual({ popped: 0, full: 30 / first! });
    });
  });

  it('counts a batch that a slow link delivers just after the bell, and none after the count', () => {
    const game = playGame(puffPop, 2, (g) => {
      g.advance(READY_MS + BLOW_MS);
      const [first] = g.pad(0).sizes;
      blow(g, 0, first!);
      expect(g.tv().balloons.p1!.popped).toBe(1);
      g.advance(1_500);
      blow(g, 0, 400);
    });
    expect(game.scores).toEqual({ p1: 1, p2: 0 });
  });

  it('does not count more than anyone can blow, and still tells the phone what it heard', () => {
    playGame(puffPop, 2, (g) => {
      g.advance(READY_MS + 1_000);
      for (let i = 0; i < 10; i++) g.input(0, { air: MAX_BATCH });
      const { sizes, popped, air, heard } = g.pad(0);
      expect({ popped, air }).toEqual(puff({ popped: 0, air: 0 }, 80 + MAX_BATCH, sizes));
      expect(heard).toBe(10 * MAX_BATCH);
    });
  });

  it('drops input that is not a whole batch of air', () => {
    playGame(puffPop, 2, (g) => {
      g.advance(READY_MS + 1_000);
      for (const bad of [{ air: 0 }, { air: 2.5 }, { air: MAX_BATCH + 1 }, { air: '9' }, {}]) g.rawInput(0, bad);
      expect(g.pad(0).heard).toBe(0);
    });
  });

  it('carries on without a player who left', () => {
    const game = playGame(puffPop, 3, (g) => {
      g.advance(READY_MS + 1_000);
      g.input(0, { air: 8 });
      g.leave(1);
      expect(Object.keys(g.tv().balloons)).toEqual(['p1', 'p3']);
      g.input(1, { air: 12 });
      g.advance(BLOW_MS + 1_500);
    });
    expect(game.scores).toEqual({ p1: 0, p3: 0 });
  });
});
