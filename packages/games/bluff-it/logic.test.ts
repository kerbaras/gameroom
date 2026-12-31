import { describe, expect, it } from 'vitest';
import { AWAY_MS } from '@tapup/engine';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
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

type Game = Played<ControlInput, ReturnType<typeof bluffIt.tvView>, PhoneView>;

/** The real answer to the question on the TV, as the board shows it. */
const truth = (g: Game) => clean(QUESTIONS.find((q) => q.q === g.tv().question)!.a);
/** The board index of an answer. */
const at = (g: Game, text: string) => g.tv().options.findIndex((o) => o.text === text);
const send = (g: Game, player: number, control: string, value: unknown) => g.rawInput(player, { control, value, at: g.now(), turn: g.pad(player).turn });
const lie = (g: Game, player: number, text: string) => send(g, player, 'lie', { text, done: true });
const vote = (g: Game, player: number, text: string) => send(g, player, 'vote', `${at(g, text)}`);
const labels = (g: Game, player: number) => g.pad(player).options!.map((o) => o.label);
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
      expect(g.pad(0)).toMatchObject({ use: ['lie'], done: false, note: 'Fill the blank on the TV with a lie' });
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
      lie(g, 0, ' zebra  crossing ');
      expect(g.pad(0)).toMatchObject({ use: [], note: 'ZEBRA CROSSING', done: true });
      expect(g.tv().waitingOn).toEqual(['p2', 'p3']);
      lie(g, 0, 'second thoughts');
      expect(g.pad(0)).toMatchObject({ use: [], note: 'ZEBRA CROSSING', done: true });
      lie(g, 1, 'bananas');
      expect(g.tv().phase).toBe('write');
      lie(g, 2, 'cheese');

      const tv = g.tv();
      expect(tv.phase).toBe('vote');
      expect(tv.deadline).toBe(g.now() + VOTE_MS);
      expect(tv.options.map((o) => o.text).sort()).toEqual(['BANANAS', 'CHEESE', 'ZEBRA CROSSING', truth(g)].sort());
      expect(tv.options.every((o) => !o.truth && o.authors.length === 0 && o.voters.length === 0)).toBe(true);
      expect(labels(g, 0).sort()).toEqual(['BANANAS', 'CHEESE', truth(g)].sort());
      expect(g.pad(0).options!.every((o) => tv.options[Number(o.id)]!.text === o.label)).toBe(true);
    });
  });

  it('refuses the real answer as a lie and lets the player try again', () => {
    playGame(bluffIt, 3, (g) => {
      lie(g, 0, `the ${truth(g).toLowerCase()}!`);
      expect(g.pad(0)).toMatchObject({ use: ['lie'], note: 'That is the real answer! Write a lie instead', back: { n: 1, text: `the ${truth(g).toLowerCase()}!` } });
      expect(g.tv().waitingOn).toContain('p1');
      lie(g, 0, 'a real lie');
      expect(g.pad(0)).toMatchObject({ big: 'Your lie is in', note: 'A REAL LIE' });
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
          lie(g, 0, q.also[0]!);
          expect(g.pad(0)).toMatchObject({ use: ['lie'], back: { n: 1 } });
          tried++;
        },
        { seed },
      );
    }
    expect(tried).toBe(1);
  });

  it('refuses the real answer in the singular or the plural, and a number written as a word', () => {
    const tried = new Set<string>();
    for (let seed = 1; seed < 400 && tried.size < 3; seed++) {
      playGame(
        bluffIt,
        3,
        (g) => {
          const { a } = QUESTIONS.find((q) => q.q === g.tv().question)!;
          const other = a === '13' ? 'Thirteen' : a === 'emus' ? 'an emu' : a === 'Canada' ? 'Canadas' : null;
          if (!other || tried.has(a)) return;
          lie(g, 0, other);
          expect(g.pad(0)).toMatchObject({ use: ['lie'], back: { n: 1, text: other } });
          tried.add(a);
        },
        { seed },
      );
    }
    expect([...tried].sort()).toEqual(['13', 'Canada', 'emus']);
  });

  it('refuses a lie with nothing to read in it', () => {
    playGame(bluffIt, 3, (g) => {
      for (const blank of ['\u200b\u200b', '\u2060 \ufeff', '\u200d', '\u2800\u2800', '\u3164']) lie(g, 0, blank);
      expect(g.pad(0)).toMatchObject({ use: ['lie'], note: 'Fill the blank on the TV with a lie' });
      expect(g.tv().waitingOn).toContain('p1');
      lie(g, 0, '!!!');
      expect(g.pad(0)).toMatchObject({ big: 'Your lie is in', note: '!!!' });
    });
  });

  it('puts a lie still being typed on the board when the writing time runs out', () => {
    playGame(bluffIt, 4, (g) => {
      const typing = (player: number, text: string) => send(g, player, 'lie', { text, done: false });
      lie(g, 0, 'alpha');
      typing(1, 'almost fin');
      typing(1, 'almost finished');
      // What is being typed is nobody's answer yet: the round still waits for it.
      expect(g.tv().waitingOn).toEqual(['p2', 'p3', 'p4']);
      expect(g.pad(1)).toMatchObject({ use: ['lie'], note: 'Fill the blank on the TV with a lie' });
      typing(2, truth(g).toLowerCase());
      typing(3, 'gone');
      typing(3, '');
      g.advance(WRITE_MS);
      expect(g.tv().phase).toBe('vote');
      expect(g.tv().options.map((o) => o.text).sort()).toEqual(['ALPHA', 'ALMOST FINISHED', truth(g)].sort());
      expect(labels(g, 1)).not.toContain('ALMOST FINISHED');
      vote(g, 0, 'ALMOST FINISHED');
      g.advance(VOTE_MS);
      expect(g.tv().gains).toMatchObject({ p2: FOOL_POINTS });
    });
  });

  it('forgets what was typed before a lie was sent or refused', () => {
    playGame(bluffIt, 3, (g) => {
      send(g, 0, 'lie', { text: 'first idea', done: false });
      lie(g, 0, truth(g));
      g.advance(WRITE_MS);
      expect(g.tv().options.map((o) => o.text)).not.toContain('FIRST IDEA');
    });
  });

  it('measures a lie before capitals lengthen it', () => {
    playGame(bluffIt, 3, (g) => {
      const text = 'ß'.repeat(LIE_MAX);
      lie(g, 0, text);
      expect(g.pad(0).note).toBe(text.toUpperCase());
    });
  });

  it('drops lies that are empty or too long, and votes that are not allowed', () => {
    playGame(bluffIt, 3, (g) => {
      lie(g, 0, '   ');
      lie(g, 0, 'x'.repeat(LIE_MAX + 1));
      send(g, 0, 'lie', 7);
      send(g, 0, 'lie', { text: 'still typing', done: false });
      send(g, 0, 'vote', '0');
      expect(g.tv().waitingOn).toContain('p1');
      lie(g, 0, 'x'.repeat(LIE_MAX));
      lie(g, 1, 'bananas');
      lie(g, 2, 'cheese');

      lie(g, 0, 'too late');
      send(g, 0, 'vote', '99');
      send(g, 0, 'vote', '1.5');
      vote(g, 0, 'X'.repeat(LIE_MAX)); // own lie
      expect(g.pad(0).chosen).toBeUndefined();
      vote(g, 0, 'BANANAS');
      vote(g, 0, truth(g)); // already voted
      expect(g.pad(0)).toMatchObject({ chosen: `${at(g, 'BANANAS')}`, note: 'Locked in' });
    });
  });

  it('scores the truth and every player fooled, then reveals who wrote and picked what', () => {
    playGame(bluffIt, 4, (g) => {
      ['alpha', 'bravo', 'charlie', 'delta'].forEach((text, i) => lie(g, i, text));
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
      expect(tv.options[at(g, 'ALPHA')]).toEqual({ text: 'ALPHA', truth: false, authors: ['p1'], gone: [], voters: ['p2', 'p3'] });
      expect(tv.options[at(g, truth(g))]).toEqual({ text: truth(g), truth: true, authors: [], gone: [], voters: ['p1'] });

      // The TV tells who fooled whom.
      [0, 1, 2, 3].map((i) => g.pad(i)).forEach((pad) => expect(pad).toMatchObject({ use: [], note: 'Watch the TV' }));
    });
  });

  it('merges identical lies into one answer that pays every author', () => {
    playGame(bluffIt, 4, (g) => {
      lie(g, 0, 'A Moon Rock');
      lie(g, 1, 'moon rock!');
      lie(g, 2, 'cheese');
      lie(g, 3, 'bananas');
      expect(g.tv().options).toHaveLength(4);
      expect(labels(g, 0)).not.toContain('A MOON ROCK');
      expect(labels(g, 1)).not.toContain('A MOON ROCK');
      vote(g, 0, 'A MOON ROCK'); // cannot pick the shared lie either
      expect(g.pad(0).chosen).toBeUndefined();
      vote(g, 2, 'A MOON ROCK');
      g.advance(VOTE_MS);
      expect(g.tv().gains).toEqual({ p1: FOOL_POINTS, p2: FOOL_POINTS, p3: 0, p4: 0 });
    });
  });

  it('fills a thin board with house lies and moves on when the writing time runs out', () => {
    playGame(bluffIt, 3, (g) => {
      const fakes = QUESTIONS.find((q) => q.q === g.tv().question)!.fakes.map(clean);
      lie(g, 0, 'only me');
      g.advance(WRITE_MS);
      const tv = g.tv();
      expect(tv.phase).toBe('vote');
      expect(tv.options.map((o) => o.text).sort()).toEqual(['ONLY ME', truth(g), fakes[0]].sort());
      vote(g, 1, fakes[0]!);
      vote(g, 2, 'ONLY ME');
      g.advance(VOTE_MS);
      expect(g.tv().gains).toEqual({ p1: FOOL_POINTS, p2: 0, p3: 0 });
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
        expect(g.pad(0)).toMatchObject({ use: ['lie'], done: false });
        [0, 1, 2].forEach((i) => lie(g, i, `lie ${i}`));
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
      lie(g, 0, 'alpha');
      lie(g, 1, 'bravo');
      lie(g, 2, 'charlie');
      g.leave(3);
      expect(g.tv().phase).toBe('vote');
      expect(g.tv().scores).toEqual({ p1: 0, p2: 0, p3: 0 });

      vote(g, 0, 'CHARLIE');
      vote(g, 1, 'CHARLIE');
      g.leave(2);
      const tv = g.tv();
      expect(tv.phase).toBe('reveal');
      // The lie of the player who left is still on the board under their name, but pays nobody.
      expect(tv.options[at(g, 'CHARLIE')]).toMatchObject({ authors: [], gone: ['P3'], voters: ['p1', 'p2'] });
      expect(tv.gains).toEqual({ p1: 0, p2: 0 });
    });
  });

  it('ranks a player who left with the score they had', () => {
    const { scores, left } = playGame(bluffIt, 4, (g) => {
      [0, 1, 2, 3].forEach((i) => lie(g, i, `lie ${i}`));
      vote(g, 0, truth(g));
      [1, 2, 3].forEach((i) => vote(g, i, 'LIE 0'));
      g.leave(0);
      g.leave(1);
      g.leave(2);
    });
    expect(left).toEqual({ p1: TRUTH_POINTS + 3 * FOOL_POINTS, p2: 0, p3: 0 });
    expect(scores).toEqual({ p4: 0 });
  });

  it('ends the game when only one player is left', () => {
    const game = playGame(bluffIt, 3, (g) => {
      [0, 1, 2].forEach((i) => lie(g, i, `lie ${i}`));
      vote(g, 0, truth(g));
      g.leave(1);
      expect(g.scores).toBeNull();
      g.leave(2);
    });
    expect(game.scores).toEqual({ p1: 0 });
  });

  it('goes on with a game saved before drafts and leavers\' names were kept', () => {
    playGame(bluffIt, 4, (g) => {
      lie(g, 0, 'alpha');
      const saved = JSON.parse(JSON.stringify(g.save()), (key, value) => (['drafts', 'names', 'gone'].includes(key) ? undefined : value));
      playGame(bluffIt, saved, (old) => {
        old.rawInput(1, { control: 'lie', value: { text: 'bravo', done: false }, at: old.now(), turn: g.pad(1).turn });
        lie(old, 2, 'charlie');
        old.leave(3);
        old.advance(WRITE_MS);
        expect(old.tv().options.map((o) => o.text).sort()).toEqual(['ALPHA', 'BRAVO', 'CHARLIE', truth(old)].sort());
        old.leave(2);
        old.advance(VOTE_MS);
        expect(old.tv().options[at(old, 'CHARLIE')]).toMatchObject({ authors: [], gone: [] });
      }, { startAt: g.now() });
    });
  });
});

describe('a phone that is gone', () => {
  it('stops waiting for its lie and its vote, and waits for both again once it is back', () => {
    playGame(bluffIt, 3, (g: Game) => {
      g.connection(2, false);
      lie(g, 0, 'a kazoo');
      lie(g, 1, 'a trombone');
      expect(g.tv().phase).toBe('write');
      g.advance(AWAY_MS);
      expect(g.tv().phase).toBe('vote');
      vote(g, 0, truth(g));
      vote(g, 1, truth(g));
      expect(g.tv().phase).toBe('reveal');
      expect(g.tv().scores).toMatchObject({ p1: TRUTH_POINTS, p2: TRUTH_POINTS, p3: 0 });

      g.connection(2, true);
      g.advance(revealMs(g));
      lie(g, 0, 'a kazoo');
      lie(g, 1, 'a trombone');
      expect(g.tv().phase).toBe('write');
      lie(g, 2, 'a tuba');
      expect(g.tv().phase).toBe('vote');
      vote(g, 0, truth(g));
      vote(g, 1, truth(g));
      expect(g.tv().phase).toBe('vote');
      vote(g, 2, 'A KAZOO');
      expect(g.tv().phase).toBe('reveal');
      expect(g.tv().scores).toMatchObject({ p1: 2 * TRUTH_POINTS + FOOL_POINTS, p3: 0 });
    });
  });

  it('puts what a phone had typed before it went on the board', () => {
    playGame(bluffIt, 3, (g: Game) => {
      send(g, 2, 'lie', { text: 'a tuba', done: false });
      g.connection(2, false);
      lie(g, 0, 'a kazoo');
      lie(g, 1, 'a trombone');
      g.advance(AWAY_MS);
      expect(g.tv().phase).toBe('vote');
      expect(at(g, 'A TUBA')).toBeGreaterThanOrEqual(0);
    });
  });
});
