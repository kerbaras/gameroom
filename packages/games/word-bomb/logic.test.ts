import { beforeAll, describe, expect, it } from 'vitest';
import { AWAY_MS, type ControlInput, type PhoneView } from '@tapup/engine';
import { playGame } from '@tapup/engine/testing';
import {
  BOOM_MS,
  DONE_MS,
  EASY_LAPS,
  FUSE_MIN_MS,
  FUSE_START_MS,
  FUSE_STEP_MS,
  GRACE_MS,
  WIN_BONUS,
  fuseFor,
  livesFor,
  loadWords,
  wordBomb,
} from './logic';
import { EASY, HARD } from './prompts';
import { WORDS } from './words';

type TvView = ReturnType<typeof wordBomb.tvView>;
type Game = Parameters<Parameters<typeof playGame<unknown, ControlInput, TvView, PhoneView>>[2]>[0];

const played = new WeakMap<Game, Set<string>>();

/** Index of the player holding the bomb. */
const holder = (g: Game) => g.players.findIndex((p) => p.id === g.tv().turn);

/** A dictionary word with the letters the TV asks for that this game has not seen yet. */
function wordFor(g: Game): string {
  const used = played.get(g) ?? new Set();
  played.set(g, used);
  for (const word of WORDS) {
    if (word.includes(g.tv().prompt) && !used.has(word)) {
      used.add(word);
      return word;
    }
  }
  throw new Error(`no word for ${g.tv().prompt}`);
}

const sends = (g: Game, player: number, text: string, turn = g.pad(player).turn, done = true) =>
  g.input(player, { control: 'word', value: { text, done }, at: g.now(), turn });

/** The holder lands a word. Returns the word. */
function land(g: Game): string {
  const word = wordFor(g);
  sends(g, holder(g), word);
  return word;
}

/** Lets the fuse and its grace run out on the holder, then the explosion. */
function explode(g: Game): void {
  g.advance(g.tv().deadline - g.now() + GRACE_MS);
  if (g.tv().phase === 'boom') g.advance(BOOM_MS);
}

beforeAll(loadWords);

describe('Word Bomb', () => {
  it('starts with the first player holding the bomb, easy letters and a full fuse', () => {
    expect([2, 4, 5, 8].map(livesFor)).toEqual([3, 3, 2, 2]);
    for (const count of [2, 5, 8]) {
      playGame(wordBomb, count, (g) => {
        const tv = g.tv();
        expect(tv.phase).toBe('turn');
        expect(tv.turn).toBe('p1');
        expect(EASY).toContain(tv.prompt);
        expect(tv.fuseMs).toBe(FUSE_START_MS);
        expect(tv.deadline).toBe(g.now() + FUSE_START_MS);
        expect(tv.players).toEqual(g.players.map((p) => ({ id: p.id, lives: livesFor(count), words: 0 })));
        expect(g.pad(0)).toMatchObject({ done: false, big: tv.prompt.toUpperCase(), use: ['word'] });
        expect(g.pad(1)).toMatchObject({ done: true, note: 'P1 has the bomb', use: ['word'] });
      });
    }
  });

  it('asks only for letters that plenty of words contain', () => {
    const counts = new Map<string, number>([...EASY, ...HARD].map((p) => [p, 0]));
    for (const word of WORDS) {
      for (const size of [2, 3]) {
        const seen = new Set<string>();
        for (let i = 0; i + size <= word.length; i++) seen.add(word.slice(i, i + size));
        for (const chunk of seen) if (counts.has(chunk)) counts.set(chunk, counts.get(chunk)! + 1);
      }
    }
    expect(Math.min(...counts.values())).toBeGreaterThanOrEqual(400);
    expect(new Set([...EASY, ...HARD]).size).toBe(EASY.length + HARD.length);
  });

  it('lands a word: a point, the bomb moves on with new letters and a fresh fuse', () => {
    playGame(wordBomb, ['Ann', 'Bob', 'Cy'], (g) => {
      const first = g.tv().prompt;
      g.advance(4_000);
      const word = land(g);
      const tv = g.tv();
      expect(tv.turn).toBe('p2');
      expect(tv.prompt).not.toBe(first);
      expect(tv.deadline).toBe(g.now() + FUSE_START_MS);
      expect(tv.last).toEqual({ playerId: 'p1', word });
      expect(tv.players[0]).toEqual({ id: 'p1', lives: 3, words: 1 });
      expect(g.pad(1)).toMatchObject({ done: false, big: tv.prompt.toUpperCase() });
      expect(g.pad(0)).toMatchObject({ done: true, note: 'Bob has the bomb' });
    });
  });

  it('reads what a phone keyboard sends: capitals, spaces and punctuation are ignored', () => {
    playGame(wordBomb, 2, (g) => {
      const word = wordFor(g);
      sends(g, 0, ` ${word[0]!.toUpperCase()}${word.slice(1)}. `);
      expect(g.tv().last).toEqual({ playerId: 'p1', word });
    });
  });

  it('turns down a word and says why, without moving the bomb or the fuse', () => {
    playGame(wordBomb, 2, (g) => {
      const { prompt, deadline } = g.tv();
      const other = EASY.find((p) => !p.includes(prompt[0]!) && !p.includes(prompt[1]!))!;
      const without = [...WORDS].find((w) => !w.includes(prompt) && w.includes(other))!;

      sends(g, 0, prompt.slice(0, 2));
      expect(g.tv().reject).toEqual({ word: prompt.slice(0, 2), reason: 'short', n: 1 });
      expect(g.pad(0)).toMatchObject({ note: `Too short: ${prompt.slice(0, 2)}`, back: { n: 1, text: prompt.slice(0, 2) } });
      sends(g, 0, without);
      expect(g.tv().reject).toEqual({ word: without, reason: 'missing', n: 2 });
      sends(g, 0, `${prompt}qqzx`);
      expect(g.tv().reject).toEqual({ word: `${prompt}qqzx`, reason: 'unknown', n: 3 });

      expect(g.pad(0)).toMatchObject({ note: `Not in the dictionary: ${prompt}qqzx`, back: { n: 3, text: `${prompt}qqzx` } });
      expect(g.pad(1).back).toBeUndefined();
      expect(g.tv()).toMatchObject({ turn: 'p1', prompt, deadline, last: null });
      expect(g.tv().players[0]!.words).toBe(0);

      land(g);
      expect(g.tv().reject).toBeNull();
    });
  });

  it('gives a word it turned down back as it was typed', () => {
    playGame(wordBomb, 2, (g) => {
      sends(g, 0, 'Zzqxé-');
      expect(g.pad(0).back).toEqual({ n: 1, text: 'Zzqxé-' });
      expect(g.tv().reject).toEqual({ word: 'zzqx', reason: 'missing', n: 1 });
    });
  });

  it('never accepts the same word twice in a game', () => {
    playGame(wordBomb, 2, (g) => {
      const landed: string[] = [];
      for (let i = 0; i < 200; i++) {
        const again = landed.find((w) => w.includes(g.tv().prompt));
        if (again) {
          const p = holder(g);
          sends(g, p, again);
          expect(g.tv().reject).toMatchObject({ word: again, reason: 'used' });
          return;
        }
        landed.push(land(g));
      }
      throw new Error('no prompt matched an earlier word');
    });
  });

  it('ignores words from anyone but the holder and words sent for an earlier turn', () => {
    playGame(wordBomb, 3, (g) => {
      const word = wordFor(g);
      sends(g, 1, word);
      sends(g, 0, word, 0);
      g.rawInput(0, { control: 'word', at: 0, turn: 1 });
      g.rawInput(0, { control: 'word', value: { text: 'x'.repeat(100), done: true }, at: 0, turn: 1 });
      expect(g.tv()).toMatchObject({ turn: 'p1', last: null, reject: null });

      sends(g, 0, word);
      // Ann's phone sends the word again before it sees the new turn: it must not be judged against Bob's letters.
      sends(g, 0, word, 1);
      sends(g, 1, wordFor(g), 1);
      expect(g.tv()).toMatchObject({ turn: 'p2', reject: null });
      expect(g.tv().last).toEqual({ playerId: 'p1', word });
    });
  });

  it('shows the TV what the holder is typing, and nobody else', () => {
    playGame(wordBomb, 2, (g) => {
      sends(g, 0, 'Tra', 1, false);
      expect(g.tv().typing).toBe('tra');
      expect(g.pad(1)).not.toHaveProperty('typing');
      sends(g, 1, 'nope', 1, false);
      expect(g.tv().typing).toBe('tra');
      land(g);
      expect(g.tv().typing).toBe('');
    });
  });

  it('gives a slow link a grace period after the fuse on the screens runs out', () => {
    playGame(wordBomb, 2, (g) => {
      g.advance(FUSE_START_MS + GRACE_MS - 1);
      expect(g.now()).toBeGreaterThan(g.tv().deadline);
      land(g);
      expect(g.tv()).toMatchObject({ phase: 'turn', turn: 'p2' });
      expect(g.tv().players[0]).toEqual({ id: 'p1', lives: 3, words: 1 });
    });
  });

  it('explodes on the holder once the grace is over: a life is lost and the bomb moves on', () => {
    playGame(wordBomb, 2, (g) => {
      const word = wordFor(g);
      g.advance(FUSE_START_MS + GRACE_MS);
      expect(g.tv()).toMatchObject({ phase: 'boom', turn: null, boom: { playerId: 'p1', out: false } });
      expect(g.tv().players[0]!.lives).toBe(2);
      expect(g.tv().deadline).toBe(g.now() + BOOM_MS);
      expect(g.pad(0)).toMatchObject({ note: 'Watch the TV', use: ['word'] });
      expect(g.pad(1)).toMatchObject({ note: 'Watch the TV' });

      sends(g, 0, word);
      expect(g.tv().players[0]!.words).toBe(0);

      g.advance(BOOM_MS);
      expect(g.tv()).toMatchObject({ phase: 'turn', turn: 'p2', boom: null });
      expect(g.tv().deadline).toBe(g.now() + FUSE_START_MS);
    });
  });

  it('burns faster every lap down to a minimum, and brings in harder letters after the easy laps', () => {
    expect([0, 1, 7, 50].map(fuseFor)).toEqual([FUSE_START_MS, FUSE_START_MS - FUSE_STEP_MS, FUSE_MIN_MS, FUSE_MIN_MS]);
    playGame(wordBomb, 3, (g) => {
      const fuses: number[] = [];
      const prompts: string[] = [];
      for (let turn = 0; turn < 3 * 12; turn++) {
        fuses.push(g.tv().fuseMs);
        prompts.push(g.tv().prompt);
        land(g);
      }
      expect(fuses).toEqual(Array.from({ length: 36 }, (_, i) => fuseFor(Math.floor(i / 3))));
      expect(prompts.slice(0, 3 * EASY_LAPS).every((p) => EASY.includes(p))).toBe(true);
      expect(prompts.some((p) => HARD.includes(p))).toBe(true);
      expect(new Set(prompts).size).toBe(prompts.length);
    });
  });

  it('skips players who are out and ends when one is left, who gets the bonus', () => {
    const game = playGame(wordBomb, ['Ann', 'Bob', 'Cy'], (g) => {
      land(g); // Ann 1
      for (let i = 0; i < 3; i++) {
        expect(g.tv().turn).toBe('p2');
        explode(g); // Bob loses a life
        land(g); // Cy
        land(g); // Ann
      }
      expect(g.tv().players[1]).toEqual({ id: 'p2', lives: 0, words: 0 });
      expect(g.pad(1)).toMatchObject({ done: true, use: [] });
      // Bob is out: the bomb goes from Ann straight to Cy.
      expect(g.tv().turn).toBe('p3');
      land(g);
      expect(g.tv().turn).toBe('p1');

      for (let i = 0; i < 3; i++) {
        expect(g.tv().turn).toBe('p1');
        explode(g);
        if (i < 2) land(g);
      }
      expect(g.tv()).toMatchObject({ phase: 'done', winner: 'p3', turn: null, boom: { playerId: 'p1', out: true } });
      expect(g.pad(2)).toMatchObject({ note: 'Watch the TV', use: [] });
      expect(g.pad(0)).toMatchObject({ note: 'Watch the TV' });
      expect(g.scores).toBeNull();
      g.advance(DONE_MS);
    });
    expect(game.scores).toEqual({ p1: 4, p2: 0, p3: 6 + WIN_BONUS });
  });

  it('plays a full game of 8 with two lives each', () => {
    const game = playGame(wordBomb, 8, (g) => {
      for (let turn = 0; g.tv().phase !== 'done'; turn++) {
        if (turn > 500) throw new Error('the game does not end');
        // Everyone but the last player lets the bomb go off.
        if (g.tv().turn === 'p8') land(g);
        else explode(g);
      }
      expect(g.tv().winner).toBe('p8');
      g.advance(DONE_MS);
    });
    expect(game.scores).toEqual({ p1: 0, p2: 0, p3: 0, p4: 0, p5: 0, p6: 0, p7: 0, p8: 1 + WIN_BONUS });
  });

  it('passes the bomb on when its holder leaves', () => {
    playGame(wordBomb, 3, (g) => {
      land(g);
      g.advance(5_000);
      g.leave(1);
      expect(g.tv()).toMatchObject({ phase: 'turn', turn: 'p3' });
      expect(g.tv().deadline).toBe(g.now() + FUSE_START_MS);
      expect(g.tv().players.map((p) => p.id)).toEqual(['p1', 'p3']);
      land(g);
      expect(g.tv().turn).toBe('p1');
    });
  });

  it('keeps the turn where it is when someone else leaves', () => {
    playGame(wordBomb, 4, (g) => {
      land(g);
      land(g);
      const { deadline } = g.tv();
      g.leave(0);
      expect(g.tv()).toMatchObject({ turn: 'p3', deadline });
      g.leave(3);
      expect(g.tv()).toMatchObject({ turn: 'p3', deadline });
      land(g);
      expect(g.tv().turn).toBe('p2');
    });
  });

  it('moves on from an explosion even if that player leaves during it', () => {
    playGame(wordBomb, 3, (g) => {
      g.advance(FUSE_START_MS + GRACE_MS);
      expect(g.tv().phase).toBe('boom');
      g.leave(0);
      expect(g.tv()).toMatchObject({ phase: 'boom', boom: null });
      g.advance(BOOM_MS);
      expect(g.tv()).toMatchObject({ phase: 'turn', turn: 'p2' });
    });
  });

  it('ends with the remaining player as the winner when everyone else leaves', () => {
    const game = playGame(wordBomb, 3, (g) => {
      land(g);
      g.leave(2);
      expect(g.tv().phase).toBe('turn');
      g.leave(1);
      expect(g.tv()).toMatchObject({ phase: 'done', winner: 'p1' });
      g.advance(DONE_MS);
    });
    expect(game.scores).toEqual({ p1: 1 + WIN_BONUS });
    expect(game.left).toEqual({ p2: 0, p3: 0 });
  });

  it('keeps the last word on the TV when whoever played it leaves', () => {
    playGame(wordBomb, 3, (g) => {
      const word = land(g);
      g.leave(0);
      expect(g.tv().last).toEqual({ playerId: 'p1', word });
      g.leave(1);
      expect(g.tv()).toMatchObject({ phase: 'done', winner: 'p3', last: { word } });
    });
  });

  it('ranks a player who left with the words they had', () => {
    const game = playGame(wordBomb, 3, (g) => {
      land(g);
      g.leave(0);
      g.leave(1);
      g.advance(DONE_MS);
    });
    expect(game.scores).toEqual({ p3: WIN_BONUS });
    expect(game.left).toEqual({ p1: 1, p2: 0 });
  });
});

describe('Word Bomb with a phone that is gone', () => {
  const lives = (g: Game) => g.tv().players.map((p) => p.lives);

  it('moves the bomb on from a holder whose phone is gone, who keeps their lives', () => {
    playGame(wordBomb, 3, (g) => {
      const gone = holder(g);
      g.connection(gone, false);
      g.advance(AWAY_MS - 1);
      expect(holder(g)).toBe(gone);
      g.advance(1);
      expect(g.tv()).toMatchObject({ phase: 'turn', boom: null });
      expect(holder(g)).toBe((gone + 1) % 3);
      expect(lives(g)).toEqual([3, 3, 3]);
    });
  });

  it('passes the bomb around a phone that is gone, and back to it once it has returned', () => {
    playGame(wordBomb, 3, (g) => {
      const first = holder(g);
      const gone = (first + 1) % 3;
      const last = (first + 2) % 3;
      g.connection(gone, false);
      g.advance(AWAY_MS);
      land(g);
      expect(holder(g)).toBe(last);
      g.connection(gone, true);
      land(g);
      land(g);
      expect(holder(g)).toBe(gone);
      expect(lives(g)).toEqual([3, 3, 3]);
    });
  });

  it('keeps the bomb with its holder when only a player who is out has a phone here', () => {
    playGame(wordBomb, 3, (g) => {
      const out = holder(g);
      for (let life = 0; life < 3; life++) {
        while (holder(g) !== out) land(g);
        explode(g);
      }
      expect(lives(g)[out]).toBe(0);
      g.connection((out + 1) % 3, false);
      g.connection((out + 2) % 3, false);
      g.advance(AWAY_MS);
      const held = holder(g);
      g.advance(1_000);
      expect(g.tv()).toMatchObject({ phase: 'turn', boom: null });
      expect(holder(g)).toBe(held);
      expect(lives(g).filter((left) => left === 3)).toHaveLength(2);
    });
  });

  it('goes on as before when every phone is gone', () => {
    playGame(wordBomb, 2, (g) => {
      const first = holder(g);
      g.connection(0, false);
      g.connection(1, false);
      g.advance(fuseFor(0) + GRACE_MS);
      expect(g.tv()).toMatchObject({ phase: 'boom', boom: { playerId: g.players[first]!.id } });
    });
  });
});
