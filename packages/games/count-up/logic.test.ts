import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { TAPS_A_SECOND, countUp } from './logic';
import { FULL_TRACK, along } from './track';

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
      expect(g.scores).toBeNull();
      g.advance(1_000);
    });
    expect(game.scores).toEqual({ p1: 3, p2: 4 });
  });

  it('counts the taps a phone made before the finish when they arrive after it', () => {
    const game = playGame(countUp, ['Ann', 'Bob'], (g) => {
      g.advance(3_000);
      g.input(0, tap(3));
      g.advance(15_000);
      // The last batch waited up to 150 ms on the phone, then crossed a slow link.
      g.advance(400);
      g.input(0, tap(2));
      expect(g.tv().taps).toEqual({ p1: 5, p2: 0 });
      g.advance(600);
    });
    expect(game.scores).toEqual({ p1: 5, p2: 0 });
  });

  it('counts no more taps than thumbs can make, however many a phone sends', () => {
    const game = playGame(countUp, ['Ann', 'Bob'], (g) => {
      g.advance(3_000);
      // A changed phone app sends full batches as fast as it can.
      for (let i = 0; i < 500; i++) g.input(0, tap(12));
      expect(g.tv().taps.p1).toBeLessThanOrEqual(12);
      g.advance(1_000);
      for (let i = 0; i < 500; i++) g.input(0, tap(12));
      expect(g.tv().taps.p1).toBeLessThanOrEqual(TAPS_A_SECOND + 12);
      g.advance(15_000);
    });
    expect(game.scores!.p1).toBeLessThanOrEqual(TAPS_A_SECOND * 15 + 12);
    // Four digits would not fit the TV's count.
    expect(game.scores!.p1).toBeLessThan(1_000);
  });

  it('counts every tap of a fast pair of thumbs', () => {
    const game = playGame(countUp, ['Ann', 'Bob'], (g) => {
      g.advance(3_000);
      // Fourteen taps a second, sent every 150 ms.
      for (let i = 0; i < 100; i++) {
        g.advance(150);
        if (i % 10 < 1) g.input(0, tap(3));
        else g.input(0, tap(2));
      }
      g.advance(1_000);
    });
    expect(game.scores!.p1).toBe(210);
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
      g.advance(16_000);
    });
    expect(game.scores).toEqual({ p1: 1, p3: 0 });
  });

  describe('the track', () => {
    it('moves a runner one step for the first tap, not to the flag', () => {
      expect(along(1, 1)).toBeLessThan(0.05);
      expect(along(0, 1)).toBe(0);
    });

    it('never moves a runner back while the leader is under the pace that fills it', () => {
      for (let most = 10; most <= FULL_TRACK; most++) expect(along(10, most)).toBe(along(10, 10));
    });

    it('keeps a leader past that pace short of the post, still ahead of the rest', () => {
      expect(along(FULL_TRACK, FULL_TRACK)).toBe(1);
      expect(along(FULL_TRACK + 80, FULL_TRACK + 80)).toBe(1);
      expect(along(FULL_TRACK, FULL_TRACK + 80)).toBeLessThan(1);
    });
  });
});
