import { describe, expect, it } from 'vitest';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { ROUNDS, WINDOW_MS, reactionDuel, roundPoints } from './logic';

type TvView = ReturnType<typeof reactionDuel.tvView>;
type Game = Played<ControlInput, TvView, PhoneView>;

/** Moves the clock to `ms` after green. */
const toGreen = (g: Game, ms = 0) => g.advance(g.tv().goAt + ms - g.now());
/** A tap that `player`'s phone dates `ms` after green. */
const tap = (g: Game, player: number, ms: number, turn = g.pad(player).turn) => g.input(player, { control: 'tap', value: true, at: g.tv().goAt + ms, turn });
const resultOf = (g: Game, player: number) => g.tv().results[g.players[player]!.id];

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
      expect(g.pad(0).signal!.at).toBe(g.tv().goAt);

      toGreen(g, 300);
      tap(g, 0, 280);
      expect(g.tv().phase).toBe('wait');
      expect(resultOf(g, 0)).toEqual({ ms: 280 });
      expect(resultOf(g, 1)).toBeUndefined();

      tap(g, 1, 240);
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 0, p2: 1 }, totals: { p1: 0, p2: 1 } });
      expect(g.pad(1)).toMatchObject({ big: '240 ms', note: 'Fastest! +1' });
      expect(g.pad(0)).toMatchObject({ big: '280 ms', note: '+0' });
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
      tap(g, 0, -1_000);
      expect(resultOf(g, 0)).toEqual({ early: true });
      tap(g, 1, 300); // claims a time long before green
      expect(resultOf(g, 1)).toEqual({ early: true });
      toGreen(g, 100);
      tap(g, 2, 40);
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 0, p2: 0, p3: 0 } });
    });
  });

  it('takes one answer per round and ignores stale rounds and bad input', () => {
    playGame(reactionDuel, 2, (g) => {
      const { turn } = g.pad(0);
      toGreen(g, 500);
      tap(g, 0, 200, turn! + 1);
      tap(g, 0, WINDOW_MS + 1);
      g.rawInput(0, { control: 'tap', value: 'x', at: g.now(), turn });
      g.rawInput(0, 'tap');
      expect(resultOf(g, 0)).toBeUndefined();
      tap(g, 0, 350);
      tap(g, 0, 200); // a resend must not improve the time
      expect(resultOf(g, 0)).toEqual({ ms: 350 });
    });
  });

  it('closes a round by itself when someone never taps', () => {
    playGame(reactionDuel, 2, (g) => {
      toGreen(g, 300);
      tap(g, 0, 290);
      g.advance(4_200);
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 1, p2: 0 } });
      expect(g.pad(1)).toMatchObject({ note: 'Too slow' });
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

  it('does not call a tie that paid nobody the fastest', () => {
    playGame(reactionDuel, 3, (g) => {
      toGreen(g, 400);
      for (const player of [0, 1, 2]) tap(g, player, 300);
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 0, p2: 0, p3: 0 } });
      expect(g.pad(0)).toMatchObject({ big: '300 ms', note: 'Tie! +0' });
    });
    playGame(reactionDuel, 3, (g) => {
      toGreen(g, 600);
      tap(g, 0, 300);
      tap(g, 1, 300);
      tap(g, 2, 500);
      expect(g.pad(0)).toMatchObject({ big: '300 ms', note: 'Fastest! +1' });
    });
  });

  it('ends at once when one player is left with nobody to race', () => {
    const game = playGame(reactionDuel, 2, (g) => {
      toGreen(g, 300);
      tap(g, 0, 250);
      g.advance(4_500);
      expect(g.tv().totals).toEqual({ p1: 1, p2: 0 });
      g.leave(1);
      expect(g.scores).toEqual({ p1: 1 });
    });
    expect(game.scores).toEqual({ p1: 1 });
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
