import { describe, expect, it } from 'vitest';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { ENCORE_MS, GOOD_MS, GRACE_MS, LEVELS, MAX_SCORE, OK_MS, PERFECT_MS, conductor, cueFor, gradeOf, scoreOf, type Part, type TvView } from './logic';
import { AS_WRITTEN, INSTRUMENTS, SONGS, buildChart, sectionAt, soloBars, type Chart } from './song';

type Game = Played<ControlInput, TvView, PhoneView>;

const chartOf = (g: Game): Chart => buildChart(g.tv().song, g.tv().lineup.map((seat) => seat.instrument), g.tv().arrangement);
/** Moves the clock to `t` ms into the song. */
const toSong = (g: Game, t: number) => g.advance(g.tv().startsAt + t - g.now());
/** A thumb down `late` ms before the server hears of it. */
const tap = (g: Game, player: number, late = 0) => g.input(player, { control: 'play', value: true, at: g.now() - late });
const grades = (g: Game, player: number) => g.tv().grades[g.players[player]!.id]!;
const streak = (g: Game, player: number) => g.tv().streak[g.players[player]!.id]!;
const score = (g: Game, player: number) => g.tv().scores[g.players[player]!.id]!;
/** Plays one player's whole part, every tap `off` ms from its cue and delivered `lag` ms after it was made. */
function playPart(g: Game, players: number[], off = 0, lag = 0) {
  const chart = chartOf(g);
  const taps = players
    .flatMap((player) => chart.parts[player]!.map((cue) => ({ player, at: cue.t + off + lag })))
    .sort((a, b) => a.at - b.at);
  for (const { player, at } of taps) {
    toSong(g, at);
    tap(g, player, lag);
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

  it('gives a tap to the nearest cue still open', () => {
    const cues = [0, 300, 600].map((t) => ({ t, n: 0 }));
    expect(cueFor(cues, '...', 160)).toBe(1);
    expect(cueFor(cues, '.p.', 160)).toBe(0);
    expect(cueFor(cues, 'pp.', 160)).toBeUndefined();
    expect(cueFor(cues, '...', 600 + OK_MS + 1)).toBeUndefined();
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
        expect(g.pad(i).scene).toMatchObject({ slot: i, song: g.tv().song, instruments: lineup.map((seat) => seat.instrument) } satisfies Partial<Part>);
        expect(lineup[i]!.id).toBe(p.id);
      });
    });
  });

  it('a band that hits every cue gets a full score and the song ends itself', () => {
    playGame(conductor, ['Ann', 'Bob', 'Cy'], (g) => {
      playPart(g, [0, 1, 2]);
      expect(g.tv().hype).toBe(1);
      expect(streak(g, 0)).toBe(chartOf(g).parts[0]!.length);
      finish(g);
      expect(g.scores).toEqual({ p1: MAX_SCORE, p2: MAX_SCORE, p3: MAX_SCORE });
    });
  });

  it('ranks the clean player over the sloppy one, and a player who never taps scores nothing', () => {
    playGame(conductor, ['Ann', 'Bob', 'Cy'], (g) => {
      const chart = chartOf(g);
      const taps = [
        ...chart.parts[0]!.map((cue) => ({ player: 0, at: cue.t + 20 })),
        ...chart.parts[1]!.map((cue) => ({ player: 1, at: cue.t + 100 })),
      ].sort((a, b) => a.at - b.at);
      for (const { player, at } of taps) {
        toSong(g, at);
        tap(g, player);
      }
      finish(g);
      expect(g.scores).toEqual({ p1: MAX_SCORE, p2: 700, p3: 0 });
    });
  });

  it('counts a tap made on time that arrives late over a slow link', () => {
    playGame(conductor, 2, (g) => {
      playPart(g, [0], 10, 2_000);
      finish(g);
      expect(g.scores!.p1).toBe(MAX_SCORE);
    });
  });

  it('drops a tap that took longer to arrive than the band waits', () => {
    playGame(conductor, 2, (g) => {
      const cue = chartOf(g).parts[0]![5]!;
      toSong(g, cue.t + OK_MS + GRACE_MS + 1_000);
      tap(g, 0, OK_MS + GRACE_MS + 1_000);
      expect(grades(g, 0)[5]).toBe('m');
    });
  });

  it('counts each cue once', () => {
    playGame(conductor, 2, (g) => {
      toSong(g, chartOf(g).parts[0]![0]!.t + 100);
      tap(g, 0);
      tap(g, 0, 100);
      expect(grades(g, 0)[0]).toBe('g');
    });
  });

  it('mashing costs points and breaks the streak', () => {
    playGame(conductor, 2, (g) => {
      const part = chartOf(g).parts[0]!;
      for (const cue of part.slice(0, 4)) {
        toSong(g, cue.t);
        tap(g, 0);
      }
      const before = score(g, 0);
      expect(streak(g, 0)).toBe(4);
      // Halfway through the first gap no cue reaches.
      const gap = part.findIndex((cue, i) => i >= 3 && part[i + 1]!.t - cue.t > 2 * OK_MS);
      for (const cue of part.slice(4, gap + 1)) {
        toSong(g, cue.t);
        tap(g, 0);
      }
      toSong(g, Math.round((part[gap]!.t + part[gap + 1]!.t) / 2));
      tap(g, 0);
      expect(streak(g, 0)).toBe(0);
      expect(before).toBeGreaterThan(0);
    });
  });

  it('keeps the hits after a missed cue as the streak once the miss is known', () => {
    playGame(conductor, 2, (g) => {
      const part = chartOf(g).parts[0]!;
      for (const i of [0, 1, 3, 4, 5]) {
        toSong(g, part[i]!.t);
        tap(g, 0);
      }
      toSong(g, part[2]!.t + OK_MS + GRACE_MS + 1_500);
      expect(grades(g, 0).slice(0, 6)).toBe('ppmppp');
      expect(streak(g, 0)).toBe(3);
    });
  });

  it('counts a tap that arrives at the very end of its allowance', () => {
    playGame(conductor, 2, (g) => {
      const cue = chartOf(g).parts[0]![0]!;
      toSong(g, cue.t + OK_MS + GRACE_MS + 390);
      tap(g, 0, GRACE_MS + 390);
      expect(grades(g, 0)[0]).toBe('o');
    });
  });

  it('ignores stray taps before the first beat', () => {
    playGame(conductor, 2, (g) => {
      tap(g, 0);
      playPart(g, [0]);
      finish(g);
      expect(g.scores!.p1).toBe(MAX_SCORE);
    });
  });

  it('marks cues nobody answered as misses and shows the crowd cooling', () => {
    playGame(conductor, 2, (g) => {
      toSong(g, 15_000);
      expect(grades(g, 0).startsWith('mmm')).toBe(true);
      expect(g.tv().hype).toBe(0);
    });
  });

  it('plays an encore before the results', () => {
    playGame(conductor, 2, (g) => {
      toSong(g, chartOf(g).lengthMs + OK_MS + GRACE_MS + 500);
      expect(g.now()).toBeGreaterThanOrEqual(g.tv().finishAt);
      expect(g.scores).toBeNull();
      g.advance(g.tv().endsAt - g.now());
      expect(g.scores).toEqual({ p1: 0, p2: 0 });
    });
  });

  it('a player who leaves keeps their seat on stage but scores nothing for a part they did not play', () => {
    playGame(conductor, 3, (g) => {
      g.leave(1);
      expect(g.tv().lineup.map((seat) => seat.id)).toEqual(['p1', undefined, 'p3']);
      tap(g, 1);
      playPart(g, [0, 2]);
      finish(g);
      expect(g.scores).toEqual({ p1: MAX_SCORE, p3: MAX_SCORE });
    });
  });

  it('ranks a player who left with the score they had', () => {
    playGame(conductor, 2, (g) => {
      playPart(g, [0, 1]);
      g.leave(1);
      finish(g);
      expect(g.scores).toEqual({ p1: MAX_SCORE });
      expect(g.left).toEqual({ p2: MAX_SCORE });
    });
  });

  it('ends early when the last player leaves', () => {
    playGame(conductor, 1, (g) => {
      g.leave(0);
      g.advance(ENCORE_MS);
      expect(g.scores).toEqual({});
    });
  });
});

describe('Conductor levels', () => {
  const headliner = LEVELS[1]!.is.arrangement;
  const slots = INSTRUMENTS.map((_, i) => i);

  it('starts with the game as it always was', () => {
    expect(conductor.levels?.map(({ id, name }) => [id, name])).toEqual([['open-mic', 'Open Mic'], ['headliner', 'Headliner'], ['lights-out', 'Lights Out']]);
    playGame(conductor, 3, (g) => {
      expect(g.tv()).toMatchObject({ stage: 'dusk', arrangement: AS_WRITTEN });
      expect(chartOf(g)).toEqual(buildChart(g.tv().song, g.tv().lineup.map((seat) => seat.instrument)));
    });
  });

  it('goes on as Open Mic with a gig saved before there were levels', () => {
    playGame(conductor, 2, (g) => {
      g.advance(100);
      const saved = JSON.parse(JSON.stringify(g.save()), (key, value) => (key === 'stage' || key === 'arrangement' ? undefined : value));
      playGame(conductor, saved, (old) => {
        // The screens hear nothing new until the song is under way.
        old.advance(g.tv().startsAt + 500 - old.now());
        expect(old.tv()).toMatchObject({ stage: 'dusk', arrangement: AS_WRITTEN });
        expect(chartOf(old)).toEqual(chartOf(g));
        finish(old);
        expect(old.scores).toEqual({ [g.players[0]!.id]: 0, [g.players[1]!.id]: 0 });
      }, { startAt: g.now() });
    });
  });

  it('plays every song faster and no part quieter as the headliner', () => {
    SONGS.forEach((song, i) => {
      const written = buildChart(i, slots);
      const busy = buildChart(i, slots, headliner);
      expect(busy.song.name).toBe(song.name);
      expect(busy.lengthMs).toBeLessThan(written.lengthMs);
      busy.parts.forEach((cues, slot) => {
        expect(cues.length).toBeGreaterThan(written.parts[slot]!.length);
        // An eighth note apart at the least, and still one last note together.
        for (let k = 1; k < cues.length; k++) expect(cues[k]!.t - cues[k - 1]!.t).toBeGreaterThanOrEqual(Math.floor(busy.barMs / 8) - 1);
        expect(cues.filter(({ t }) => t >= busy.lengthMs - busy.barMs - 1)).toHaveLength(1);
      });
    });
  });

  it.each(LEVELS)('$name: a band that hits every cue gets a full score, and the phone has the chart the TV has', ({ id }) => {
    playGame(conductor, 2, (g) => {
      const part = g.pad(0)!.scene as Part;
      expect(buildChart(part.song, part.instruments, part.arrangement)).toEqual(chartOf(g));
      playPart(g, [0, 1]);
      finish(g);
      expect(g.scores).toEqual({ [g.players[0]!.id]: MAX_SCORE, [g.players[1]!.id]: MAX_SCORE });
    }, { level: id });
  });

  it('only turns the lights out on the last one: the song is the one written', () => {
    playGame(conductor, 2, (g) => expect(g.tv()).toMatchObject({ stage: 'dark', arrangement: AS_WRITTEN }), { level: 'lights-out' });
  });
});
