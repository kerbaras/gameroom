import { describe, expect, it } from 'vitest';
import { game, pick, swipe, tap, type ControlInput } from '.';
import { playGame } from './testing';

interface Table {
  order: string[];
  turn: number;
  moved: boolean;
  said: string[];
}

/** Two rounds of taking turns: the player whose turn it is says a word, or runs out of time. */
const words = () =>
  game({ id: 'words', name: 'Words', blurb: '', players: [2, 4] })
    .table({
      deal: (players): Table => ({ order: players.map((p) => p.id), turn: 0, moved: false, said: [] }),
      score: ({ said }, id) => said.filter((word) => word.startsWith(id)).length,
      leave(table, id) {
        table.order = table.order.filter((p) => p !== id);
        table.turn %= table.order.length || 1;
      },
    })
    .phases({
      say: {
        ms: 1_000,
        controls: ['word'],
        acts: ({ order, turn, moved }) => (moved ? [] : [order[turn]!]),
        start: (table) => void (table.moved = false),
        end: (table) => void (table.turn = (table.turn + 1) % table.order.length),
        next: ({ said }) => (said.length < 3 ? 'say' : 'show'),
      },
      show: { ms: 500, next: () => 'results' },
    })
    .control('word', pick('Say it'), (table, id, word) => {
      table.said.push(`${id}:${word}`);
      table.moved = true;
    })
    .build({
      tv: ({ said }, { phase, deadline }) => ({ said: [...said], phase, deadline }),
      phone: (_, id) => ({ options: [{ id: 'hi', label: 'Hi' }, { id: `only-${id}`, label: 'Mine' }] }),
    });

const word = (value: string, turn: number): ControlInput => ({ control: 'word', value, at: 1, turn });

describe('a game with a table', () => {
  it('lets only the players who act use the controls, and moves on as soon as they have', () => {
    playGame(words(), 2, (g) => {
      expect([g.pad(0).done, g.pad(1).done]).toEqual([false, true]);
      g.input(1, word('hi', 1));
      expect(g.tv().said).toEqual([]);
      g.input(0, word('hi', 1));
      expect(g.tv()).toMatchObject({ said: ['p1:hi'], phase: 'say', deadline: g.now() + 1_000 });
      expect([g.pad(0).done, g.pad(1).done]).toEqual([true, false]);
    });
  });

  it('drops an input meant for a phase that is over, and one that arrives twice', () => {
    playGame(words(), 2, (g) => {
      g.input(0, word('hi', 1));
      g.input(0, word('hi', 1));
      g.input(1, word('hi', 1));
      g.rawInput(1, { control: 'word', value: 'hi', at: 1 });
      expect(g.tv().said).toEqual(['p1:hi']);
      g.input(1, word('hi', 2));
      expect(g.tv().said).toEqual(['p1:hi', 'p2:hi']);
    });
  });

  it('takes only an answer it offered to that player', () => {
    playGame(words(), 2, (g) => {
      g.input(0, word('made up', 1));
      g.input(0, word('only-p2', 1));
      expect(g.tv().said).toEqual([]);
      g.input(0, word('only-p1', 1));
      expect(g.tv().said).toEqual(['p1:only-p1']);
    });
  });

  it('passes when the time runs out, and runs a phase nobody acts in for its whole time', () => {
    const { scores } = playGame(words(), 2, (g) => {
      g.advance(1_000);
      for (const [i, turn] of [[1, 2], [0, 3], [1, 4]] as const) g.input(i, word('hi', turn));
      expect(g.tv().phase).toBe('show');
      expect(g.pad(0)).toMatchObject({ use: [], done: true });
      g.advance(499);
      expect(g.scores).toBeNull();
      g.advance(1);
    });
    expect(scores).toEqual({ p1: 1, p2: 2 });
  });

  it('goes straight past a phase whose players have nothing left to do', () => {
    const base = { ms: 1_000, controls: ['go'] };
    const def = game({ id: 'x', name: '', blurb: '', players: [2, 2] })
      .table({ deal: () => ({ asked: 0 }), score: () => 0 })
      .phases({
        first: { ...base, acts: ({ asked }, players) => (asked ? [] : players), next: () => 'skipped' },
        skipped: { ...base, acts: () => [], next: () => 'last' },
        last: { ms: 1_000, next: () => 'results' },
      })
      .control('go', tap('Go'), (table) => void (table.asked += 1))
      .build({ tv: (_, { phase }) => ({ phase }), phone: () => ({}) });
    playGame(def, 2, (g) => {
      g.input(0, { control: 'go', value: true, at: 1, turn: 1 });
      expect(g.tv().phase).toBe('last');
    });
  });

  it('hands the turn on when its player leaves, and ends with one player left', () => {
    const { scores } = playGame(words(), 3, (g) => {
      g.leave(0);
      expect(g.pad(1).done).toBe(false);
      g.input(1, word('hi', 1));
      g.leave(2);
    });
    expect(scores).toEqual({ p2: 1 });
  });

  it('refuses a phase with a control nobody declared, or more than two', () => {
    const table = { deal: () => ({}), score: () => 0 };
    const build = (controls: string[]) =>
      game({ id: 'x', name: '', blurb: '', players: [2, 2] })
        .table(table)
        .phases({ only: { ms: 1, controls, next: () => 'results' } })
        .control('a', tap('A'), () => {})
        .control('b', tap('B'), () => {})
        .control('c', tap('C'), () => {})
        .control('s', swipe('S'), () => {})
        .build({ tv: () => ({}), phone: () => ({}) });
    expect(() => build(['a', 'nope'])).toThrow('no control named "nope"');
    expect(() => build(['a', 'b', 'c'])).toThrow('at most 2 controls');
    // A swipe and a tap share one touch area, which leaves room for one more.
    expect(() => build(['s', 'a', 'b'])).not.toThrow();
    expect(() => build(['s', 'a', 'b', 'c'])).toThrow('at most 2 controls');
  });
});
