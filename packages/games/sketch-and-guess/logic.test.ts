import { describe, expect, it } from 'vitest';
import { playGame, type Played } from '@tapup/engine/testing';
import { MAX_BATCH, MAX_POINTS, applyInk, encodePoint, inkOps, pointCount, svgPoints, type Stroke } from './ink';
import {
  CHOOSE_MS,
  DRAW_MS,
  REVEAL_MS,
  drawerPoints,
  guessPoints,
  hintsFor,
  isClose,
  lapsFor,
  normalize,
  sketchAndGuess,
} from './logic';
import { WORDS } from './words';

type Input = Parameters<typeof sketchAndGuess.onInput>[3];
type TvView = ReturnType<typeof sketchAndGuess.tvView>;
type PadView = ReturnType<typeof sketchAndGuess.padView>;
type Game = Played<Input, TvView, PadView>;

const seat = (g: Game, id: string) => g.players.findIndex((p) => p.id === id);
const drawerSeat = (g: Game) => seat(g, g.tv().drawer);
const guesserSeats = (g: Game) => g.players.map((_, i) => i).filter((i) => i !== drawerSeat(g));
/** Picks the first word and returns it. */
function pick(g: Game): string {
  const d = drawerSeat(g);
  const word = g.pad(d).choices[0]!;
  g.input(d, { pick: 0 });
  return word;
}
const guess = (g: Game, player: number, text: string) => g.input(player, { guess: text, turn: g.tv().turn });
const line = (points: number, from = 0) =>
  Array.from({ length: points }, (_, i) => encodePoint((from + i) % 256, 7)).join('');

describe('words', () => {
  it('are unique, lowercase and typeable', () => {
    expect(new Set(WORDS).size).toBe(WORDS.length);
    for (const word of WORDS) expect(word).toMatch(/^[a-z]+( [a-z]+)*$/);
  });
});

describe('guess matching', () => {
  it('ignores case, spaces, punctuation and accents', () => {
    expect(normalize(' Ice-Cream! ')).toBe('icecream');
    expect(normalize('Piñata')).toBe('pinata');
  });

  it('calls a guess close when one letter is off, but not for short words', () => {
    expect(isClose('piza', 'pizza')).toBe(true);
    expect(isClose('pizzas', 'pizza')).toBe(true);
    expect(isClose('pizxa', 'pizza')).toBe(true);
    expect(isClose('pasta', 'pizza')).toBe(false);
    expect(isClose('cat', 'bat')).toBe(false);
  });
});

describe('scoring', () => {
  it('pays guessers 50 to 100 by the time left and the drawer by the share who got it', () => {
    expect(guessPoints(DRAW_MS)).toBe(100);
    expect(guessPoints(DRAW_MS / 2)).toBe(75);
    expect(guessPoints(0)).toBe(50);
    expect(drawerPoints(3, 4)).toBe(75);
    expect(drawerPoints(0, 4)).toBe(0);
  });

  it('gives short words no hints and long words two', () => {
    expect(hintsFor('cat')).toBe(0);
    expect(hintsFor('pizza')).toBe(0);
    expect(hintsFor('rocket')).toBe(1);
    expect(hintsFor('ice cream')).toBe(1);
    expect(hintsFor('butterfly')).toBe(2);
  });
});

describe('ink', () => {
  it('appends to the last stroke, starts the next one, and ignores repeats and gaps', () => {
    const strokes: Stroke[] = [];
    applyInk(strokes, { ink: { stroke: 0, at: 0, color: 1, p: line(3) } });
    applyInk(strokes, { ink: { stroke: 0, at: 3, color: 1, p: line(2, 3) } });
    expect(strokes).toEqual([{ c: 1, p: line(5) }]);

    applyInk(strokes, { ink: { stroke: 0, at: 0, color: 1, p: line(3) } }); // sent twice
    applyInk(strokes, { ink: { stroke: 0, at: 9, color: 1, p: line(2, 9) } }); // a batch before it was lost
    applyInk(strokes, { ink: { stroke: 2, at: 0, color: 1, p: line(2) } }); // stroke 1 never arrived
    expect(strokes).toEqual([{ c: 1, p: line(5) }]);

    applyInk(strokes, { ink: { stroke: 0, at: 3, color: 1, p: line(4, 3) } }); // overlaps what is there
    expect(strokes).toEqual([{ c: 1, p: line(7) }]);

    applyInk(strokes, { ink: { stroke: 1, at: 0, color: 2, p: line(1) } });
    applyInk(strokes, { trim: 1 });
    expect(strokes).toEqual([{ c: 1, p: line(7) }]);
    applyInk(strokes, { trim: 0 });
    expect(strokes).toEqual([]);
  });

  it('runs out of ink at the cap', () => {
    const strokes: Stroke[] = [];
    for (let at = 0; at < MAX_POINTS + MAX_BATCH; at += MAX_BATCH) {
      applyInk(strokes, { ink: { stroke: 0, at, color: 0, p: line(MAX_BATCH, at) } });
    }
    expect(pointCount(strokes)).toBe(MAX_POINTS);
    applyInk(strokes, { ink: { stroke: 1, at: 0, color: 0, p: line(1) } });
    expect(strokes).toHaveLength(1);
  });

  it('works out what the server is missing, whatever was lost on the way', () => {
    const local: Stroke[] = [
      { c: 0, p: line(4) },
      { c: 2, p: line(MAX_BATCH + 5) },
    ];
    const cases: Stroke[][] = [
      [],
      [{ c: 0, p: line(2) }],
      [{ c: 0, p: line(4) }],
      [{ c: 0, p: line(4) }, { c: 2, p: line(30) }],
      [{ c: 0, p: line(4) }, { c: 2, p: line(MAX_BATCH + 5) }, { c: 1, p: line(3) }], // an undo was lost
      [{ c: 3, p: line(9) }, { c: 3, p: line(9) }], // a clear was lost
      [{ c: 0, p: line(2) }, { c: 2, p: line(30) }], // a stroke's tail was lost before the next began
    ];
    for (const server of cases) {
      const copy = structuredClone(server);
      for (const op of inkOps(copy, local)) applyInk(copy, op);
      expect(copy).toEqual(local);
    }
    expect(inkOps(local, local)).toEqual([]);
    expect(inkOps(local, [])).toEqual([{ trim: 0 }]);
  });

  it('draws a single point as a dot', () => {
    expect(svgPoints(encodePoint(10, 255))).toBe('10,255 10,255');
    expect(svgPoints(encodePoint(0, 1) + encodePoint(2, 3))).toBe('0,1 2,3');
  });
});

describe('Sketch and Guess', () => {
  it('lets only the drawer see the three words, then hides the picked one from the TV and the guessers', () => {
    playGame(sketchAndGuess, ['Ann', 'Bob', 'Cy'], (g) => {
      expect(g.tv()).toMatchObject({ phase: 'choose', turn: 1, turnsLeft: 5, drawer: 'p1', mask: '' });
      expect(g.pad(0).choices).toHaveLength(3);
      expect(g.pad(1)).toMatchObject({ drawing: false, choices: [], word: null });

      g.input(1, { pick: 1 }); // not the drawer
      expect(g.tv().phase).toBe('choose');

      const word = g.pad(0).choices[2]!;
      g.input(0, { pick: 2 });
      expect(g.tv()).toMatchObject({ phase: 'draw', mask: word.replace(/[a-z]/g, '_') });
      expect(g.tv().deadline - g.now()).toBe(DRAW_MS);
      expect(g.pad(0).word).toBe(word);
      expect(g.pad(1)).toMatchObject({ word: null, mask: g.tv().mask });
      expect(JSON.stringify(g.tv())).not.toContain(word);
      expect(JSON.stringify(g.pad(2))).not.toContain(word);
    });
  });

  it('picks the first word for a drawer who does not choose in time', () => {
    playGame(sketchAndGuess, 2, (g) => {
      const first = g.pad(0).choices[0];
      g.advance(CHOOSE_MS);
      expect(g.tv().phase).toBe('draw');
      expect(g.pad(0).word).toBe(first);
    });
  });

  it('shows the drawing on the TV and to the drawer only, and takes ink from nobody else', () => {
    playGame(sketchAndGuess, 3, (g) => {
      g.input(0, { ink: { stroke: 0, at: 0, color: 0, p: line(2) } }); // still choosing
      pick(g);
      g.input(0, { ink: { stroke: 0, at: 0, color: 3, p: line(2) } });
      g.input(0, { ink: { stroke: 0, at: 2, color: 3, p: line(2, 2) } });
      g.input(1, { ink: { stroke: 1, at: 0, color: 1, p: line(2) } });
      g.input(1, { trim: 0 });
      g.rawInput(0, { ink: { stroke: 1, at: 0, color: 0, p: 'not hex!' } });
      g.rawInput(0, { ink: { stroke: 1, at: 0, color: 99, p: line(1) } });
      expect(g.tv().strokes).toEqual([{ c: 3, p: line(4) }]);
      expect(g.pad(0).strokes).toEqual(g.tv().strokes);
      expect(g.pad(1).strokes).toEqual([]);

      g.input(0, { trim: 0 });
      expect(g.tv().strokes).toEqual([]);
    });
  });

  it('scores a right guess by the time left, hides it from the TV, and shows wrong ones', () => {
    playGame(sketchAndGuess, ['Ann', 'Bob', 'Cy'], (g) => {
      const word = pick(g);
      guess(g, 1, 'definitely wrong');
      expect(g.pad(1).last).toEqual({ text: 'definitely wrong', close: false });
      expect(g.tv().feed).toMatchObject([{ by: 'p2', text: 'definitely wrong', kind: 'wrong' }]);

      g.advance(DRAW_MS / 2);
      guess(g, 1, ` ${word.toUpperCase()}! `);
      expect(g.pad(1)).toMatchObject({ gained: 75, score: 75, word, last: null });
      expect(g.tv().feed.at(-1)).toMatchObject({ by: 'p2', text: null, kind: 'solved' });
      expect(g.tv()).toMatchObject({ phase: 'draw', gained: { p2: 75 } });
      expect(g.pad(0)).toMatchObject({ solved: 1, guessers: 2 });
      expect(g.fx).toContainEqual({ to: 'all', name: 'solved', d: { playerId: 'p2' } });

      guess(g, 1, 'again'); // already solved
      guess(g, 0, word); // the drawer cannot guess
      expect(g.tv().feed).toHaveLength(2);
      expect(JSON.stringify(g.tv())).not.toContain(word);
      expect(g.pad(2).word).toBeNull();
    });
  });

  it('tells a guesser they are close without putting the near miss on the TV', () => {
    playGame(sketchAndGuess, 3, (g) => {
      const choice = g.pad(0).choices.findIndex((w) => normalize(w).length >= 4);
      const word = g.pad(0).choices[choice]!;
      g.input(0, { pick: choice });
      const near = word.slice(0, -1);
      guess(g, 1, near);
      expect(g.pad(1).last).toEqual({ text: near, close: true });
      expect(g.tv().feed).toMatchObject([{ by: 'p2', text: null, kind: 'close' }]);
      expect(JSON.stringify(g.tv())).not.toContain(near);
    });
  });

  it('ends the turn as soon as every guesser has it, and pays the drawer', () => {
    playGame(sketchAndGuess, ['Ann', 'Bob', 'Cy'], (g) => {
      const word = pick(g);
      guess(g, 1, word);
      g.advance(DRAW_MS / 2);
      guess(g, 2, word);
      expect(g.tv()).toMatchObject({
        phase: 'reveal',
        mask: word,
        gained: { p1: 100, p2: 100, p3: 75 },
        scores: { p1: 100, p2: 100, p3: 75 },
      });
      expect(g.pad(0)).toMatchObject({ word, gained: 100 });
      expect(g.tv().deadline - g.now()).toBe(REVEAL_MS);

      g.advance(REVEAL_MS);
      expect(g.tv()).toMatchObject({ phase: 'choose', turn: 2, drawer: 'p2', strokes: [], feed: [], gained: {}, mask: '' });
    });
  });

  it('reveals the word when time runs out; the drawer gets nothing if nobody guessed', () => {
    playGame(sketchAndGuess, 2, (g) => {
      const word = pick(g);
      g.advance(DRAW_MS);
      expect(g.tv()).toMatchObject({ phase: 'reveal', mask: word, gained: { p1: 0 }, scores: { p1: 0, p2: 0 } });
      expect(g.pad(1)).toMatchObject({ word, gained: null });
    });
  });

  it('reveals letters of a long word as the clock runs down, never all of it', () => {
    playGame(sketchAndGuess, 2, (g) => {
      // Play turns until a word long enough for two hints comes up.
      for (;;) {
        const d = drawerSeat(g);
        const choice = g.pad(d).choices.findIndex((w) => hintsFor(w) === 2);
        if (choice >= 0) {
          g.input(d, { pick: choice });
          break;
        }
        g.input(d, { pick: 0 });
        g.advance(DRAW_MS + REVEAL_MS);
      }
      const shown = () => [...g.tv().mask].filter((ch) => /[a-z]/.test(ch)).length;
      expect(shown()).toBe(0);
      g.advance(DRAW_MS / 2);
      expect(shown()).toBe(1);
      g.advance(DRAW_MS / 4);
      expect(shown()).toBe(2);
      g.advance(DRAW_MS / 4 - 1);
      expect(shown()).toBe(2);
      expect(g.pad(1 - drawerSeat(g)).mask).toBe(g.tv().mask);
    }, { seed: 7 });
  });

  it('drops a guess that was sent during an earlier turn', () => {
    playGame(sketchAndGuess, 3, (g) => {
      pick(g);
      g.advance(DRAW_MS + REVEAL_MS);
      const word = pick(g);
      g.input(2, { guess: word, turn: 1 });
      expect(g.tv().feed).toEqual([]);
      g.rawInput(2, { guess: '', turn: 2 });
      g.rawInput(2, { guess: 'x'.repeat(41), turn: 2 });
      g.input(2, { guess: ' ?! ', turn: 2 });
      expect(g.tv().feed).toEqual([]);
    });
  });

  it('gives everyone the same number of turns and ends with the totals', () => {
    for (const count of [2, 3, 4, 5, 8]) {
      const drawers: string[] = [];
      const game = playGame(sketchAndGuess, count, (g) => {
        while (g.scores === null) {
          drawers.push(g.tv().drawer);
          const word = pick(g);
          guess(g, guesserSeats(g)[0]!, word);
          g.advance(DRAW_MS + REVEAL_MS);
        }
      });
      expect(drawers).toHaveLength(count * lapsFor(count));
      for (const p of game.players) expect(drawers.filter((id) => id === p.id)).toHaveLength(lapsFor(count));
      expect(Object.keys(game.scores!)).toHaveLength(count);
    }
  });

  it('never offers the same word twice in a game', () => {
    const seen: string[] = [];
    playGame(sketchAndGuess, 4, (g) => {
      while (g.scores === null) {
        seen.push(...g.pad(drawerSeat(g)).choices);
        pick(g);
        g.advance(DRAW_MS + REVEAL_MS);
      }
    });
    expect(seen).toHaveLength(8 * 3);
    expect(new Set(seen).size).toBe(seen.length);
  });

  describe('when a player leaves', () => {
    it('moves on if the drawer leaves while choosing, and skips their later turns', () => {
      playGame(sketchAndGuess, 3, (g) => {
        g.leave(0);
        expect(g.tv()).toMatchObject({ phase: 'choose', drawer: 'p2', turnsLeft: 3 });
        expect(g.tv().scores).toEqual({ p2: 0, p3: 0 });
      });
    });

    it('reveals the word if the drawer leaves while drawing, keeping the guessers points', () => {
      playGame(sketchAndGuess, 3, (g) => {
        const word = pick(g);
        guess(g, 1, word);
        g.leave(0);
        expect(g.tv()).toMatchObject({ phase: 'reveal', mask: word, gained: { p2: 100 }, scores: { p2: 100, p3: 0 } });
        g.advance(REVEAL_MS);
        expect(g.tv()).toMatchObject({ phase: 'choose', drawer: 'p2' });
      });
    });

    it('stops waiting for a guesser who left', () => {
      playGame(sketchAndGuess, 3, (g) => {
        const word = pick(g);
        guess(g, 1, word);
        g.leave(2);
        expect(g.tv()).toMatchObject({ phase: 'reveal', gained: { p1: 100, p2: 100 } });
      });
    });

    it('ends the game when one player is left', () => {
      const game = playGame(sketchAndGuess, 2, (g) => {
        const word = pick(g);
        g.advance(DRAW_MS / 2);
        guess(g, 1, word);
        g.leave(0);
      });
      expect(game.scores).toEqual({ p2: 75 });
    });

    it('keeps a player who leaves in the results with the points they had', () => {
      const game = playGame(sketchAndGuess, 3, (g) => {
        const word = pick(g);
        guess(g, 1, word);
        guess(g, 2, word);
        g.leave(1);
        g.leave(2);
      });
      expect(game.left).toEqual({ p2: 100, p3: 100 });
      expect(Object.keys(game.scores!)).toEqual(['p1']);
    });
  });
});
