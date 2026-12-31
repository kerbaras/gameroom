import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import type { ControlInput } from '@tapup/engine';
import { LEVELS, STEP_MS, heightOf, runMs, stepFlyer, updraft, type Flyer, type Mark } from './logic';

type Game = Parameters<Parameters<typeof playGame<unknown, ControlInput, TvView, unknown>>[2]>[0];
interface TvView {
  startsAt: number;
  t: number;
  course: Mark[];
  flyers: Record<string, Flyer>;
}

const climb = (hold: boolean, at: number): ControlInput => ({ control: 'climb', value: hold, at });

const READY = 4_000;
const [BREEZE, NARROWS, QUAKE] = LEVELS.map((level) => level.is) as [(typeof LEVELS)[0]['is'], (typeof LEVELS)[1]['is'], (typeof LEVELS)[2]['is']];
const { gates: GATES } = BREEZE;
const RUN_MS = runMs(BREEZE);
const PHOTO = 2_500;
const WHOLE_RUN = READY + RUN_MS + PHOTO;

/** Flies player `i` at the next mark ahead, deciding every `everyMs` and reaching the server `lagMs` late. */
function autopilot(g: Game, i: number, everyMs: number, lagMs = 0) {
  const id = g.players[i]!.id;
  let clock = 0;
  const pending: Array<{ due: number; hold: boolean; at: number }> = [];
  return () => {
    const { flyers, course } = g.tv();
    const f = flyers[id];
    const mark = f && course[f.next];
    if (f && mark) {
      // Aim for where the plane will be once it has stopped, not where it is.
      const coast = f.y + f.v * 0.25;
      pending.push({ due: g.now() + lagMs, hold: coast < heightOf(mark, g.tv().t), at: ++clock });
    }
    while (pending[0] && pending[0].due <= g.now()) {
      const { hold, at } = pending.shift()!;
      g.input(i, climb(hold, at));
    }
    g.advance(everyMs);
  };
}

function flyWith(seed: number, lagMs: number, players = 2, level?: string) {
  return playGame(
    updraft,
    players,
    (g) => {
      g.advance(READY);
      const pilot = autopilot(g as unknown as Game, 0, 100, lagMs);
      while (g.scores === null && g.now() < 1_000_000 + 2 * WHOLE_RUN) pilot();
    },
    { seed, level },
  );
}

describe('Updraft', () => {
  it('holding climbs, letting go sinks, and nothing moves before take-off', () => {
    playGame(updraft, 2, (g) => {
      g.input(0, climb(true, 1));
      g.advance(READY - 100);
      expect(g.tv().flyers.p1!.y).toBe(0.5);
      g.advance(100 + 1_000);
      const up = g.tv().flyers.p1!.y;
      expect(up).toBeGreaterThan(0.6);
      expect(g.tv().flyers.p2!.y).toBeLessThan(0.4);
      expect(g.pad(0)).toMatchObject({ held: ['climb'] });

      g.input(0, climb(false, 2));
      g.advance(1_500);
      expect(g.tv().flyers.p1!.y).toBeLessThan(up);
    });
  });

  it('planes stop at the floor and the ceiling', () => {
    playGame(updraft, 2, (g) => {
      g.input(0, climb(true, 1));
      g.advance(READY + 2_900);
      expect(g.tv().flyers.p1).toMatchObject({ y: 0.96, v: 0 });
      expect(g.tv().flyers.p2).toMatchObject({ y: 0.04, v: 0 });
    });
  });

  it('a hold change that arrives after a newer one is dropped', () => {
    playGame(updraft, 2, (g) => {
      g.advance(READY);
      g.input(0, climb(false, 20)); // the release, sent second
      g.input(0, climb(true, 10)); // the press, sent first, overtaken on the way
      expect(g.pad(0)).toMatchObject({ held: [] });
      g.input(0, climb(true, 30));
      expect(g.pad(0)).toMatchObject({ held: ['climb'] });
    });
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('seed %i: every gate can be threaded, and a plane left alone scores far less', (seed) => {
    const game = flyWith(seed, 0);
    const { p1, p2 } = game.scores!;
    // 18 gates with the streak bonus are 320; stars are extra.
    expect(p1).toBeGreaterThanOrEqual(320);
    expect(p2).toBeLessThan(p1! / 3);
  });

  it('a quarter second of lag still gets a careful pilot through most gates', () => {
    for (const seed of [1, 2, 3, 4]) {
      const game = flyWith(seed, 250);
      expect(game.scores!.p1).toBeGreaterThanOrEqual(10 * (GATES - 3));
    }
  });

  it('clipping a gate costs the streak and nothing else', () => {
    playGame(updraft, 2, (g) => {
      g.advance(READY);
      const gates = g.tv().course.filter((m) => m.half > 0);
      const pilot = autopilot(g as unknown as Game, 0, 100);
      while (g.tv().flyers.p1!.streak < 2) pilot();
      const before = g.tv().flyers.p1!;
      expect(before.bumps).toBe(0);
      // Dive to the floor and stay there through the next gate.
      g.input(0, climb(false, 1_000_000));
      const nextGate = gates[before.streak]!;
      g.advance(g.tv().startsAt + nextGate.at + 200 - g.now());
      const after = g.tv().flyers.p1!;
      expect(after).toMatchObject({ streak: 0, bumps: 1 });
      expect(after.score).toBeGreaterThanOrEqual(before.score);
    });
  });

  it('the course has a star between every two gates and none before the first', () => {
    playGame(updraft, 8, (g) => {
      const { course } = g.tv();
      expect(course.map((m) => m.half > 0)).toEqual(Array.from({ length: 2 * GATES - 1 }, (_, i) => i % 2 === 0));
      expect(course.map((m) => m.at)).toEqual([...course.map((m) => m.at)].sort((a, b) => a - b));
    });
  });

  it('planes fly in a line, the first player in front, closer together in a full room', () => {
    playGame(updraft, 3, (g) => {
      expect(Object.values(g.tv().flyers).map((f) => f.lead)).toEqual([800, 400, 0]);
    });
    playGame(updraft, 8, (g) => {
      expect(Object.values(g.tv().flyers).map((f) => f.lead)).toEqual([1600, 1371, 1143, 914, 686, 457, 229, 0]);
    });
  });

  it('planes too close along the line to be told apart start at different heights', () => {
    for (const count of [2, 5, 6, 7, 8]) {
      playGame(updraft, count, (g) => {
        const flyers = Object.values(g.tv().flyers);
        for (const [i, a] of flyers.entries()) {
          for (const b of flyers.slice(i + 1)) {
            if (Math.abs(a.lead - b.lead) < 400) expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(0.2);
          }
        }
        // The line stays centred, so nobody starts nearer the first gate than the rest.
        expect(flyers.reduce((sum, f) => sum + f.y, 0) / count).toBeCloseTo(0.5, 1);
      });
    }
  });

  it('the TV flying a plane on its own lands where the server does', () => {
    playGame(
      updraft,
      2,
      (g) => {
        g.advance(READY + 1_000);
        g.input(0, climb(true, 1));
        const from = g.tv();
        const mine: Flyer = { ...from.flyers.p1! };
        g.advance(5_000);
        const to = g.tv();
        for (let t = from.t; t < to.t; t += STEP_MS) stepFlyer(mine, from.course, t);
        expect(mine).toEqual(to.flyers.p1);
      },
      { seed: 9 },
    );
  });

  it('ends on the clock with the scores, and goes on without a player who left', () => {
    const game = playGame(updraft, 3, (g) => {
      g.advance(READY + 5_000);
      g.leave(1);
      expect(Object.keys(g.tv().flyers)).toEqual(['p1', 'p3']);
      g.input(1, climb(true, 5));
      g.advance(RUN_MS);
      expect(g.scores).not.toBeNull();
    });
    expect(Object.keys(game.scores!)).toEqual(['p1', 'p3']);
  });

  it('the phone is a wordless controller: the score and the streak are on the TV only', () => {
    playGame(updraft, 2, (g) => {
      g.advance(READY);
      const pilot = autopilot(g as unknown as Game, 0, 100);
      while (g.tv().flyers.p1!.streak < 2) pilot();
      expect(g.tv().flyers.p1!.score).toBeGreaterThan(0);
      const pad = g.pad(0);
      expect(pad.big).toBeUndefined();
      expect(pad.note).toBeUndefined();
    });
  });

  it('a flyer whose phone dropped mid-hold lets go and sinks, and climbs again once the phone is back', () => {
    playGame(updraft, 2, (g) => {
      g.advance(READY + 1_000);
      g.input(1, climb(true, 1));
      g.advance(500);
      const high = g.tv().flyers.p2!.y;
      g.connection(1, false);
      expect(g.tv().flyers.p2!.hold).toBe(false);
      g.advance(3_000);
      expect(g.tv().flyers.p2!.y).toBeLessThan(high);

      g.connection(1, true);
      expect(g.pad(1)).toMatchObject({ held: [] });
      g.input(1, climb(true, 2));
      expect(g.tv().flyers.p2!.hold).toBe(true);
    });
  });

  it('drops input that fails the schema', () => {
    playGame(updraft, 2, (g) => {
      g.rawInput(0, { control: 'climb', value: 'yes', at: 1 });
      g.rawInput(0, { control: 'climb', value: true });
      g.rawInput(0, { control: 'dive', value: true, at: 1 });
      g.rawInput(0, { control: 'climb', value: true, at: -4 });
      g.rawInput(0, null);
      expect(g.pad(0)).toMatchObject({ held: [] });
    });
  });

  describe('levels', () => {
    it('names three courses for the console, and a room that picks none flies the first', () => {
      expect(updraft.levels).toEqual([
        { id: 'breeze', name: 'Breeze' },
        { id: 'narrows', name: 'Narrows' },
        { id: 'quake', name: 'Quake' },
      ]);
      const course = (level?: string) => playGame(updraft, 2, () => {}, { level }).tv().course;
      expect(course()).toEqual(course('breeze'));
      expect(course('no-such-level')).toEqual(course('breeze'));
    });

    it.each([
      ['breeze', BREEZE],
      ['narrows', NARROWS],
      ['quake', QUAKE],
    ])('%s has its own gates and its own length, and ends on its own clock', (level, is) => {
      const game = playGame(
        updraft,
        2,
        (g) => {
          const gates = g.tv().course.filter((m) => m.half > 0);
          expect(gates).toHaveLength(is.gates);
          expect(gates[0]!.half).toBeCloseTo(is.wide);
          expect(gates.at(-1)!.half).toBeCloseTo(is.narrow);
          expect(gates[1]!.at - gates[0]!.at).toBe(is.everyMs);
          expect(gates.every((m) => (m.sway ?? 0) === is.sway)).toBe(true);
          g.advance(READY + runMs(is) + PHOTO - 1);
          expect(g.scores).toBeNull();
          g.advance(1);
        },
        { level },
      );
      expect(game.scores).not.toBeNull();
    });

    it('each course is harder than the one before, and none asks for more than a careful pilot can do', () => {
      const bumps = (level: string, lagMs: number) => [1, 2, 3, 4].reduce((sum, seed) => sum + flyWith(seed, lagMs, 2, level).tv().flyers.p1!.bumps, 0);
      const levels = LEVELS.map((level) => level.id);
      expect(levels.map((level) => bumps(level, 0))).toEqual([0, 0, 0]);
      const late = levels.map((level) => bumps(level, 250));
      expect(late).toEqual([...late].sort((a, b) => a - b));
      expect(new Set(late).size).toBe(3);
    });

    it('a swaying gate is threaded where it is when the flyer gets there, not where it started', () => {
      const mark: Mark = { at: 2_000, y: 0.5, half: 0.1, sway: 0.2 };
      // The moment the opening is at its highest.
      const t = Array.from({ length: 150 }, (_, i) => i * STEP_MS).reduce((best, at) => (heightOf(mark, at) > heightOf(mark, best) ? at : best));
      const flyer = (y: number): Flyer => ({ y, v: 0, hold: false, lead: mark.at - t, score: 0, streak: 0, next: 0, bumps: 0, bumpedAt: -1 });
      const [high, level] = [flyer(0.7), flyer(0.5)];
      stepFlyer(high, [mark], t - STEP_MS);
      stepFlyer(level, [mark], t - STEP_MS);
      expect(high).toMatchObject({ streak: 1, bumps: 0 });
      expect(level).toMatchObject({ streak: 0, bumps: 1 });
    });
  });
});
