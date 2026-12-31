import { describe, expect, it } from 'vitest';
import { playGame, type Played } from '@tapup/engine/testing';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { BEAT_MS, COUNT_IN, ROUNDS, ROUND_MS, SETTLE_MS, beatAt, judge, tugOfWar } from './logic';

type Tug = Played<ControlInput, ReturnType<typeof tugOfWar.tvView>, PhoneView>;

/** A thumb landing `off` ms away from a beat, however long ago that was. */
const tapAt = (g: Tug, player: number, beat: number, off: number) =>
  g.input(player, { control: 'pull', value: true, at: g.tv().startsAt + beat * g.tv().beatMs + off });
/** From the last taps of a round to the next one's count-in. */
const SHOW_MS = 3_500;

/** Runs the count-in of the current round, so the pulling is open. */
const countIn = (g: Tug) => g.advance(COUNT_IN * g.tv().beatMs);

/** Has the given players tap on every beat, `off` ms away from it, until the round is over. */
function pullUntilWon(g: Tug, players: number[], off = 0): void {
  for (let beat = 1; Math.abs(g.tv().rope) < 1 && beat < 100; beat++) {
    g.advance(g.tv().beatMs);
    for (const p of players) tapAt(g, p, beat, off);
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
      g.advance(1);
      expect(g.pad(1).note).toBe('Team Moon');
    });
  });

  it('ignores taps during the count-in, but takes one a touch early for the opening beat', () => {
    playGame(tugOfWar, 2, (g) => {
      tapAt(g, 0, 0, 0);
      g.advance(COUNT_IN * BEAT_MS[0] - 200);
      tapAt(g, 0, 0, -200);
      expect(g.tv().rope).toBe(0);
      g.advance(100);
      tapAt(g, 1, 0, -100);
      expect(g.tv()).toMatchObject({ rope: 0.06 });
    });
  });

  it('still counts a tap made before time ran out that arrives just after', () => {
    playGame(tugOfWar, 2, (g) => {
      countIn(g);
      g.advance(ROUND_MS + 200);
      tapAt(g, 0, Math.floor(ROUND_MS / BEAT_MS[0]), 0);
      tapAt(g, 1, Math.ceil(ROUND_MS / BEAT_MS[0]), 0);
      g.advance(SETTLE_MS);
      expect(g.tv()).toMatchObject({ rope: -0.12 });
    });
  });

  it('pulls toward the team that taps on the beat, and the wrong way off it', () => {
    playGame(tugOfWar, 2, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0]);
      tapAt(g, 0, 1, 10);
      expect(g.tv().rope).toBeCloseTo(-0.12);
      expect(g.tv().last.p1).toEqual({ beat: 1, pull: 'perfect' });
      expect(g.pad(0).big).toBe('Perfect!');
      expect(g.pad(0).fill).toBeCloseTo(0.56);
      expect(g.pad(1).fill).toBeCloseTo(0.44);
      g.advance(100);
      tapAt(g, 1, 1, 100);
      expect(g.tv().rope).toBeCloseTo(-0.06);
      g.advance(BEAT_MS[0] / 2 - 100);
      tapAt(g, 1, 2, -360);
      expect(g.pad(1).big).toBe('Slip!');
      expect(g.tv().rope).toBeCloseTo(-0.12);
    });
  });

  it('makes mashing slip: one pull a beat', () => {
    playGame(tugOfWar, 2, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0]);
      tapAt(g, 0, 1, 0);
      tapAt(g, 0, 1, 20);
      tapAt(g, 0, 1, 40);
      expect(g.tv().rope).toBeCloseTo(0);
    });
  });

  it('counts a tap that arrives late as it was tapped', () => {
    playGame(tugOfWar, 2, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0] + 1_500);
      tapAt(g, 0, 1, 0);
      expect(g.pad(0).big).toBe('Perfect!');
    });
  });

  it('takes a tap dated ahead of the server as one made now, and drops one too old to trust', () => {
    playGame(tugOfWar, 2, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0]);
      tapAt(g, 0, 3, 0);
      expect(g.tv().last.p1).toEqual({ beat: 1, pull: 'perfect' });
      g.advance(10_000);
      tapAt(g, 1, 1, 0);
      expect(g.tv().last.p2).toBeNull();
    });
  });

  it('keeps everyone on their team when a player ahead of them leaves', () => {
    playGame(tugOfWar, 5, (g) => {
      countIn(g);
      g.leave(0);
      g.advance(ROUND_MS + SETTLE_MS + SHOW_MS);
      expect(g.tv()).toMatchObject({ round: 2, teams: { p2: 1, p3: 0, p4: 1, p5: 0 } });
    });
  });

  it('shares a pull over the team, so two against one is even', () => {
    playGame(tugOfWar, 3, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0]);
      for (const p of [0, 1, 2]) tapAt(g, p, 1, 0);
      expect(g.tv().rope).toBe(0);
    });
  });

  it('gives the round to the team that drags the rope over, then the match to two rounds', () => {
    const g = playGame(tugOfWar, 4, (g) => {
      countIn(g);
      pullUntilWon(g, [1, 3]);
      expect(g.tv()).toMatchObject({ round: 1, rope: 1 });
      g.advance(SETTLE_MS + SHOW_MS);
      expect(g.tv()).toMatchObject({ round: 2, wins: [0, 1], rope: 0, beatMs: BEAT_MS[1] });
      countIn(g);
      pullUntilWon(g, [1, 3], 100);
      g.advance(SETTLE_MS + SHOW_MS);
    });
    expect(g.scores).toEqual({ p1: 0, p2: 2, p3: 0, p4: 2 });
  });

  it('settles a round on time by who holds more rope, and a level one for nobody', () => {
    const g = playGame(tugOfWar, 2, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0]);
      tapAt(g, 0, 1, 0);
      g.advance(ROUND_MS + SETTLE_MS + SHOW_MS - BEAT_MS[0]);
      expect(g.tv()).toMatchObject({ round: 2, wins: [1, 0] });
      countIn(g);
      g.advance(ROUND_MS + SETTLE_MS + SHOW_MS);
      expect(g.tv()).toMatchObject({ round: 3, wins: [1, 0] });
      countIn(g);
      g.advance(ROUND_MS + SETTLE_MS + SHOW_MS);
    });
    expect(g.scores).toEqual({ p1: 1, p2: 0 });
  });

  it('calls a round level when three and two pulled the same, with nothing left over', () => {
    playGame(tugOfWar, 5, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0]);
      g.advance(100);
      for (const p of [1, 3, 0, 2, 4]) tapAt(g, p, 1, 100);
      expect(g.tv().rope).toBe(0);
      g.advance(ROUND_MS + SETTLE_MS + SHOW_MS - BEAT_MS[0]);
      expect(g.tv()).toMatchObject({ round: 2, wins: [0, 0] });
    });
  });

  it.each(['pulled over', 'out of time'])('gives the match to whoever is left when the winners of a round %s leave as it is shown', (how) => {
    const g = playGame(tugOfWar, 2, (g) => {
      countIn(g);
      if (how === 'pulled over') pullUntilWon(g, [1]);
      else {
        g.advance(BEAT_MS[0]);
        tapAt(g, 1, 1, 0);
        g.advance(ROUND_MS + SETTLE_MS - BEAT_MS[0]);
      }
      g.advance(1_000);
      g.leave(1);
      expect(g.scores).toBeNull();
      g.advance(SHOW_MS);
    });
    expect(g.scores).toEqual({ p1: ROUNDS });
  });

  it('never ranks a team that let go above the team that stayed, whatever rounds it had taken', () => {
    const g = playGame(tugOfWar, 2, (g) => {
      countIn(g);
      pullUntilWon(g, [1]);
      g.advance(SETTLE_MS + SHOW_MS);
      countIn(g);
      pullUntilWon(g, [1]);
      g.advance(1_000);
      g.leave(1);
      g.advance(SHOW_MS);
    });
    expect(g.left).toEqual({ p2: 2 });
    expect(g.scores!.p1).toBeGreaterThan(g.left!.p2!);
  });

  it('keeps the rounds a team took on the tally when it lets go, and pays it nothing for the round it left', () => {
    const g = playGame(tugOfWar, 4, (g) => {
      countIn(g);
      pullUntilWon(g, [1, 3]);
      g.advance(SETTLE_MS + SHOW_MS);
      countIn(g);
      g.advance(BEAT_MS[1]);
      tapAt(g, 1, 1, 0);
      expect(g.tv()).toMatchObject({ round: 2, wins: [0, 1] });
      expect(g.tv().rope).toBeGreaterThan(0);
      g.leave(1);
      g.leave(3);
      expect(g.tv()).toMatchObject({ round: 2, wins: [0, 1], rope: -1 });
      g.advance(SETTLE_MS + SHOW_MS);
    });
    expect(g.left).toEqual({ p2: 1, p4: 1 });
    expect(g.scores).toEqual({ p1: ROUNDS, p3: ROUNDS });
  });

  it('gives a team whose rivals let go the match, not more rounds than there are', () => {
    const g = playGame(tugOfWar, 2, (g) => {
      countIn(g);
      pullUntilWon(g, [0]);
      g.advance(SETTLE_MS + SHOW_MS);
      countIn(g);
      g.leave(1);
      g.advance(SETTLE_MS + SHOW_MS);
    });
    expect(g.left).toEqual({ p2: 0 });
    expect(g.scores).toEqual({ p1: ROUNDS });
  });

  it('keeps a round won on time for a puller who leaves once the rope has come to rest', () => {
    const g = playGame(tugOfWar, 4, (g) => {
      countIn(g);
      g.advance(BEAT_MS[0]);
      tapAt(g, 1, 1, 0);
      g.advance(ROUND_MS - BEAT_MS[0]);
      g.leave(3);
      g.advance(SETTLE_MS);
      g.leave(1);
      g.advance(SHOW_MS);
    });
    expect(g.left).toEqual({ p4: 0, p2: 1 });
  });

  it('ends when a team has nobody left, and plays on when it still has', () => {
    const g = playGame(tugOfWar, 3, (g) => {
      countIn(g);
      g.leave(2);
      expect(g.scores).toBeNull();
      g.advance(BEAT_MS[0]);
      tapAt(g, 0, 1, 0);
      expect(g.tv().rope).toBeCloseTo(-0.12);
      g.leave(0);
      expect(g.tv().rope).toBe(1);
      g.advance(SETTLE_MS + SHOW_MS);
    });
    expect(g.left).toEqual({ p3: 0, p1: 0 });
    expect(g.scores).toEqual({ p2: ROUNDS });
  });
});
