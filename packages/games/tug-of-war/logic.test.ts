import { describe, expect, it } from 'vitest';
import { playGame, type Played } from '@tapup/engine/testing';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { BEAT_MS, COUNT_IN, HUSH_MS, LEVELS, ROUNDS, ROUND_MS, SETTLE_MS, SPELL_BEATS, SPELL_MS, beatAt, judge, spellAt, tugOfWar } from './logic';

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
    // The results place the two teams, not four players.
    expect(g.teams).toEqual({ p1: 0, p2: 1, p3: 0, p4: 1 });
  });

  it('calls a match of one round each a draw between the two teams, not four first places', () => {
    const g = playGame(tugOfWar, 4, (g) => {
      for (const team of [[0, 2], [1, 3]]) {
        countIn(g);
        pullUntilWon(g, team);
        g.advance(SETTLE_MS + SHOW_MS);
      }
      countIn(g);
      g.advance(ROUND_MS + SETTLE_MS + SHOW_MS);
    });
    expect(g.scores).toEqual({ p1: 1, p2: 1, p3: 1, p4: 1 });
    expect(g.teams).toEqual({ p1: 0, p2: 1, p3: 0, p4: 1 });
    expect(tugOfWar.draws).toBe(true);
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

describe('Tug of War levels', () => {
  it('plays the lagoon when no level is picked: the beats and the reach it always had', () => {
    expect(tugOfWar.levels).toEqual([
      { id: 'lagoon', name: 'Lagoon' },
      { id: 'frost', name: 'Winter Lake' },
      { id: 'volcano', name: 'Volcano' },
    ]);
    playGame(tugOfWar, 2, (g) => {
      expect(g.tv()).toMatchObject({ look: 'lagoon', beatMs: 720 });
      expect(g.tv().spells).toBeUndefined();
      countIn(g);
      g.advance(BEAT_MS[0] + 149);
      tapAt(g, 0, 1, 149);
      expect(g.pad(0).big).toBe('Good!');
    });
  });

  it('beats faster on the winter lake, and asks for a closer tap', () => {
    playGame(tugOfWar, 2, (g) => {
      const { beats, close } = LEVELS[1]!.is;
      for (const [i, beatMs] of (beats as number[]).entries()) {
        expect(beatMs).toBeLessThan(BEAT_MS[i]!);
        expect(g.tv()).toMatchObject({ look: 'frost', round: i + 1, beatMs });
        countIn(g);
        g.advance(2 * beatMs);
        tapAt(g, i % 2, 1, close.good + 1);
        expect(g.pad(i % 2).big).toBe('Slip!');
        // A slip is a pull the wrong way, so the rounds go one each and the match to a third.
        tapAt(g, i % 2, 2, close.good);
        tapAt(g, i % 2, 2, 0);
        expect(g.pad(i % 2).big).toBe('Slip!');
        g.advance(ROUND_MS + SETTLE_MS + SHOW_MS - 2 * beatMs);
      }
    }, { level: 'frost' });
  });
});

describe('Tug of War: the volcano', () => {
  const erupt = (script: (g: Tug) => void, seed = 1) => playGame(tugOfWar, 2, script, { level: 'volcano', seed });
  /** A tap on beat `n` of the round, whatever the tempo then is. */
  const onBeat = (g: Tug, player: number, n: number, off = 0) => {
    const { spells, startsAt } = g.tv();
    const { at, beat, beatMs } = [...spells!].reverse().find((spell) => spell.beat <= n)!;
    g.input(player, { control: 'pull', value: true, at: startsAt + at + (n - beat) * beatMs + off });
  };

  it('changes its beat every spell, always on a beat of the old tempo and the new, counted from the start', () => {
    for (let seed = 1; seed <= 50; seed++) {
      erupt((g) => {
        const spells = g.tv().spells!;
        expect(spells[0]).toEqual({ at: 0, beat: 0, beatMs: 720 });
        expect(spells).toHaveLength(Math.ceil(ROUND_MS / SPELL_MS));
        for (const [i, { at, beat, beatMs }] of spells.entries()) {
          expect(at).toBe(i * SPELL_MS);
          expect(SPELL_BEATS).toContain(beatMs);
          // The phone's ring is timed from the start of the round, so a change is seamless only where both tempos have a beat.
          expect(at % beatMs).toBe(0);
          if (i === 0) continue;
          const last = spells[i - 1]!;
          expect(beatMs).not.toBe(last.beatMs);
          expect(at % last.beatMs).toBe(0);
          expect(beat).toBe(last.beat + (at - last.at) / last.beatMs);
        }
      }, seed);
    }
  });

  it('hushes the phone just before a change, and gives it the new beat the moment it comes', () => {
    erupt((g) => {
      const { spells } = g.tv();
      countIn(g);
      g.advance(SPELL_MS - HUSH_MS - 1);
      expect(g.pad(0).beatMs).toBe(720);
      g.advance(1);
      expect(g.pad(0).beatMs).toBeUndefined();
      g.advance(HUSH_MS - 1);
      expect(g.pad(0).beatMs).toBeUndefined();
      g.advance(1);
      expect(g.pad(0).beatMs).toBe(spells![1]!.beatMs);
    });
  });

  it('judges every tap by the tempo it was made in, also one that arrives after a change', () => {
    erupt((g) => {
      countIn(g);
      const change = g.tv().spells![1]!;
      g.advance(SPELL_MS + 300);
      onBeat(g, 0, change.beat - 1);
      expect(g.pad(0).big).toBe('Perfect!');
      expect(g.tv().last.p1!.beat).toBe(change.beat - 1);
      // A touch before the change is a touch early for the first beat of the new tempo.
      onBeat(g, 0, change.beat, -40);
      expect(g.tv().last.p1).toEqual({ beat: change.beat, pull: 'perfect' });
      onBeat(g, 0, change.beat, 40);
      expect(g.tv().last.p1).toEqual({ beat: change.beat, pull: 'slip' });
    });
  });

  it('is lost by whoever goes on in the old tempo', () => {
    const g = erupt((g) => {
      for (let round = 0; round < 2; round++) {
        countIn(g);
        const { startsAt } = g.tv();
        for (let ms = 10; ms <= ROUND_MS && Math.abs(g.tv().rope) < 1; ms += 10) {
          g.advance(10);
          const spell = spellAt(g.tv(), ms);
          if ((ms - spell.at) % spell.beatMs < 10) g.input(0, { control: 'pull', value: true, at: startsAt + ms });
          if (ms % 720 < 10) g.input(1, { control: 'pull', value: true, at: startsAt + ms });
        }
        expect(g.tv().rope).toBe(-1);
        g.advance(SETTLE_MS + SHOW_MS);
      }
    });
    expect(g.scores).toEqual({ p1: 2, p2: 0 });
  });
});
