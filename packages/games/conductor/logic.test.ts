import { describe, expect, it } from 'vitest';
import { playGame, type Played } from '@tapup/engine/testing';
import { GOOD_MS, GRACE_MS, MAX_SCORE, OK_MS, PERFECT_MS, conductor, gradeOf, scoreOf, type Input, type PadView, type TvView } from './logic';
import { INSTRUMENTS, buildChart, sectionAt, soloBars, type Chart } from './song';

type Game = Played<Input, TvView, PadView>;

const chartOf = (g: Game): Chart => buildChart(g.tv().song, g.tv().lineup.map((seat) => seat.instrument));
/** Moves the clock to `t` ms into the song. */
const toSong = (g: Game, t: number) => g.advance(g.tv().startsAt + t - g.now());
/** Plays one player's whole part, every tap `off` ms from its cue and delivered `lag` ms after it was made. */
function playPart(g: Game, players: number[], off = 0, lag = 0) {
  const chart = chartOf(g);
  const taps = players
    .flatMap((player) => chart.parts[player]!.map((cue, i) => ({ player, i, at: cue.t + off + lag })))
    .sort((a, b) => a.at - b.at);
  for (const tap of taps) {
    toSong(g, tap.at);
    g.input(tap.player, { i: tap.i, off });
  }
}
const finish = (g: Game) => g.advance(120_000);

describe('the chart', () => {
  it('gives every slot its own part and one solo each way', () => {
    for (const players of [1, 2, 4, 8]) {
      const chart = buildChart(0, Array.from({ length: players }, (_, i) => i));
      expect(chart.parts).toHaveLength(players);
      const solos = chart.sections.filter((s) => s.kind === 'solo');
      expect(solos.map((s) => s.solo)).toEqual([...Array(players).keys(), ...[...Array(players).keys()].reverse()]);
      expect(solos.every((s) => s.bars === soloBars(players))).toBe(true);
      expect(chart.lengthMs).toBeGreaterThan(40_000);
      expect(chart.lengthMs).toBeLessThan(80_000);
      for (const part of chart.parts) {
        expect(part.length).toBeGreaterThan(20);
        // Cues come in order and never closer than an eighth note: one thumb can play them.
        for (let i = 1; i < part.length; i++) expect(part[i]!.t - part[i - 1]!.t).toBeGreaterThanOrEqual(chart.beatMs / 2 - 1);
      }
    }
  });

  it('keeps the rest of the band on the first beat while one player solos', () => {
    const chart = buildChart(1, [0, 1, 2]);
    const solo = chart.sections.find((s) => s.kind === 'solo' && s.solo === 1)!;
    const inSolo = (slot: number) => chart.parts[slot]!.filter((cue) => sectionAt(chart, cue.t) === solo).length;
    expect(inSolo(0)).toBe(solo.bars);
    expect(inSolo(2)).toBe(solo.bars);
    expect(inSolo(1)).toBeGreaterThan(solo.bars * 3);
  });

  it('ends with the whole band on one note together', () => {
    const chart = buildChart(2, [0, 1, 2, 3]);
    const last = chart.parts.map((part) => part[part.length - 1]!.t);
    expect(new Set(last).size).toBe(1);
    expect(last[0]).toBe(Math.round((chart.bars - 1) * chart.barMs));
  });
});

describe('scoring', () => {
  it('grades a tap by how far it is from its cue, early or late', () => {
    expect([0, PERFECT_MS, -PERFECT_MS].map(gradeOf)).toEqual(['p', 'p', 'p']);
    expect([PERFECT_MS + 1, -GOOD_MS].map(gradeOf)).toEqual(['g', 'g']);
    expect([GOOD_MS + 1, OK_MS].map(gradeOf)).toEqual(['o', 'o']);
    expect(gradeOf(OK_MS + 1)).toBeNull();
  });

  it('scores the share of the part that was hit, so a busy instrument earns no more than a quiet one', () => {
    expect(scoreOf('pppp', 0)).toBe(MAX_SCORE);
    expect(scoreOf('pppppppp', 0)).toBe(MAX_SCORE);
    expect(scoreOf('ppmm', 0)).toBe(500);
    expect(scoreOf('gggg', 0)).toBe(700);
    expect(scoreOf('pp..', 0)).toBe(500);
    expect(scoreOf('pppp', 2)).toBe(875);
    expect(scoreOf('mmmm', 9)).toBe(0);
  });
});

describe('Conductor', () => {
  it('deals every player a different instrument and the same song', () => {
    playGame(conductor, 8, (g) => {
      const { lineup } = g.tv();
      expect(new Set(lineup.map((seat) => seat.instrument)).size).toBe(INSTRUMENTS.length);
      g.players.forEach((p, i) => {
        expect(g.pad(i).slot).toBe(i);
        expect(g.pad(i).instruments).toEqual(lineup.map((seat) => seat.instrument));
        expect(g.pad(i).song).toBe(g.tv().song);
        expect(lineup[i]!.id).toBe(p.id);
      });
    });
  });

  it('a band that hits every cue gets a full score and the song ends itself', () => {
    playGame(conductor, ['Ann', 'Bob', 'Cy'], (g) => {
      playPart(g, [0, 1, 2]);
      expect(g.tv().hype).toBe(1);
      expect(g.pad(0).bestStreak).toBe(chartOf(g).parts[0]!.length);
      finish(g);
      expect(g.scores).toEqual({ p1: MAX_SCORE, p2: MAX_SCORE, p3: MAX_SCORE });
    });
  });

  it('ranks the clean player over the sloppy one, and a player who never taps scores nothing', () => {
    playGame(conductor, ['Ann', 'Bob', 'Cy'], (g) => {
      const chart = chartOf(g);
      const taps = [
        ...chart.parts[0]!.map((cue, i) => ({ player: 0, i, off: 20, at: cue.t + 20 })),
        ...chart.parts[1]!.map((cue, i) => ({ player: 1, i, off: 180, at: cue.t + 180 })),
      ].sort((a, b) => a.at - b.at);
      for (const tap of taps) {
        toSong(g, tap.at);
        g.input(tap.player, { i: tap.i, off: tap.off });
      }
      finish(g);
      expect(g.scores).toEqual({ p1: MAX_SCORE, p2: 400, p3: 0 });
    });
  });

  it('counts a tap made on time that arrives late over a slow link', () => {
    playGame(conductor, 2, (g) => {
      playPart(g, [0], 10, 2_000);
      finish(g);
      expect(g.scores!.p1).toBe(MAX_SCORE);
    });
  });

  it('drops a claim the clock rules out: a cue not yet due, or one long gone', () => {
    playGame(conductor, 2, (g) => {
      const chart = chartOf(g);
      const cue = chart.parts[0]![5]!;
      toSong(g, cue.t - 2_000);
      g.input(0, { i: 5, off: 0 });
      expect(g.pad(0).grades[5]).toBe('.');
      toSong(g, cue.t + OK_MS + GRACE_MS + 1_000);
      g.input(0, { i: 5, off: 0 });
      expect(g.pad(0).grades[5]).toBe('m');
    });
  });

  it('counts each cue once, however often the tap is sent', () => {
    playGame(conductor, 2, (g) => {
      const cue = chartOf(g).parts[0]![0]!;
      toSong(g, cue.t + 100);
      g.input(0, { i: 0, off: 100 });
      g.input(0, { i: 0, off: 0 });
      expect(g.pad(0).grades[0]).toBe('g');
      expect(g.pad(0).streak).toBe(1);
    });
  });

  it('mashing costs points and breaks the streak', () => {
    playGame(conductor, 2, (g) => {
      const chart = chartOf(g);
      for (let i = 0; i < 4; i++) {
        toSong(g, chart.parts[0]![i]!.t);
        g.input(0, { i, off: 0 });
      }
      const before = g.pad(0).score;
      expect(g.pad(0).streak).toBe(4);
      g.input(0, { stray: true });
      expect(g.pad(0).streak).toBe(0);
      expect(g.pad(0).bestStreak).toBe(4);
      expect(g.pad(0).score).toBeLessThan(before);
    });
  });

  it('keeps the hits after a missed cue as the streak once the miss is known', () => {
    playGame(conductor, 2, (g) => {
      const part = chartOf(g).parts[0]!;
      for (const i of [0, 1, 3, 4, 5]) {
        toSong(g, part[i]!.t);
        g.input(0, { i, off: 0 });
      }
      toSong(g, part[2]!.t + OK_MS + GRACE_MS + 1_500);
      expect(g.pad(0).grades.slice(0, 6)).toBe('ppmppp');
      expect(g.pad(0).streak).toBe(3);
      expect(g.pad(0).bestStreak).toBe(3);
    });
  });

  it('counts a tap that arrives at the very end of its allowance', () => {
    playGame(conductor, 2, (g) => {
      const cue = chartOf(g).parts[0]![0]!;
      toSong(g, cue.t + OK_MS + GRACE_MS + 390);
      g.input(0, { i: 0, off: OK_MS });
      expect(g.pad(0).grades[0]).toBe('o');
    });
  });

  it('ignores stray taps before the first beat', () => {
    playGame(conductor, 2, (g) => {
      g.input(0, { stray: true });
      playPart(g, [0]);
      finish(g);
      expect(g.scores!.p1).toBe(MAX_SCORE);
    });
  });

  it('marks cues nobody answered as misses and shows the crowd cooling', () => {
    playGame(conductor, 2, (g) => {
      toSong(g, 15_000);
      expect(g.pad(0).grades.startsWith('mmm')).toBe(true);
      expect(g.tv().hype).toBe(0);
      expect(g.tv().phase).toBe('play');
    });
  });

  it('plays an encore before the results', () => {
    playGame(conductor, 2, (g) => {
      toSong(g, chartOf(g).lengthMs + OK_MS + GRACE_MS + 500);
      expect(g.tv().phase).toBe('encore');
      expect(g.scores).toBeNull();
      g.advance(g.tv().endsAt - g.now());
      expect(g.scores).toEqual({ p1: 0, p2: 0 });
    });
  });

  it('a player who leaves keeps their seat on stage, and the score they had in the results', () => {
    playGame(conductor, 3, (g) => {
      playPart(g, [0, 1, 2]);
      g.leave(1);
      expect(g.tv().lineup.map((seat) => seat.gone)).toEqual([false, true, false]);
      g.input(1, { stray: true });
      finish(g);
      expect(g.scores).toEqual({ p1: MAX_SCORE, p2: MAX_SCORE, p3: MAX_SCORE });
    });
  });

  it('ends at once when the last player leaves', () => {
    playGame(conductor, 1, (g) => {
      g.leave(0);
      expect(g.scores).toEqual({ p1: 0 });
    });
  });
});
