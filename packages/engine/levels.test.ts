import { describe, expect, it } from 'vitest';
import { game, hold, tap } from '.';
import type { SavedGame } from './runtime';
import { playGame } from './testing';

const LEVELS = [
  { id: 'short', name: 'Short', is: { length: 10, playMs: 1_000, speed: 1 } },
  { id: 'long', name: 'Long', is: { length: 50, playMs: 3_000, speed: 2 } },
];

interface Runner {
  x: number;
  running: boolean;
}

/** A track as long as its level says, run at the level's speed for the level's time. */
const runners = (levels = LEVELS) =>
  game({ id: 'runners', name: 'Runners', blurb: '', players: [1, 8] })
    .levels(levels)
    .world(({ length, speed }) => ({
      map: () => ({ length }),
      spawn: (): Runner => ({ x: 0, running: false }),
      physics: {
        stepMs: 100,
        step({ bodies }) {
          for (const body of Object.values(bodies)) if (body.running) body.x += speed;
        },
      },
    }))
    .round(({ playMs }) => ({ count: 2, readyMs: 500, playMs, outroMs: 500, score: (body) => body.x }))
    .control('run', hold('Hold to run', 'Running'), (body, held) => {
      body.running = held;
    })
    .build({ tv: ({ map, bodies }, { round }) => ({ map, round, bodies }) });

/** One question, worth what its level says, answered in the level's time. */
const quiz = game({ id: 'quiz', name: 'Quiz', blurb: '', players: [2, 4] })
  .levels([
    { id: 'easy', name: 'Easy', is: { worth: 1, ms: 1_000 } },
    { id: 'hard', name: 'Hard', is: { worth: 5, ms: 200 } },
  ])
  .table(({ worth }) => ({
    deal: (): { worth: number; answered: string[] } => ({ worth, answered: [] }),
    score: (table, id) => (table.answered.includes(id) ? table.worth : 0),
  }))
  .phases(({ ms }) => ({
    ask: { ms, controls: ['answer'], acts: (table, players) => players.filter((p) => !table.answered.includes(p)), next: () => 'results' },
  }))
  .control('answer', tap('Answer'), (table, id) => void table.answered.push(id))
  .build({ tv: (table) => table, phone: () => ({}) });

describe('a game with levels', () => {
  it('tells the console their ids and names, and nothing of what they are', () => {
    expect(runners().levels).toEqual([
      { id: 'short', name: 'Short' },
      { id: 'long', name: 'Long' },
    ]);
  });

  it('is the first level for a room that picked none, or one the game does not have', () => {
    for (const level of [undefined, 'short', 'no-such-level']) {
      playGame(runners(), 1, (g) => expect(g.tv().map).toEqual({ length: 10 }), { level });
    }
  });

  it('makes its world and its round from the picked level, in every round', () => {
    const played = playGame(
      runners(),
      1,
      (g) => {
        expect(g.tv().map).toEqual({ length: 50 });
        g.input(0, { control: 'run', value: true, at: 1 });
        g.advance(500 + 3_000 + 500);
        // The second round is the same level, in a new world of it.
        expect(g.tv()).toMatchObject({ round: 2, map: { length: 50 } });
        g.advance(500 + 3_000 + 500);
      },
      { level: 'long' },
    );
    // 30 steps of 2 and 5 more in the outro; nobody runs in the second round until the phone says so again.
    expect(played.scores!.p1).toBe(35 * 2);
  });

  it('has the same controls on every level', () => {
    for (const level of ['short', 'long']) {
      playGame(runners(), 1, (g) => expect(g.pad(0)).toMatchObject({ held: [] }), { level });
    }
    expect(Object.keys(runners().controls)).toEqual(['run']);
  });

  it('makes a table and its phases from the picked level too', () => {
    const easy = playGame(quiz, 2, (g) => {
      g.input(0, { control: 'answer', value: true, at: 1, turn: 1 });
      g.advance(999);
      expect(g.scores).toBeNull();
      g.advance(1);
    });
    expect(easy.scores).toEqual({ p1: 1, p2: 0 });

    const hard = playGame(
      quiz,
      2,
      (g) => {
        g.input(0, { control: 'answer', value: true, at: 1, turn: 1 });
        g.advance(200);
      },
      { level: 'hard' },
    );
    expect(hard.scores).toEqual({ p1: 5, p2: 0 });
  });

  it('goes on with a game saved before it had levels as its first', () => {
    let saved: SavedGame | null = null;
    playGame(runners(), 1, (g) => void (saved = structuredClone(g.save())));
    delete (saved!.state as { level?: string }).level;
    const resumed = playGame(runners(), saved!, (g) => {
      g.advance(600);
      expect(g.tv().map).toEqual({ length: 10 });
      g.input(0, { control: 'run', value: true, at: 1 });
      g.advance(60_000);
    });
    expect(resumed.scores!.p1).toBeGreaterThan(0);
  });

  it('needs a level, and no two with one id', () => {
    expect(() => runners([])).toThrow('runners: a game with levels needs one');
    expect(() => runners([LEVELS[0]!, LEVELS[0]!])).toThrow('runners: two levels are named "short"');
  });

  it('is unchanged for a game that names none', () => {
    const plain = game({ id: 'plain', name: 'Plain', blurb: '', players: [1, 2] })
      .world({ spawn: () => ({ taps: 0 }) })
      .round({ readyMs: 0, playMs: 1_000, outroMs: 0, score: (body) => body.taps })
      .control('tap', tap('Tap'), (body) => void body.taps++)
      .build({ tv: (world) => world });
    expect(plain.levels).toBeUndefined();
    const played = playGame(
      plain,
      1,
      (g) => {
        g.advance(10);
        g.input(0, { control: 'tap', value: true, at: 1 });
        g.advance(1_000);
      },
      { level: 'anything' },
    );
    expect(played.scores).toEqual({ p1: 1 });
  });
});
