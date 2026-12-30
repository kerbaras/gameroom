import { describe, expect, it } from 'vitest';
import { playGame, type Played } from '@tapup/engine/testing';
import { ROUNDS, reactionDuel, roundPoints } from './logic';

type Input = Parameters<typeof reactionDuel.onInput>[3];
type TvView = ReturnType<typeof reactionDuel.tvView>;
type PadView = ReturnType<typeof reactionDuel.padView>;
type Game = Played<Input, TvView, PadView>;

/** Moves the clock to `ms` after green. */
const toGreen = (g: Game, ms = 0) => g.advance(g.tv().goAt + ms - g.now());
const tap = (g: Game, player: number, ms: number) => g.input(player, { round: g.tv().round, ms });

describe('roundPoints', () => {
  it('gives a point per player beaten; false starts and no-shows beat nobody', () => {
    const points = roundPoints(['a', 'b', 'c', 'd'], { a: { ms: 300 }, b: { ms: 250 }, c: { early: true } });
    expect(points).toEqual({ a: 2, b: 3, c: 0, d: 0 });
  });

  it('gives tied players the same points', () => {
    expect(roundPoints(['a', 'b', 'c'], { a: { ms: 200 }, b: { ms: 200 }, c: { ms: 400 } })).toEqual({ a: 1, b: 1, c: 0 });
  });
});

describe('Reaction Duel', () => {
  it('turns green at a random moment and ranks the times the phones measured', () => {
    playGame(reactionDuel, ['Ann', 'Bob'], (g) => {
      const wait = g.tv().goAt - g.now();
      expect(wait).toBeGreaterThanOrEqual(2_500);
      expect(wait).toBeLessThan(6_000);
      expect(g.pad(0).goAt).toBe(g.tv().goAt);

      toGreen(g, 300);
      tap(g, 0, 280);
      expect(g.tv().phase).toBe('wait');
      expect(g.pad(0).result).toEqual({ ms: 280 });
      expect(g.pad(1).result).toBeNull();

      tap(g, 1, 240);
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 0, p2: 1 }, totals: { p1: 0, p2: 1 } });
      expect(g.pad(1)).toMatchObject({ place: 1, points: 1, total: 1, best: 240 });
      expect(g.pad(0)).toMatchObject({ place: 2, points: 0, total: 0, best: 280 });
    });
  });

  it('ranks by the phone-measured time, not by arrival order', () => {
    playGame(reactionDuel, 2, (g) => {
      toGreen(g, 250);
      tap(g, 0, 400); // slow thumb, fast link
      g.advance(2_000);
      tap(g, 1, 210); // fast thumb, two seconds of lag
      expect(g.tv().points).toEqual({ p1: 0, p2: 1 });
    });
  });

  it('counts a tap before green, or an impossibly fast one, as a false start', () => {
    playGame(reactionDuel, 3, (g) => {
      g.input(0, { round: 1, early: true });
      expect(g.pad(0).result).toEqual({ early: true });
      g.input(1, { round: 1, ms: 300 }); // claims a time long before green
      expect(g.pad(1).result).toEqual({ early: true });
      toGreen(g, 100);
      tap(g, 2, 40);
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 0, p2: 0, p3: 0 } });
    });
  });

  it('takes one answer per round and ignores stale rounds and bad input', () => {
    playGame(reactionDuel, 2, (g) => {
      toGreen(g, 500);
      g.input(0, { round: 2, ms: 200 });
      g.rawInput(0, { round: 1, ms: -5 });
      g.rawInput(0, { round: 1, ms: 99_999 });
      g.rawInput(0, 'tap');
      expect(g.pad(0).result).toBeNull();
      tap(g, 0, 350);
      tap(g, 0, 200); // a resend must not improve the time
      expect(g.pad(0).result).toEqual({ ms: 350 });
    });
  });

  it('closes a round by itself when someone never taps', () => {
    playGame(reactionDuel, 2, (g) => {
      toGreen(g, 300);
      tap(g, 0, 290);
      g.advance(4_200);
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 1, p2: 0 } });
      expect(g.pad(1)).toMatchObject({ result: null, place: null });
    });
  });

  it(`plays ${ROUNDS} rounds and ends with the points`, () => {
    const game = playGame(reactionDuel, ['Ann', 'Bob', 'Cy'], (g) => {
      for (let round = 1; round <= ROUNDS; round++) {
        expect(g.tv()).toMatchObject({ round, phase: 'wait' });
        toGreen(g, 600);
        tap(g, 0, 200);
        tap(g, 1, 300);
        tap(g, 2, 500);
        expect(g.scores).toBeNull();
        g.advance(g.tv().nextAt - g.now());
      }
    });
    expect(game.scores).toEqual({ p1: 10, p2: 5, p3: 0 });
  });

  it('does not wait on a player who left', () => {
    const game = playGame(reactionDuel, 3, (g) => {
      toGreen(g, 300);
      tap(g, 0, 250);
      tap(g, 2, 260);
      expect(g.tv().phase).toBe('wait');
      g.leave(1);
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 1, p3: 0 } });
      g.advance(ROUNDS * 15_000);
    });
    expect(game.scores).toEqual({ p1: 1, p3: 0 });
  });
});
