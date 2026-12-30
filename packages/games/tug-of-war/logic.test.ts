import { describe, expect, it } from 'vitest';
import { playGame, type Played } from '@tapup/engine/testing';
import { BEAT_MS, COUNT_IN, ROUND_MS, SETTLE_MS, beatAt, judge, tugOfWar } from './logic';

type Tug = Played<{ beat: number; off: number }, ReturnType<typeof tugOfWar.tvView>, ReturnType<typeof tugOfWar.padView>>;

/** Runs the count-in of the current round, so the pulling is open. */
const countIn = (g: Tug) => g.advance(COUNT_IN * g.tv().beatMs);

/** Has the given players tap on every beat, `off` ms away from it, until the round is over. */
function pullUntilWon(g: Tug, players: number[], off = 0): void {
  for (let beat = 1; g.tv().phase === 'pull' && beat < 100; beat++) {
    g.advance(g.tv().beatMs);
    for (const p of players) g.input(p, { beat, off });
  }
}

describe('Tug of War', () => {
  it('judges a tap by its distance from the beat', () => {
    expect(judge(0)).toBe('perfect');
    expect(judge(-70)).toBe('perfect');
    expect(judge(120)).toBe('good');
    expect(judge(-151)).toBe('slip');
    expect(beatAt(10_000 + 3 * 720 + 40, 10_000, 720)).toEqual({ beat: 3, off: 40 });
    expect(beatAt(10_000 + 3 * 720 - 300, 10_000, 720)).toEqual({ beat: 3, off: -300 });
  });

  it('splits players into two teams by seat', () => {
    playGame(tugOfWar, 5, (g) => {
      expect(Object.values(g.tv().teams)).toEqual([0, 1, 0, 1, 0]);
      expect(g.pad(1).team).toBe(1);
    });
  });

  it('ignores taps during the count-in, but takes one a touch early for the opening beat', () => {
    playGame(tugOfWar, 2, (g) => {
      g.input(0, { beat: 0, off: 0 });
      g.advance(COUNT_IN * BEAT_MS[0] - 200);
      g.input(0, { beat: 0, off: -200 });
      expect(g.tv().rope).toBe(0);
      g.advance(100);
      g.input(1, { beat: 0, off: -100 });
      expect(g.tv()).toMatchObject({ phase: 'ready', rope: 0.06 });
    });
  });

  it('still counts a tap made before time ran out that arrives just after', () => {
    playGame(tugOfWar, 2, (g) => {
      countIn(g);
      g.advance(ROUND_MS + 200);
      expect(g.tv().phase).toBe('pull');
      g.input(0, { beat: Math.floor(ROUND_MS / BEAT_MS[0]), off: 0 });
      g.input(1, { beat: Math.ceil(ROUND_MS / BEAT_MS[0]), off: 0 });
      g.advance(SETTLE_MS);
      expect(g.tv()).toMatchObject({ phase: 'won', roundWinner: 0 });
    });
  });

  it('pulls toward the team that taps on the beat, and the wrong way off it', () => {
    playGame(tugOfWar, 2, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0]);
      g.input(0, { beat: 1, off: 10 });
      expect(g.tv().rope).toBeCloseTo(-0.12);
      expect(g.pad(0).last).toEqual({ beat: 1, pull: 'perfect' });
      expect(g.pad(0).lead).toBeCloseTo(0.12);
      g.input(1, { beat: 1, off: 100 });
      expect(g.tv().rope).toBeCloseTo(-0.06);
      g.advance(BEAT_MS[0] / 2);
      g.input(1, { beat: 2, off: -360 });
      expect(g.pad(1).last).toEqual({ beat: 2, pull: 'slip' });
      expect(g.tv().rope).toBeCloseTo(-0.12);
    });
  });

  it('makes mashing slip: one pull a beat', () => {
    playGame(tugOfWar, 2, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0]);
      g.input(0, { beat: 1, off: 0 });
      g.input(0, { beat: 1, off: 20 });
      g.input(0, { beat: 1, off: 40 });
      expect(g.tv().rope).toBeCloseTo(0);
    });
  });

  it('counts a tap that arrives late as it was tapped', () => {
    playGame(tugOfWar, 2, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0] + 1_500);
      g.input(0, { beat: 1, off: 0 });
      expect(g.pad(0).last?.pull).toBe('perfect');
    });
  });

  it('drops taps from the future and taps too old to trust', () => {
    playGame(tugOfWar, 2, (g) => {
      countIn(g);
      g.input(0, { beat: 3, off: 0 });
      g.advance(10_000);
      g.input(0, { beat: 1, off: 0 });
      g.rawInput(0, { beat: 1.5, off: 0 });
      g.rawInput(0, { beat: 14, off: 9_999 });
      expect(g.tv().rope).toBe(0);
    });
  });

  it('shares a pull over the team, so two against one is even', () => {
    playGame(tugOfWar, 3, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0]);
      for (const p of [0, 1, 2]) g.input(p, { beat: 1, off: 0 });
      expect(g.tv().rope).toBe(0);
    });
  });

  it('gives the round to the team that drags the rope over, then the match to two rounds', () => {
    const g = playGame(tugOfWar, 4, (g) => {
      countIn(g);
      pullUntilWon(g, [1, 3]);
      expect(g.tv()).toMatchObject({ phase: 'won', roundWinner: 1, wins: [0, 1], rope: 1 });
      expect(g.pad(0).won).toBe(false);
      expect(g.pad(3).won).toBe(true);
      g.advance(3_500);
      expect(g.tv()).toMatchObject({ phase: 'ready', round: 2, rope: 0, beatMs: BEAT_MS[1] });
      countIn(g);
      pullUntilWon(g, [1, 3], 100);
      g.advance(3_500);
    });
    expect(g.scores).toEqual({ p1: 0, p2: 2, p3: 0, p4: 2 });
  });

  it('settles a round on time by who holds more rope, and a level one for nobody', () => {
    const g = playGame(tugOfWar, 2, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0]);
      g.input(0, { beat: 1, off: 0 });
      g.advance(ROUND_MS + SETTLE_MS);
      expect(g.tv()).toMatchObject({ phase: 'won', roundWinner: 0, wins: [1, 0] });
      g.advance(3_500);
      countIn(g);
      g.advance(ROUND_MS + SETTLE_MS);
      expect(g.tv()).toMatchObject({ phase: 'won', roundWinner: null, wins: [1, 0] });
      g.advance(3_500);
      countIn(g);
      g.advance(ROUND_MS + SETTLE_MS + 3_500);
    });
    expect(g.scores).toEqual({ p1: 1, p2: 0 });
  });

  it('calls a round level when three and two pulled the same, with nothing left over', () => {
    playGame(tugOfWar, 5, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0]);
      for (const p of [1, 3, 0, 2, 4]) g.input(p, { beat: 1, off: 100 });
      expect(g.tv().rope).toBe(0);
      g.advance(ROUND_MS + SETTLE_MS);
      expect(g.tv()).toMatchObject({ phase: 'won', roundWinner: null, wins: [0, 0] });
    });
  });

  it('ends at once when a team has nobody left, and plays on when it still has', () => {
    const g = playGame(tugOfWar, 3, (g) => {
      countIn(g);
      g.leave(2);
      expect(g.scores).toBeNull();
      g.advance(BEAT_MS[0]);
      g.input(0, { beat: 1, off: 0 });
      expect(g.tv().rope).toBeCloseTo(-0.12);
      g.leave(0);
    });
    expect(g.scores).toEqual({ p2: 1 });
  });
});
