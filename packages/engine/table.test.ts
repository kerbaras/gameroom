import { describe, expect, it } from 'vitest';
import { AWAY_MS, game, LATE_MS, peek, pick, swipe, tap, write, type ControlInput } from '.';
import { lookAhead } from './Controller';
import { playGame } from './testing';

interface Table {
  order: string[];
  turn: number;
  moved: boolean;
  said: string[];
}

/** Two rounds of taking turns: the player whose turn it is says a word, or runs out of time. */
const words = (kept?: () => number) =>
  game({ id: 'words', name: 'Words', blurb: '', players: [2, 4] })
    .table({
      deal: (players): Table => ({ order: players.map((p) => p.id), turn: 0, moved: false, said: [] }),
      score: ({ said }, id) => said.filter((word) => word.startsWith(id)).length,
      kept,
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

  it('ranks a player who left with the score they had', () => {
    const { scores, left } = playGame(words(), 3, (g) => {
      g.input(0, word('hi', 1));
      g.leave(0);
      g.input(2, word('hi', 2));
      g.leave(1);
    });
    expect(scores).toEqual({ p3: 1 });
    expect(left).toEqual({ p1: 1, p2: 0 });
  });

  it('ranks a player who left with what the game says they keep', () => {
    const { scores, left } = playGame(words(() => 0), 3, (g) => {
      g.input(0, word('hi', 1));
      g.leave(0);
      g.input(2, word('hi', 2));
      g.leave(1);
    });
    expect(scores).toEqual({ p3: 1 });
    expect(left).toEqual({ p1: 0, p2: 0 });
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

  it('dates an input by its phone, but no further back than the phase allows', () => {
    const dated = (lateMs?: number) =>
      game({ id: 'dated', name: 'Dated', blurb: '', players: [2, 4] })
        .table({ deal: () => ({ made: [] as number[], length: 0 }), score: () => 0 })
        .phases({
          press: {
            // `start` settles how long the phase is.
            start: (table) => void (table.length = 9_000),
            ms: ({ length }) => length,
            lateMs,
            controls: ['press'],
            acts: (_, players) => players,
            next: () => 'results',
          },
        })
        .control('press', tap('Press'), ({ made }, _, __, { madeAt }) => void made.push(madeAt))
        .build({ tv: ({ made }, { since, deadline }) => ({ made, since, deadline }), phone: () => ({}) });
    const press = (at: number): ControlInput => ({ control: 'press', value: true, at, turn: 1 });

    for (const [lateMs, oldest] of [[undefined, LATE_MS], [3_000, 3_000]] as const) {
      playGame(dated(lateMs), 2, (g) => {
        expect(g.tv().deadline - g.tv().since).toBe(9_000);
        g.advance(5_000);
        const now = g.now();
        g.input(0, press(now - 100));
        g.input(0, press(now - 4_000));
        expect(g.tv().made).toEqual([now - 100, now - oldest]);
      });
    }
  });

  it('leaves a peek on for a player with nothing to do, and takes nothing else from them', () => {
    const cards = game({ id: 'cards', name: 'Cards', blurb: '', players: [3, 4] })
      .table({ deal: (players) => ({ first: players[0]!.id, done: [] as string[] }), score: () => 0, fewest: 3 })
      .phases({ turn: { ms: 1_000, controls: ['card', 'end'], acts: ({ first }) => [first], next: () => 'results' } })
      .control('card', peek('Peek'), ({ done }, id) => void done.push(`${id}:card`))
      .control('end', tap('End'), ({ done }, id) => void done.push(`${id}:end`))
      .build({ tv: ({ done }) => ({ done }), phone: (_, id) => ({ secret: { word: id } }) });
    const { scores } = playGame(cards, 3, (g) => {
      expect(g.pad(0).use).toEqual(['card', 'end']);
      expect(g.pad(1)).toMatchObject({ use: ['card'], secret: { word: 'p2' } });
      for (const control of ['card', 'end']) g.input(1, { control, value: true, at: 1, turn: 1 });
      expect(g.tv().done).toEqual([]);
      // Fewer than `fewest` are left.
      g.leave(2);
    });
    expect(scores).toEqual({ p1: 0, p2: 0 });
  });

  it('hears a text being typed until it is sent, and leaves the field with a player who has to wait', () => {
    interface Notes { typing: string; sent: string[] }
    const notes = game({ id: 'notes', name: 'Notes', blurb: '', players: [2, 2] })
      .table({ deal: (): Notes => ({ typing: '', sent: [] }), score: () => 0 })
      .phases({ note: { ms: 1_000, controls: ['line', 'skip'], acts: () => ['p1'], next: () => 'results' } })
      .control('line', write('Write', { max: 5, share: true }), (table, _, { text, done }) => {
        table.typing = done ? '' : text;
        if (done) table.sent.push(text);
      })
      .control('skip', tap('Skip'), () => {})
      .build({ tv: ({ typing, sent }) => ({ typing, sent: [...sent] }), phone: (_, id) => (id === 'p1' ? { use: ['line'] } : {}) });
    playGame(notes, 2, (g) => {
      const line = (player: number, at: number, text: string, done = false) => g.input(player, { control: 'line', value: { text, done }, at, turn: 1 });
      expect(g.pad(0)).toMatchObject({ use: ['line'], done: false });
      expect(g.pad(1)).toMatchObject({ use: ['line'], done: true });
      line(0, 10, 'ca');
      expect(g.tv()).toEqual({ typing: 'ca', sent: [] });
      line(1, 11, 'no');
      line(0, 30, 'cat', true);
      // Typed before the text was sent, and overtaken by it on the way.
      line(0, 20, 'cat');
      expect(g.tv()).toEqual({ typing: '', sent: ['cat'] });
      // A text that was sent counts in whatever order it comes.
      line(0, 25, 'dog', true);
      g.rawInput(0, { control: 'line', value: { text: 'too long', done: true }, at: 40, turn: 1 });
      expect(g.tv()).toEqual({ typing: '', sent: ['cat', 'dog'] });
    });
  });

  it('runs the cues of a phase on the way, and none of one that ended early', () => {
    const lamp = game({ id: 'lamp', name: 'Lamp', blurb: '', players: [2, 2] })
      .table({ deal: () => ({ lit: 0, done: false }), score: () => 0 })
      .phases({
        dim: {
          ms: 1_000,
          controls: ['skip'],
          acts: ({ done }) => (done ? [] : ['p1']),
          start: (table) => void (table.done = false),
          cues: () => [200, 600].map((at) => ({ at, run: (table) => void table.lit++ })),
          next: ({ lit }) => (lit < 3 ? 'dim' : 'results'),
        },
      })
      .control('skip', tap('Skip'), (table) => void (table.done = true))
      .build({ tv: ({ lit }) => lit, phone: () => ({}) });
    playGame(lamp, 2, (g) => {
      g.advance(199);
      expect(g.tv()).toBe(0);
      g.advance(1);
      expect(g.tv()).toBe(1);
      g.input(0, { control: 'skip', value: true, at: g.now(), turn: 1 });
      // The phase starts over here, and so do its cues.
      g.advance(199);
      expect(g.tv()).toBe(1);
      g.advance(401);
      expect(g.tv()).toBe(3);
    });
  });

  it('gives each phone its own scene to draw', () => {
    const hands = game({ id: 'hands', name: 'Hands', blurb: '', players: [2, 2] })
      .table({ deal: () => ({ p1: 3, p2: 5 }) as Record<string, number>, score: () => 0 })
      .phases({ play: { ms: 1_000, controls: ['go'], acts: () => ['p1'], next: () => 'results' } })
      .control('go', tap('Go'), () => {})
      .build({ tv: () => null, phone: () => ({}), scene: (table, playerId) => ({ toy: table[playerId] }) });
    expect(hands.scene).toBe(true);
    playGame(hands, 2, (g) => expect([g.pad(0).scene, g.pad(1).scene]).toEqual([{ toy: 3 }, { toy: 5 }]));
  });

  it('lets a player with nothing to do look through options, and choose none', () => {
    const cards = game({ id: 'cards', name: 'Cards', blurb: '', players: [2, 2] })
      .table({ deal: () => ({ played: '' }), score: () => 0 })
      .phases({ play: { ms: 1_000, controls: ['card'], acts: () => ['p1'], next: () => 'results' } })
      .control('card', pick('Play it', { pictures: true }), (table, _, card) => void (table.played = card))
      .build({
        tv: ({ played }) => played,
        phone: () => ({ options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }),
      });
    // The phone waits for the game's own drawings.
    expect(cards.scene).toBe(true);
    playGame(cards, 2, (g) => {
      expect(g.pad(1)).toMatchObject({ use: ['card'], done: true });
      g.input(1, { control: 'card', value: 'b', at: g.now(), turn: 1 });
      expect(g.tv()).toBe('');
      g.input(0, { control: 'card', value: 'b', at: g.now(), turn: 1 });
      expect(g.tv()).toBe('b');
    });
  });

  it('hears which option a pick that shares has on show, and forgets it with the phase', () => {
    const cards = (share: boolean) =>
      game({ id: 'cards', name: 'Cards', blurb: '', players: [2, 2] })
        .table({ deal: () => ({ played: [] as string[] }), score: () => 0 })
        .phases({
          play: {
            ms: 1_000,
            controls: ['card'],
            acts: () => ['p1'],
            end: (table, { shown }) => void table.played.push(shown('p1') ?? 'none'),
            next: ({ played }) => (played.length < 3 ? 'play' : 'results'),
          },
        })
        .control('card', pick('Play it', { share }), (table, _, card) => void table.played.push(`chose ${card}`))
        .build({
          tv: ({ played }) => [...played],
          phone: () => ({ options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }),
        });
    const look = (value: string, turn: number) => ({ control: 'card', value, at: 1, turn, shown: true }) as const;
    playGame(cards(true), 2, (g) => {
      g.input(0, look('made up', 1));
      g.input(1, look('a', 1));
      g.input(0, look('b', 1));
      // Looking chooses nothing.
      expect(g.tv()).toEqual([]);
      g.advance(1_000);
      expect(g.tv()).toEqual(['b']);
      g.advance(1_000);
      expect(g.tv()).toEqual(['b', 'none']);
    });
    // A pick that does not share takes no look: it would be a choice.
    playGame(cards(false), 2, (g) => {
      g.rawInput(0, look('b', 1));
      expect(g.tv()).toEqual([]);
    });
    // A game saved before picks could share has nothing on show: it goes on, and hears the next look.
    const saved = playGame(cards(true), 2, () => {}).save()!;
    delete (saved.state as { shown?: unknown }).shown;
    playGame(cards(true), structuredClone(saved), (g) => {
      g.advance(1_000);
      expect(g.tv()).toEqual(['none']);
    });
    playGame(cards(true), structuredClone(saved), (g) => {
      g.input(0, look('b', 1));
      g.advance(1_000);
      expect(g.tv()).toEqual(['b']);
    });
  });

  it('lets a phone show what it has sent until the game has dealt with it or the phase is over', () => {
    const dial = game({ id: 'dial', name: 'Dial', blurb: '', players: [2, 4] })
      .table({ deal: () => ({ value: 0 }), score: () => 0 })
      .phases({ turn: { ms: 1_000, controls: ['turn'], acts: (_, players) => players, next: () => 'turn' } })
      .control('turn', swipe('Turn'), (table) => void (table.value += 1))
      .build({ tv: () => ({}), phone: ({ value }) => ({ big: `${value}`, ahead: value }) });
    playGame(dial, 2, (g) => {
      const sent = [1, 2].map((ms): ControlInput => ({ control: 'turn', value: 'up', at: g.now() + ms, turn: 1 }));
      const shown = () =>
        lookAhead(g.pad(0), sent, (view) => ({ ...view, big: `${(view.ahead as number) + 1}`, ahead: (view.ahead as number) + 1 })).big;
      expect(shown()).toBe('2');
      g.input(0, sent[0]!);
      expect([g.pad(0).big, shown()]).toEqual(['1', '2']);
      g.input(0, sent[1]!);
      expect([g.pad(0).big, shown()]).toEqual(['2', '2']);
      sent.push({ ...sent[1]!, at: g.now() + 3 });
      expect(shown()).toBe('3');
      g.advance(1_000);
      expect(shown()).toBe('2');
    });
  });
});

describe('a table with a phone that is gone', () => {
  /** The same turns, but a player whose phone is gone is not waited for. */
  const patient = () =>
    game({ id: 'words', name: 'Words', blurb: '', players: [2, 4] })
      .table({ deal: (players): Table => ({ order: players.map((p) => p.id), turn: 0, moved: false, said: [] }), score: () => 0 })
      .phases({
        say: {
          ms: 10_000,
          controls: ['word'],
          acts: ({ order, turn, moved }, _, away) => (moved || away.includes(order[turn]!) ? [] : [order[turn]!]),
          start: (table) => void (table.moved = false),
          end(table, { away }) {
            table.said.push(`away:${away.join()}`);
            table.turn = (table.turn + 1) % table.order.length;
          },
          next: () => 'say',
        },
      })
      .control('word', pick('Say it'), (table) => void (table.moved = true))
      .build({ tv: ({ said, order, turn }, { phase, deadline }) => ({ said: [...said], phase, deadline, turn: order[turn] }), phone: () => ({ options: [{ id: 'hi', label: 'Hi' }] }) });

  it('tells the phase once the phone has been gone for a moment, and not when it is back in time', () => {
    playGame(patient(), 3, (g) => {
      g.connection(0, false);
      g.advance(AWAY_MS - 1);
      expect(g.tv().turn).toBe('p1');
      g.connection(0, true);
      g.advance(AWAY_MS);
      expect(g.tv().turn).toBe('p1');
      g.connection(0, false);
      g.advance(AWAY_MS);
      expect(g.tv()).toMatchObject({ turn: 'p2', said: ['away:p1'] });
    });
  });

  it('gives the player their turn back once the phone is back', () => {
    playGame(patient(), 2, (g) => {
      g.connection(0, false);
      g.advance(AWAY_MS);
      expect(g.tv().turn).toBe('p2');
      g.connection(0, true);
      g.input(1, word('hi', 2));
      expect(g.tv().turn).toBe('p1');
      g.advance(5_000);
      expect(g.tv().turn).toBe('p1');
    });
  });

  it('gives a phone that is gone as the game starts as long to be back', () => {
    playGame(patient(), 2, (g) => {
      g.advance(AWAY_MS - 1);
      g.connection(0, true);
      g.advance(AWAY_MS);
      expect(g.tv()).toMatchObject({ turn: 'p1', said: [] });
    }, { offline: [0] });
    playGame(patient(), 2, (g) => {
      g.advance(AWAY_MS);
      expect(g.tv()).toMatchObject({ turn: 'p2', said: ['away:p1'] });
    }, { offline: [0] });
  });

  it('waits for everyone when every phone is gone, and for nobody who is gone once one is back', () => {
    playGame(patient(), 2, (g) => {
      g.connection(0, false);
      g.connection(1, false);
      g.advance(AWAY_MS + 1_000);
      expect(g.tv()).toMatchObject({ turn: 'p1', said: [] });
      g.connection(1, true);
      expect(g.tv()).toMatchObject({ turn: 'p2', said: ['away:p1'] });
    });
  });

  it('does not wait for a player whose phone is gone as the game is taken back, also one saved before games were told', () => {
    let saved: ReturnType<Parameters<Parameters<typeof playGame>[2]>[0]['save']> = null;
    playGame(patient(), 3, (g) => {
      g.connection(1, false);
      g.advance(AWAY_MS);
      saved = structuredClone(g.save());
    });
    playGame(patient(), structuredClone(saved!), (g) => {
      g.input(0, word('hi', 1));
      expect(g.tv().turn).toBe('p3');
    });
    // A game saved before games were told who is gone.
    const { gone: _, ...before } = saved!.state as { gone: string[] };
    playGame(patient(), { ...saved!, state: before }, (g) => {
      g.input(0, word('hi', 1));
      expect(g.tv().turn).toBe('p3');
    });
  });
});
