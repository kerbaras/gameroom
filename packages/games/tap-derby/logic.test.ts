import { describe, expect, it } from 'vitest';
import type { ControlInput } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { GOAL, placeOf, tapDerby } from './logic';

type Race = Played<ControlInput, unknown, unknown>;

const tap = (value: number) => ({ control: 'gallop', value, at: 0 });

/** Runs the given players side by side at 10 taps a second until each has made its taps. */
function gallop(g: Race, taps: Record<number, number>): void {
  const left = { ...taps };
  while (Object.values(left).some((n) => n > 0)) {
    g.advance(1_000);
    for (const [player, n] of Object.entries(left)) {
      if (n <= 0) continue;
      g.input(Number(player), tap(Math.min(10, n)));
      left[Number(player)] = n - 10;
    }
  }
}

describe('Tap Derby', () => {
  it('ignores taps before the gates open', () => {
    playGame(tapDerby, 2, (g) => {
      g.input(0, tap(5));
      expect(g.tv().taps.p1).toBe(0);
      g.advance(3_000);
      g.input(0, tap(5));
      expect(g.tv().taps.p1).toBe(5);
    });
  });

  it('gives the win to the first horse home and lets the others finish', () => {
    const game = playGame(tapDerby, ['Ann', 'Bob', 'Cy'], (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL - 20, 1: GOAL });
      expect(g.tv().finished).toEqual(['p2']);
      expect(g.pad(1)).toMatchObject({ big: '1st', done: true });
      expect(g.pad(0).done).toBeUndefined();
      expect(g.scores).toBeNull();

      gallop(g, { 0: 20 });
      expect(g.pad(0)).toMatchObject({ big: '2nd', done: true });
      g.input(2, tap(7));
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
      g.input(0, tap(12));
      g.input(0, tap(12));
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
      g.input(0, tap(4));
      g.input(1, tap(9));
      g.input(2, tap(4));
      g.advance(45_000);
    });
    expect(game.scores).toEqual({ p2: 4, p1: 3, p3: 3, p4: 1 });
  });

  it('does not count taps faster than a thumb can make them', () => {
    playGame(tapDerby, 2, (g) => {
      g.advance(3_000);
      for (let i = 0; i < 20; i++) g.input(0, tap(12));
      expect(g.tv().taps.p1).toBe(12);
      g.advance(1_000);
      g.input(0, tap(12));
      expect(g.tv().taps.p1).toBe(24);
    });
  });

  it('drops input that fails the schema', () => {
    playGame(tapDerby, 2, (g) => {
      g.advance(4_000);
      g.rawInput(0, tap(9_999));
      g.rawInput(0, tap(0));
      g.rawInput(0, 'giddy up');
      expect(g.tv().taps.p1).toBe(0);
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

  it('never ranks a rider who left before the line above the ones who rode on', () => {
    const game = playGame(tapDerby, 4, (g) => {
      g.advance(3_000);
      gallop(g, { 0: 60, 1: 40, 2: 20, 3: 10 });
      g.leave(0);
      gallop(g, { 1: GOAL - 40 });
      g.advance(8_000);
    });
    expect(game.left).toEqual({ p1: 0 });
    expect(game.scores).toEqual({ p2: 3, p3: 2, p4: 1 });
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
    const horse = (taps: number, place = 0) => ({ taps, place });
    const horses = { a: horse(100, 2), b: horse(100, 1), c: horse(60), d: horse(60), e: horse(10) };
    expect(Object.values(horses).map((each) => placeOf(each, horses))).toEqual([2, 1, 3, 3, 5]);
  });

  it('has no winner when nobody left the gate', () => {
    const game = playGame(tapDerby, 3, (g) => g.advance(3_000 + 45_000));
    expect(game.scores).toEqual({ p1: 0, p2: 0, p3: 0 });
  });

  it('does not keep the finishers waiting for a rider whose phone is gone', () => {
    const game = playGame(tapDerby, 3, (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL - 10, 1: GOAL - 10, 2: 30 });
      g.connection(2, false);
      gallop(g, { 0: 10 });
      // Bob is still riding, so the last call runs.
      g.advance(2_000);
      expect(g.scores).toBeNull();
      gallop(g, { 1: 10 });
      g.advance(1_999);
      expect(g.scores).toBeNull();
      g.advance(1);
    });
    expect(game.scores).toEqual({ p1: 3, p2: 2, p3: 1 });
  });

  it('waits again for a rider who comes back and gallops', () => {
    const game = playGame(tapDerby, 2, (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL - 10, 1: 30 });
      g.connection(1, false);
      g.connection(1, true);
      g.input(1, tap(5));
      gallop(g, { 0: 10 });
      g.advance(2_000);
      expect(g.scores).toBeNull();
      g.advance(6_000);
    });
    expect(game.scores).toEqual({ p1: 2, p2: 1 });
  });
});
