import { describe, expect, it } from 'vitest';
import { AWAY_MS, type ControlInput, type InkOp, type PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import {
  CHOOSE_MS,
  DRAW_MS,
  REVEAL_MS,
  drawerPoints,
  givesAway,
  guessPoints,
  hintsFor,
  isClose,
  lapsFor,
  normalize,
  sketchAndGuess,
} from './logic';
import { WORDS } from './words';

type TvView = ReturnType<typeof sketchAndGuess.tvView>;
type Game = Played<ControlInput, TvView, PhoneView>;

const seat = (g: Game, id: string) => g.players.findIndex((p) => p.id === id);
const drawerSeat = (g: Game) => seat(g, g.tv().drawer);
const guesserSeats = (g: Game) => g.players.map((_, i) => i).filter((i) => i !== drawerSeat(g));
/** The words a phone offers. */
const choices = (g: Game, player: number) => (g.pad(player).options ?? []).map(({ id }) => id);
/** The drawer picks a word, the first one by default. Returns it. */
function pick(g: Game, at = 0, player = drawerSeat(g)): string {
  const word = choices(g, drawerSeat(g))[at]!;
  g.input(player, { control: 'word', value: word, at: g.now(), turn: g.pad(player).turn });
  return word;
}
const guess = (g: Game, player: number, text: string, turn = g.pad(player).turn) =>
  g.input(player, { control: 'guess', value: { text, done: true }, at: g.now(), turn });
const ink = (g: Game, player: number, value: InkOp) => g.input(player, { control: 'ink', value, at: g.now(), turn: g.pad(player).turn });
const rawInk = (g: Game, player: number, value: unknown) => g.rawInput(player, { control: 'ink', value, at: g.now(), turn: g.pad(player).turn });
/** `points` dots in a row, from `from` across. */
const line = (points: number, from = 0) =>
  Array.from({ length: points }, (_, i) => `${(from + i).toString(16).padStart(2, '0')}07`).join('');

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

  it('finds the word among others, but not inside another word', () => {
    expect(givesAway('the skull', 'skull')).toBe(true);
    expect(givesAway('skul!', 'skull')).toBe(true);
    expect(givesAway('Big ice-cream cone', 'icecream')).toBe(true);
    expect(givesAway('my cat', 'cat')).toBe(true);
    expect(givesAway('scatter', 'cat')).toBe(false);
    expect(givesAway('ice', 'icecream')).toBe(false);
    expect(givesAway('1234', 'skull')).toBe(false);
  });

  it('finds a near miss among other words, as it does alone', () => {
    expect(givesAway('is it a rings maybe', 'ring')).toBe(true);
    expect(givesAway('is it a doors maybe', 'door')).toBe(true);
    expect(givesAway('is it a lightnings maybe', 'lightning')).toBe(true);
    expect(givesAway('a lightnin bolt?', 'lightning')).toBe(true);
    expect(givesAway('some ice creams', 'icecream')).toBe(true);
    expect(givesAway('can’t tell, a dog?', 'bell')).toBe(true);
    expect(givesAway('is it a bees maybe', 'bee')).toBe(false);
    expect(givesAway('a wedding maybe', 'ring')).toBe(false);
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

describe('Sketch and Guess', () => {
  it('lets only the drawer see the three words, then hides the picked one from the TV and the guessers', () => {
    playGame(sketchAndGuess, ['Ann', 'Bob', 'Cy'], (g) => {
      expect(g.tv()).toMatchObject({ phase: 'choose', turn: 1, turnsLeft: 5, drawer: 'p1', mask: '' });
      expect(choices(g, 0)).toHaveLength(3);
      expect(g.pad(1)).toMatchObject({ done: true, note: 'Ann is picking a word', use: [] });
      expect(choices(g, 1)).toEqual([]);

      pick(g, 1, 1); // not the drawer
      expect(g.tv().phase).toBe('choose');

      const word = pick(g, 2);
      expect(g.tv()).toMatchObject({ phase: 'draw', mask: word.replace(/[a-z]/g, '_') });
      expect(g.tv().deadline - g.now()).toBe(DRAW_MS);
      expect(g.pad(0)).toMatchObject({ big: word, use: ['ink'] });
      expect(g.pad(1)).toMatchObject({ done: false, use: ['guess'] });
      expect(JSON.stringify(g.tv())).not.toContain(word);
      expect(JSON.stringify(g.pad(2))).not.toContain(word);
    });
  });

  it('picks the first word for a drawer who does not choose in time', () => {
    playGame(sketchAndGuess, 2, (g) => {
      const first = choices(g, 0)[0];
      g.advance(CHOOSE_MS);
      expect(g.tv().phase).toBe('draw');
      expect(g.pad(0).big).toBe(first);
    });
  });

  it('picks the word on the phone of a drawer who swiped to one and did not choose in time', () => {
    playGame(sketchAndGuess, 2, (g) => {
      const third = choices(g, 0)[2]!;
      g.input(0, { control: 'word', value: choices(g, 0)[1]!, at: g.now(), turn: 1, shown: true });
      g.input(0, { control: 'word', value: third, at: g.now() + 1, turn: 1, shown: true });
      expect(g.tv().phase).toBe('choose');
      g.advance(CHOOSE_MS);
      expect(g.tv().phase).toBe('draw');
      expect(g.pad(0).big).toBe(third);
    });
  });

  it('shows the drawing on the TV and to the drawer only, and takes ink from nobody else', () => {
    playGame(sketchAndGuess, 3, (g) => {
      ink(g, 0, { ink: { stroke: 0, at: 0, color: 0, p: line(2) } }); // still choosing
      pick(g);
      ink(g, 0, { ink: { stroke: 0, at: 0, color: 3, p: line(2) } });
      ink(g, 0, { ink: { stroke: 0, at: 2, color: 3, p: line(2, 2) } });
      ink(g, 1, { ink: { stroke: 1, at: 0, color: 1, p: line(2) } });
      ink(g, 1, { trim: 0 });
      rawInk(g, 0, { ink: { stroke: 1, at: 0, color: 0, p: 'not hex!' } });
      rawInk(g, 0, { ink: { stroke: 1, at: 0, color: 99, p: line(1) } });
      expect(g.tv().strokes).toEqual([{ c: 3, p: line(4) }]);
      expect(g.pad(0).drawing).toEqual(g.tv().strokes);
      expect(g.pad(1).drawing).toBeUndefined();

      ink(g, 0, { trim: 0 });
      expect(g.tv().strokes).toEqual([]);
    });
  });

  it('scores a right guess by the time left, hides it from the TV, and shows wrong ones', () => {
    playGame(sketchAndGuess, ['Ann', 'Bob', 'Cy'], (g) => {
      const word = pick(g);
      guess(g, 1, 'definitely wrong');
      expect(g.pad(1).note).toBe('Not “definitely wrong”. Keep going!');
      expect(g.tv().feed).toMatchObject([{ by: 'p2', text: 'definitely wrong', kind: 'wrong' }]);

      g.advance(DRAW_MS / 2);
      guess(g, 1, ` ${word.toUpperCase()}! `);
      expect(g.pad(1)).toMatchObject({ done: true, use: [], note: 'You got it! Watch the TV' });
      expect(g.tv().feed.at(-1)).toMatchObject({ by: 'p2', text: null, kind: 'solved' });
      expect(g.tv()).toMatchObject({ phase: 'draw', gained: { p2: 75 } });
      expect(g.pad(0).note).toBe('1 of 2 got it');
      expect(g.fx).toContainEqual({ to: 'all', name: 'solved', d: { playerId: 'p2' } });

      guess(g, 1, 'again'); // already solved
      guess(g, 0, word); // the drawer cannot guess
      expect(g.tv().feed).toHaveLength(2);
      expect(JSON.stringify(g.tv())).not.toContain(word);
      expect(JSON.stringify(g.pad(2))).not.toContain(word);
    });
  });

  it('tells a guesser they are close without putting the near miss on the TV', () => {
    playGame(sketchAndGuess, 3, (g) => {
      const choice = choices(g, 0).findIndex((w) => normalize(w).length >= 4);
      const word = pick(g, choice);
      const near = word.slice(0, -1);
      guess(g, 1, near);
      expect(g.pad(1).note).toBe(`“${near}” is so close!`);
      expect(g.tv().feed).toMatchObject([{ by: 'p2', text: null, kind: 'close' }]);
      expect(JSON.stringify(g.tv())).not.toContain(near);
    });
  });

  it('keeps a guess with the word in it off the TV', () => {
    playGame(sketchAndGuess, 3, (g) => {
      const word = pick(g);
      guess(g, 1, `is it a ${word}?`);
      expect(g.pad(1).note).toBe(`“is it a ${word}?” is so close!`);
      expect(g.tv().feed).toMatchObject([{ by: 'p2', text: null, kind: 'close' }]);
      expect(JSON.stringify(g.tv())).not.toContain(word);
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
      expect(g.pad(0)).toMatchObject({ note: 'Watch the TV' });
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
      expect(g.pad(1)).toMatchObject({ note: 'Watch the TV' });
    });
  });

  it('reveals letters of a long word as the clock runs down, never all of it', () => {
    playGame(sketchAndGuess, 2, (g) => {
      // Play turns until a word long enough for two hints comes up.
      for (;;) {
        const choice = choices(g, drawerSeat(g)).findIndex((w) => hintsFor(w) === 2);
        if (choice >= 0) {
          pick(g, choice);
          break;
        }
        pick(g);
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
    }, { seed: 7 });
  });

  it('drops a guess that was sent during an earlier turn', () => {
    playGame(sketchAndGuess, 3, (g) => {
      pick(g);
      const { turn } = g.pad(2);
      g.advance(DRAW_MS + REVEAL_MS);
      const word = pick(g);
      guess(g, 2, word, turn);
      expect(g.tv().feed).toEqual([]);
      guess(g, 2, '');
      g.rawInput(2, { control: 'guess', value: { text: 'x'.repeat(41), done: true }, at: g.now(), turn: g.pad(2).turn });
      guess(g, 2, '   ');
      expect(g.tv().feed).toEqual([]);
    });
  });

  it('answers a guess with no letters in it like any wrong one', () => {
    playGame(sketchAndGuess, 3, (g) => {
      pick(g);
      guess(g, 1, '1234');
      expect(g.pad(1).note).toBe('Not “1234”. Keep going!');
      expect(g.tv().feed).toMatchObject([{ by: 'p2', text: '1234', kind: 'wrong' }]);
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
        seen.push(...choices(g, drawerSeat(g)));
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
        // Nobody drew, so the next player's turn is still the first.
        expect(g.tv()).toMatchObject({ phase: 'choose', drawer: 'p2', turn: 1, turnsLeft: 3 });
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

    it('ranks a guesser who left with the points they had', () => {
      const game = playGame(sketchAndGuess, 3, (g) => {
        guess(g, 1, pick(g));
        g.leave(1);
        g.leave(2);
      });
      expect(game.left).toEqual({ p2: 100, p3: 0 });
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
  });
});

describe('Sketch and Guess with a phone that is gone', () => {
  it('gives the turn of a drawer whose phone is gone to the next one, and keeps it for when they are back', () => {
    playGame(sketchAndGuess, 3, (g: Game) => {
      const gone = drawerSeat(g);
      const { turn, turnsLeft } = g.tv();
      g.connection(gone, false);
      g.advance(AWAY_MS);
      // The turn that was put off is not one of the game's: the count on the TV stays as it was.
      expect(g.tv()).toMatchObject({ phase: 'choose', turn, turnsLeft });
      expect(drawerSeat(g)).not.toBe(gone);
    });
  });

  it('ends a drawing whose drawer is gone, and one whose guessers still guessing are', () => {
    playGame(sketchAndGuess, 3, (g: Game) => {
      const drawer = drawerSeat(g);
      const [first, second] = guesserSeats(g) as [number, number];
      const word = pick(g);
      g.connection(second, false);
      g.advance(AWAY_MS);
      expect(g.tv().phase).toBe('draw');
      guess(g, first, word);
      expect(g.tv().phase).toBe('reveal');
      g.connection(second, true);
      g.advance(REVEAL_MS);
      pick(g);
      expect(g.tv().phase).toBe('draw');
      g.connection(drawerSeat(g), false);
      g.advance(AWAY_MS);
      expect(g.tv().phase).toBe('reveal');
      expect(drawerSeat(g)).not.toBe(drawer);
    });
  });
});
