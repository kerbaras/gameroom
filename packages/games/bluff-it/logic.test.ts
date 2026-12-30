import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import {
  FOOL_POINTS,
  LIE_MAX,
  REVEAL_HOLD_MS,
  REVEAL_STEP_MS,
  ROUNDS,
  TRUTH_POINTS,
  VOTE_MS,
  WRITE_MS,
  answerKey,
  bluffIt,
  clean,
} from './logic';
import { QUESTIONS } from './questions';

type Input = { lie: string } | { vote: number };
type TvView = ReturnType<typeof bluffIt.tvView>;
type PadView = ReturnType<typeof bluffIt.padView>;
type Game = Parameters<Parameters<typeof playGame<unknown, Input, TvView, PadView>>[2]>[0];

/** The real answer to the question on the TV, as the board shows it. */
const truth = (g: Game) => clean(QUESTIONS.find((q) => q.q === g.tv().question)!.a);
/** The board index of an answer. */
const at = (g: Game, text: string) => g.tv().options.findIndex((o) => o.text === text);
const vote = (g: Game, player: number, text: string) => g.input(player, { vote: at(g, text) });
const revealMs = (g: Game) => g.tv().options.length * REVEAL_STEP_MS + REVEAL_HOLD_MS;

describe('Bluff It questions', () => {
  it('has a blank, a truth and two distinct house lies in every question', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(ROUNDS * 8);
    expect(new Set(QUESTIONS.map((q) => q.q)).size).toBe(QUESTIONS.length);
    for (const q of QUESTIONS) {
      expect(q.q.split('_____')).toHaveLength(2);
      const keys = [q.a, ...q.fakes].map(answerKey);
      expect(new Set(keys).size).toBe(3);
      for (const text of [q.a, ...q.fakes]) expect(text.length).toBeLessThanOrEqual(LIE_MAX);
    }
  });

  it('treats case, punctuation, spacing and a leading article as the same answer', () => {
    expect(clean('  a   unicorn ')).toBe('A UNICORN');
    expect(answerKey('A unicorn!')).toBe(answerKey('unicorn'));
    expect(answerKey('the Emus')).toBe(answerKey('emus'));
    expect(answerKey('pocket-watch')).toBe(answerKey('Pocket Watch'));
    expect(answerKey('13')).not.toBe(answerKey('31'));
    expect(answerKey('!!')).toBe('!!');
    expect(answerKey('cafe\u0301')).toBe(answerKey('caf\u00e9'));
  });
});

describe('Bluff It', () => {
  it('starts on a written round without leaking the answer', () => {
    playGame(bluffIt, 3, (g) => {
      const tv = g.tv();
      expect(tv).toMatchObject({ phase: 'write', round: 1, rounds: ROUNDS, options: [], waitingOn: ['p1', 'p2', 'p3'] });
      expect(tv.deadline).toBe(g.now() + WRITE_MS);
      expect(JSON.stringify(tv)).not.toContain(truth(g));
      expect(g.pad(0)).toMatchObject({ phase: 'write', lie: null, options: [], result: null, score: 0 });
    });
  });

  it('picks different questions for different seeds and never repeats one in a game', () => {
    const asked = (seed: number) => {
      const seen: string[] = [];
      const game = playGame(
        bluffIt,
        3,
        (g) => {
          for (let r = 0; r < ROUNDS; r++) {
            seen.push(g.tv().question);
            g.advance(WRITE_MS + VOTE_MS);
            g.advance(revealMs(g));
          }
        },
        { seed },
      );
      expect(game.scores).toEqual({ p1: 0, p2: 0, p3: 0 });
      return seen;
    };
    expect(new Set(asked(1)).size).toBe(ROUNDS);
    expect(asked(1)).toEqual(asked(1));
    expect(asked(1)).not.toEqual(asked(2));
  });

  it('moves to the vote once everyone lied, and hides each player their own lie', () => {
    playGame(bluffIt, 3, (g) => {
      g.input(0, { lie: ' zebra  crossing ' });
      expect(g.pad(0).lie).toBe('ZEBRA CROSSING');
      expect(g.tv().waitingOn).toEqual(['p2', 'p3']);
      g.input(0, { lie: 'second thoughts' });
      expect(g.pad(0).lie).toBe('ZEBRA CROSSING');
      g.input(1, { lie: 'bananas' });
      expect(g.tv().phase).toBe('write');
      g.input(2, { lie: 'cheese' });

      const tv = g.tv();
      expect(tv.phase).toBe('vote');
      expect(tv.deadline).toBe(g.now() + VOTE_MS);
      expect(tv.options.map((o) => o.text).sort()).toEqual(['BANANAS', 'CHEESE', 'ZEBRA CROSSING', truth(g)].sort());
      expect(tv.options.every((o) => !o.truth && o.authors.length === 0 && o.voters.length === 0)).toBe(true);
      expect(g.pad(0).options.map((o) => o.text).sort()).toEqual(['BANANAS', 'CHEESE', truth(g)].sort());
      expect(g.pad(0).options.every((o) => tv.options[o.id]!.text === o.text)).toBe(true);
    });
  });

  it('refuses the real answer as a lie and lets the player try again', () => {
    playGame(bluffIt, 3, (g) => {
      g.input(0, { lie: `the ${truth(g).toLowerCase()}!` });
      expect(g.pad(0)).toMatchObject({ lie: null, tooTrue: true });
      expect(g.tv().waitingOn).toContain('p1');
      g.input(0, { lie: 'a real lie' });
      expect(g.pad(0)).toMatchObject({ lie: 'A REAL LIE', tooTrue: false });
    });
  });

  it('refuses another spelling of the real answer', () => {
    const spelt = QUESTIONS.filter((q) => q.also);
    expect(spelt.length).toBeGreaterThan(0);
    for (const q of spelt) expect(q.also!.map(answerKey)).not.toContain(answerKey(q.a));
    let tried = 0;
    for (let seed = 1; seed < 200 && !tried; seed++) {
      playGame(
        bluffIt,
        3,
        (g) => {
          const q = QUESTIONS.find((x) => x.q === g.tv().question)!;
          if (!q.also) return;
          g.input(0, { lie: q.also[0]! });
          expect(g.pad(0)).toMatchObject({ lie: null, tooTrue: true });
          tried++;
        },
        { seed },
      );
    }
    expect(tried).toBe(1);
  });

  it('measures a lie before capitals lengthen it', () => {
    playGame(bluffIt, 3, (g) => {
      const lie = 'ß'.repeat(LIE_MAX);
      g.input(0, { lie });
      expect(g.pad(0).lie).toBe(lie.toUpperCase());
    });
  });

  it('drops lies that are empty or too long, and votes that are not allowed', () => {
    playGame(bluffIt, 3, (g) => {
      g.rawInput(0, { lie: '   ' });
      g.rawInput(0, { lie: 'x'.repeat(LIE_MAX + 1) });
      g.rawInput(0, { lie: 7 });
      g.input(0, { vote: 0 });
      expect(g.pad(0).lie).toBeNull();
      g.input(0, { lie: 'x'.repeat(LIE_MAX) });
      g.input(1, { lie: 'bananas' });
      g.input(2, { lie: 'cheese' });

      g.input(0, { lie: 'too late' });
      g.rawInput(0, { vote: 99 });
      g.rawInput(0, { vote: 1.5 });
      vote(g, 0, 'X'.repeat(LIE_MAX)); // own lie
      expect(g.pad(0).vote).toBeNull();
      vote(g, 0, 'BANANAS');
      vote(g, 0, truth(g)); // already voted
      expect(g.pad(0).vote).toBe(at(g, 'BANANAS'));
    });
  });

  it('scores the truth and every player fooled, then reveals who wrote and picked what', () => {
    playGame(bluffIt, 4, (g) => {
      ['alpha', 'bravo', 'charlie', 'delta'].forEach((lie, i) => g.input(i, { lie }));
      vote(g, 0, truth(g));
      vote(g, 1, 'ALPHA');
      vote(g, 2, 'ALPHA');
      expect(g.tv().phase).toBe('vote');
      expect(g.tv().waitingOn).toEqual(['p4']);
      vote(g, 3, 'BRAVO');

      const tv = g.tv();
      expect(tv.phase).toBe('reveal');
      expect(tv.revealAt).toBe(g.now());
      expect(tv.deadline).toBe(g.now() + revealMs(g));
      expect(tv.gains).toEqual({ p1: TRUTH_POINTS + 2 * FOOL_POINTS, p2: FOOL_POINTS, p3: 0, p4: 0 });
      expect(tv.scores).toEqual(tv.gains);
      expect(tv.options[at(g, 'ALPHA')]).toEqual({ text: 'ALPHA', truth: false, authors: ['p1'], voters: ['p2', 'p3'] });
      expect(tv.options[at(g, truth(g))]).toEqual({ text: truth(g), truth: true, authors: [], voters: ['p1'] });

      expect(g.pad(0).result).toEqual({
        showAt: g.now() + 5 * REVEAL_STEP_MS,
        truth: truth(g),
        gained: 2000,
        foundTruth: true,
        fellFor: null,
        fooled: ['P2', 'P3'],
      });
      expect(g.pad(3).result).toMatchObject({ gained: 0, foundTruth: false, fellFor: ['P2'], fooled: [] });
    });
  });

  it('merges identical lies into one answer that pays every author', () => {
    playGame(bluffIt, 4, (g) => {
      g.input(0, { lie: 'A Moon Rock' });
      g.input(1, { lie: 'moon rock!' });
      g.input(2, { lie: 'cheese' });
      g.input(3, { lie: 'bananas' });
      expect(g.tv().options).toHaveLength(4);
      expect(g.pad(0).options.map((o) => o.text)).not.toContain('A MOON ROCK');
      expect(g.pad(1).options.map((o) => o.text)).not.toContain('A MOON ROCK');
      g.input(0, { vote: at(g, 'A MOON ROCK') }); // cannot pick the shared lie either
      expect(g.pad(0).vote).toBeNull();
      vote(g, 2, 'A MOON ROCK');
      g.advance(VOTE_MS);
      expect(g.tv().gains).toEqual({ p1: FOOL_POINTS, p2: FOOL_POINTS, p3: 0, p4: 0 });
      expect(g.pad(2).result!.fellFor).toEqual(['P1', 'P2']);
    });
  });

  it('fills a thin board with house lies and moves on when the writing time runs out', () => {
    playGame(bluffIt, 3, (g) => {
      const fakes = QUESTIONS.find((q) => q.q === g.tv().question)!.fakes.map(clean);
      g.input(0, { lie: 'only me' });
      g.advance(WRITE_MS);
      const tv = g.tv();
      expect(tv.phase).toBe('vote');
      expect(tv.options.map((o) => o.text).sort()).toEqual(['ONLY ME', truth(g), fakes[0]].sort());
      vote(g, 1, fakes[0]!);
      vote(g, 2, 'ONLY ME');
      g.advance(VOTE_MS);
      expect(g.tv().gains).toEqual({ p1: FOOL_POINTS, p2: 0, p3: 0 });
      expect(g.pad(1).result!.fellFor).toEqual([]);
      expect(g.pad(0).vote).toBeNull();
    });

    playGame(bluffIt, 3, (g) => {
      g.advance(WRITE_MS);
      expect(g.tv().options).toHaveLength(3);
      expect(g.pad(0).options).toHaveLength(3);
    });
  });

  it('plays every round and ends with the total scores', () => {
    const game = playGame(bluffIt, 3, (g) => {
      for (let round = 1; round <= ROUNDS; round++) {
        expect(g.tv()).toMatchObject({ phase: 'write', round });
        expect(g.pad(0)).toMatchObject({ lie: null, vote: null, result: null });
        [0, 1, 2].forEach((i) => g.input(i, { lie: `lie ${i}` }));
        vote(g, 0, truth(g));
        vote(g, 1, 'LIE 0');
        vote(g, 2, 'LIE 0');
        g.advance(revealMs(g) - 1);
        expect(g.scores).toBeNull();
        expect(g.tv().phase).toBe('reveal');
        g.advance(1);
      }
    });
    expect(game.scores).toEqual({ p1: ROUNDS * (TRUTH_POINTS + 2 * FOOL_POINTS), p2: 0, p3: 0 });
  });

  it('stops waiting for a player who leaves while writing or voting', () => {
    playGame(bluffIt, 4, (g) => {
      g.input(0, { lie: 'alpha' });
      g.input(1, { lie: 'bravo' });
      g.input(2, { lie: 'charlie' });
      g.leave(3);
      expect(g.tv().phase).toBe('vote');
      expect(g.tv().scores).toEqual({ p1: 0, p2: 0, p3: 0 });

      vote(g, 0, 'CHARLIE');
      vote(g, 1, 'CHARLIE');
      g.leave(2);
      const tv = g.tv();
      expect(tv.phase).toBe('reveal');
      // The lie of the player who left is still on the board, but pays nobody.
      expect(tv.options[at(g, 'CHARLIE')]).toMatchObject({ authors: [], voters: ['p1', 'p2'] });
      expect(tv.gains).toEqual({ p1: 0, p2: 0 });
      expect(g.pad(0).result!.fellFor).toEqual([]);
    });
  });

  it('ends the game when only one player is left', () => {
    const game = playGame(bluffIt, 3, (g) => {
      [0, 1, 2].forEach((i) => g.input(i, { lie: `lie ${i}` }));
      vote(g, 0, truth(g));
      g.leave(1);
      expect(g.scores).toBeNull();
      g.leave(2);
    });
    expect(game.scores).toEqual({ p1: 0 });
  });

  it('keeps a player who leaves in the results with the points they had', () => {
    const game = playGame(bluffIt, 3, (g) => {
      [0, 1, 2].forEach((i) => g.input(i, { lie: `lie ${i}` }));
      [0, 1, 2].forEach((i) => vote(g, i, truth(g)));
      g.leave(0);
      g.leave(1);
    });
    expect(game.left).toEqual({ p1: TRUTH_POINTS, p2: TRUTH_POINTS });
    expect(game.scores).toEqual({ p3: TRUTH_POINTS });
  });
});
