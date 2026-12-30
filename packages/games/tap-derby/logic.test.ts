import { describe, expect, it } from 'vitest';
import { playGame, type Played } from '@tapup/engine/testing';
import { GOAL, placings, tapDerby } from './logic';

type Race = Played<{ taps: number }, unknown, unknown>;

/** Runs the given players side by side at 10 taps a second until each has made its taps. */
function gallop(g: Race, taps: Record<number, number>): void {
  const left = { ...taps };
  while (Object.values(left).some((n) => n > 0)) {
    g.advance(1_000);
    for (const [player, n] of Object.entries(left)) {
      if (n <= 0) continue;
      g.input(Number(player), { taps: Math.min(10, n) });
      left[Number(player)] = n - 10;
    }
  }
}

describe('Tap Derby', () => {
  it('ignores taps before the gates open', () => {
    playGame(tapDerby, 2, (g) => {
      g.input(0, { taps: 5 });
      expect(g.pad(0).taps).toBe(0);
      g.advance(3_000);
      g.input(0, { taps: 5 });
      expect(g.pad(0).taps).toBe(5);
      expect(g.pad(1).leader).toBe(5);
    });
  });

  it('gives the win to the first horse home and lets the others finish', () => {
    const game = playGame(tapDerby, ['Ann', 'Bob', 'Cy'], (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL - 20, 1: GOAL });
      expect(g.tv().finished).toEqual(['p2']);
      expect(g.pad(1).place).toBe(1);
      expect(g.pad(0).place).toBe(0);
      expect(g.scores).toBeNull();

      gallop(g, { 0: 20 });
      expect(g.pad(0).place).toBe(2);
      g.input(2, { taps: 7 });
      expect(g.scores).toBeNull();
      g.advance(8_000);
    });
    expect(game.scores).toEqual({ p2: 3, p1: 2, p3: 1 });
  });

  it('never moves a horse past the line', () => {
    playGame(tapDerby, 2, (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL - 5 });
      g.advance(1_000);
      g.input(0, { taps: 12 });
      g.input(0, { taps: 12 });
      expect(g.tv().taps.p1).toBe(GOAL);
      expect(g.tv().finished).toEqual(['p1']);
    });
  });

  it('ends shortly after every horse is home', () => {
    const game = playGame(tapDerby, 2, (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL, 1: GOAL - 10 });
      gallop(g, { 1: 10 });
      expect(g.scores).toBeNull();
      expect(g.tv().endsAt).toBe(g.now() + 2_000);
      g.advance(2_000);
    });
    expect(game.scores).toEqual({ p1: 2, p2: 1 });
  });

  it('calls the race on distance when nobody finishes, sharing tied places', () => {
    const game = playGame(tapDerby, 4, (g) => {
      g.advance(4_000);
      g.input(0, { taps: 4 });
      g.input(1, { taps: 9 });
      g.input(2, { taps: 4 });
      g.advance(45_000);
    });
    expect(game.scores).toEqual({ p2: 4, p1: 3, p3: 3, p4: 1 });
  });

  it('does not count taps faster than a thumb can make them', () => {
    playGame(tapDerby, 2, (g) => {
      g.advance(3_000);
      for (let i = 0; i < 20; i++) g.input(0, { taps: 12 });
      expect(g.pad(0).taps).toBe(12);
      g.advance(1_000);
      g.input(0, { taps: 12 });
      expect(g.pad(0).taps).toBe(24);
    });
  });

  it('drops input that fails the schema', () => {
    playGame(tapDerby, 2, (g) => {
      g.advance(4_000);
      g.rawInput(0, { taps: 9_999 });
      g.rawInput(0, { taps: 0 });
      g.rawInput(0, 'giddy up');
      expect(g.pad(0).taps).toBe(0);
    });
  });

  it('does not wait for a horse whose rider left', () => {
    const game = playGame(tapDerby, 3, (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL, 1: GOAL - 10 });
      g.leave(2);
      expect(g.scores).toBeNull();
      gallop(g, { 1: 10 });
      expect(g.tv().endsAt).toBe(g.now() + 2_000);
      g.advance(2_000);
    });
    expect(game.scores).toEqual({ p1: 2, p2: 1 });
  });

  it('keeps a finisher who left on the podium', () => {
    const game = playGame(tapDerby, 2, (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL });
      g.leave(0);
      g.advance(8_000);
    });
    expect(game.scores).toEqual({ p1: 2, p2: 1 });
  });

  it('ranks finishers ahead of horses still running', () => {
    expect(placings({ a: 100, b: 100, c: 60, d: 60, e: 10 }, ['b', 'a'])).toEqual({ b: 1, a: 2, c: 3, d: 3, e: 5 });
  });
});
