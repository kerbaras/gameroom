import { describe, expect, it } from 'vitest';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { BOOM_POINTS, DIRS, LAG_MS, READ_MS, REVEAL_MS, ROUNDS, SHOUT_MS, catcher, hotPotatoQuiz, type Dir } from './logic';
import { QUESTIONS } from './questions';

type Tv = ReturnType<typeof hotPotatoQuiz.tvView>;
type Game = Played<ControlInput, Tv, PhoneView>;

/** How often the engine moves the game on by itself; whatever happens at a moment shows by the next tick. */
const TICK = 50;
const READY = 4_000 + TICK;
const play = (players: number, script: (g: Game) => void, seed = 1) => playGame(hotPotatoQuiz, players, script, { seed });
const holder = (g: Game) => g.players.findIndex((p) => p.id === g.tv().holder);
const others = (g: Game) => g.players.map((_, i) => i).filter((i) => i !== holder(g));
const act = (g: Game, what: 'next' | 'throw', at = g.now()) =>
  g.input(holder(g), what === 'next' ? { control: 'next', value: true, at } : { control: 'throw', value: 'up', at });
const answer = (g: Game, player: number, dir: Dir, at = g.now()) => g.input(player, { control: 'answer', value: dir, at });
const controls = (g: Game) => g.players.map((_, i) => g.pad(i).use);

function toShout(g: Game) {
  g.advance(READY + READ_MS);
  expect(g.tv()).toMatchObject({ phase: 'shout', shown: 1 });
  g.advance(TICK);
}
/** Shows all three choices and waits until the potato can be thrown. */
function shoutAll(g: Game) {
  for (let i = 0; i < 2; i++) {
    g.advance(SHOUT_MS);
    act(g, 'next');
  }
  g.advance(SHOUT_MS);
  expect(g.tv().shown).toBe(3);
}
/** The three choices, read off the holder's phone. */
const said = (g: Game) => g.pad(holder(g)).note!.split(' · ').map((part) => part.replace(/^.*(1st|2nd|3rd)\s/, '').replaceAll('\u00a0', ' '));
/** The right swipe, worked out the way the players do. */
function rightDir(g: Game): Dir {
  const right = QUESTIONS.find(([question]) => question === g.tv().question)![1];
  return DIRS[said(g).indexOf(right)]!;
}
const wrongDir = (g: Game) => DIRS.find((dir) => dir !== rightDir(g))!;

describe('questions', () => {
  it('are unique, with three different choices short enough to shout', () => {
    expect(new Set(QUESTIONS.map(([question]) => question)).size).toBe(QUESTIONS.length);
    expect(QUESTIONS.length).toBeGreaterThan(ROUNDS * 4);
    for (const [question, ...choices] of QUESTIONS) {
      expect(new Set(choices).size, question).toBe(3);
      expect(question.length, question).toBeLessThanOrEqual(70);
      for (const choice of choices) expect(choice.length, choice).toBeLessThanOrEqual(16);
    }
  });
});

describe('catcher', () => {
  type Others = Parameters<typeof catcher>[0];
  const others = (changes: Record<string, Partial<Others[string]>>): Others =>
    Object.fromEntries(['b', 'c', 'd'].map((id) => [id, { holds: 0, away: false, ...changes[id] }]));
  const said = (dir: Dir, at: number) => ({ answer: { dir, at } });
  it('is someone who got it wrong, else someone who did not answer, else the slowest', () => {
    expect(catcher(others({ b: said('up', 1), c: said('left', 2) }), 'up')).toBe('c');
    expect(catcher(others({ b: said('up', 1), c: said('up', 2) }), 'up')).toBe('d');
    expect(catcher(others({ b: said('up', 1), c: said('up', 9), d: said('up', 3) }), 'up')).toBe('c');
  });
  it('is nobody whose phone is away, unless nobody else is there', () => {
    const away = { away: true };
    expect(catcher(others({ b: { ...said('left', 1), ...away }, c: away }), 'up')).toBe('d');
    expect(catcher(others({ b: { ...said('left', 1), ...away }, c: away, d: away }), 'up')).toBe('b');
  });
  it('goes around: whoever held it least comes first', () => {
    expect(catcher(others({ b: { ...said('left', 1), holds: 1 }, c: { ...said('left', 2), holds: 2 } }), 'up')).toBe('b');
  });
});

describe('Hot Potato Quiz', () => {
  it('shows the question on the TV and the choices only on the holder’s phone, one at a time', () => {
    play(4, (g) => {
      g.advance(READY);
      expect(g.tv()).toMatchObject({ phase: 'read', round: 1, shown: 0 });
      expect(g.tv().question).not.toBe('');
      expect(controls(g)).toEqual([[], [], [], []]);
      g.advance(READ_MS + TICK);
      const from = holder(g);
      const [first] = QUESTIONS.find(([question]) => question === g.tv().question)!.slice(1).filter((choice) => choice === g.pad(from).big);
      expect(first).toBeDefined();
      expect(controls(g)).toEqual([0, 1, 2, 3].map((i) => (i === from ? ['next'] : ['answer'])));
      shoutAll(g);
      expect(g.pad(from).use).toEqual(['throw']);
      expect(said(g)).toHaveLength(3);
      expect(said(g)[0]).toBe(first);
      expect(g.pad(from).big).toBe(said(g)[2]);
      const secret = [g.tv(), ...others(g).map((i) => g.pad(i))].map((view) => JSON.stringify(view));
      for (const view of secret) for (const choice of said(g)) expect(view).not.toContain(`"${choice}"`);
      for (const i of others(g)) expect(g.pad(i)).toMatchObject({ big: 'Listen!', note: `${g.players[from]!.name} is shouting` });
    });
  });

  it('pays everyone who got it right and a holder who was understood, and throws to someone who got it wrong', () => {
    play(4, (g) => {
      toShout(g);
      shoutAll(g);
      const from = holder(g);
      const [a, b, c] = others(g) as [number, number, number];
      answer(g, a, rightDir(g));
      answer(g, b, wrongDir(g));
      answer(g, c, rightDir(g));
      act(g, 'throw');
      expect(g.tv().phase).toBe('toss');
      g.advance(LAG_MS + TICK);
      const { reveal, scores } = g.tv();
      expect(reveal).toMatchObject({ how: 'thrown', holder: g.players[from]!.id });
      expect([from, a, b, c].map((i) => scores[g.players[i]!.id])).toEqual([1, 1, 0, 1]);
      expect(holder(g)).toBe(b);
      g.advance(REVEAL_MS);
      expect(g.tv()).toMatchObject({ phase: 'read', round: 2 });
    });
  });

  it('does not pay a holder nobody understood', () => {
    play(4, (g) => {
      toShout(g);
      shoutAll(g);
      const from = holder(g);
      for (const i of others(g)) answer(g, i, wrongDir(g));
      act(g, 'throw');
      g.advance(LAG_MS + TICK);
      expect(g.tv().scores[g.players[from]!.id]).toBe(0);
    });
  });

  it('gives every choice time to be shouted, and a tap that came early is kept', () => {
    play(3, (g) => {
      toShout(g);
      act(g, 'next');
      act(g, 'next');
      expect(g.tv().shown).toBe(1);
      g.advance(SHOUT_MS);
      expect(g.tv().shown).toBe(2);
      g.advance(SHOUT_MS * 3);
      expect(g.tv().shown).toBe(2);
    });
  });

  it('takes two quick taps on a slow link as one, so no choice is skipped', () => {
    play(3, (g) => {
      toShout(g);
      g.advance(SHOUT_MS);
      const at = g.now();
      const from = holder(g);
      g.advance(1_000);
      g.input(from, { control: 'next', value: true, at });
      expect(g.tv().shown).toBe(2);
      g.advance(SHOUT_MS);
      g.input(from, { control: 'next', value: true, at: at + 700 });
      g.advance(SHOUT_MS);
      expect(g.tv().shown).toBe(2);
    });
  });

  it('cannot be thrown before all three choices are out', () => {
    play(3, (g) => {
      toShout(g);
      g.advance(SHOUT_MS);
      act(g, 'throw');
      expect(g.tv()).toMatchObject({ phase: 'shout', shown: 1 });
    });
  });

  it('takes no answer for a choice not shouted yet, from the holder, or for another question', () => {
    play(3, (g) => {
      toShout(g);
      const [a] = others(g) as [number];
      answer(g, a, 'right');
      answer(g, holder(g), 'left');
      answer(g, a, 'left', g.now() - 1_000);
      g.input(a, { control: 'answer', value: 'down', at: g.now() });
      expect(g.tv().answered).toEqual([]);
      answer(g, a, 'left');
      expect(g.tv().answered).toEqual([g.players[a]!.id]);
    });
  });

  it('counts an answer made before the throw that arrives after it, and not one made later', () => {
    play(3, (g) => {
      toShout(g);
      shoutAll(g);
      const [a, b] = others(g) as [number, number];
      const right = rightDir(g);
      const thrownAt = g.now();
      act(g, 'throw');
      g.advance(300);
      answer(g, a, right, thrownAt - 20);
      answer(g, b, right, thrownAt + 200);
      expect(g.tv().answered).toEqual([g.players[a]!.id]);
    });
  });

  it('blows up in the hands of a holder who is too slow, and costs them no more than they have', () => {
    play(3, (g) => {
      toShout(g);
      const from = holder(g);
      for (let i = 0; i < 500 && g.tv().phase !== 'reveal'; i++) g.advance(100);
      expect(g.tv().reveal).toMatchObject({ how: 'boom', holder: g.players[from]!.id });
      expect(g.tv().scores[g.players[from]!.id]).toBe(0);
      expect(holder(g)).not.toBe(from);
    });
  });

  it('takes points off a holder who has them when it blows up', () => {
    play(2, (g) => {
      g.advance(READY);
      for (let round = 1; round <= 3; round++) {
        g.advance(READ_MS);
        shoutAll(g);
        answer(g, others(g)[0]!, rightDir(g));
        act(g, 'throw');
        g.advance(LAG_MS + REVEAL_MS);
      }
      const from = g.players[holder(g)]!.id;
      expect(g.tv().scores[from]).toBe(3);
      for (let i = 0; i < 500 && g.tv().phase !== 'reveal'; i++) g.advance(100);
      expect(g.tv().reveal).toMatchObject({ how: 'boom', holder: from, gains: { [from]: -BOOM_POINTS } });
      expect(g.tv().scores[from]).toBe(3 - BOOM_POINTS);
    });
  });

  it('lets a throw made before the bang still save a holder on a slow link', () => {
    play(3, (g) => {
      toShout(g);
      shoutAll(g);
      for (let i = 0; i < 5000 && g.tv().phase !== 'swell'; i++) g.advance(10);
      expect(g.tv().phase).toBe('swell');
      act(g, 'throw', g.now() - 200);
      g.advance(LAG_MS + TICK);
      expect(g.tv().reveal?.how).toBe('thrown');
    });
  });

  it('does not count answers made after the throw that arrived before it, and goes back to the one they changed', () => {
    play(3, (g) => {
      toShout(g);
      shoutAll(g);
      const [a, b] = others(g) as [number, number];
      const [right, wrong] = [rightDir(g), wrongDir(g)];
      answer(g, a, right);
      g.advance(100);
      const thrownAt = g.now();
      g.advance(200);
      answer(g, a, wrong);
      answer(g, b, right);
      act(g, 'throw', thrownAt);
      expect(g.tv().answered).toEqual([g.players[a]!.id]);
      g.advance(LAG_MS + TICK);
      expect(g.tv().scores[g.players[a]!.id]).toBe(1);
      expect(g.tv().scores[g.players[b]!.id]).toBe(0);
    });
  });

  it('counts answers made until the potato was free to go, when an early throw arrives late', () => {
    play(3, (g) => {
      toShout(g);
      for (let i = 0; i < 2; i++) {
        g.advance(SHOUT_MS);
        act(g, 'next');
      }
      const [a] = others(g) as [number];
      g.advance(SHOUT_MS - 200);
      const swipedAt = g.now();
      g.advance(100);
      answer(g, a, rightDir(g));
      g.advance(200);
      act(g, 'throw', swipedAt);
      expect(g.tv()).toMatchObject({ phase: 'toss', answered: [g.players[a]!.id] });
    });
  });

  it('keeps the answer made before the throw when a later swipe overtakes it', () => {
    play(3, (g) => {
      toShout(g);
      shoutAll(g);
      const [a] = others(g) as [number];
      const [right, wrong] = [rightDir(g), wrongDir(g)];
      const at = g.now();
      g.advance(200);
      answer(g, a, wrong, at + 100);
      answer(g, a, right, at);
      act(g, 'throw', at + 50);
      expect(g.tv()).toMatchObject({ phase: 'toss', answered: [g.players[a]!.id] });
      g.advance(LAG_MS + TICK);
      expect(g.tv().scores[g.players[a]!.id]).toBe(1);
    });
  });

  it('counts a swipe back to the first choice, though the one between them arrives last', () => {
    play(3, (g) => {
      toShout(g);
      shoutAll(g);
      const [a] = others(g) as [number];
      const [right, wrong] = [rightDir(g), wrongDir(g)];
      const at = g.now();
      g.advance(200);
      answer(g, a, right, at);
      answer(g, a, right, at + 100);
      answer(g, a, wrong, at + 50);
      act(g, 'throw');
      g.advance(LAG_MS + TICK);
      expect(g.tv().scores[g.players[a]!.id]).toBe(1);
    });
  });

  it('blows up on a throw that was queued but not free to go when the fuse ended', () => {
    // The fuse is hidden, so find when it ends in this room, then play it again up to just before.
    let fuse = 0;
    play(3, (g) => {
      toShout(g);
      const from = g.now();
      while (g.tv().phase === 'shout') g.advance(10);
      fuse = g.now() - from;
    });
    play(3, (g) => {
      toShout(g);
      g.advance(SHOUT_MS);
      act(g, 'next');
      g.advance(fuse - SHOUT_MS - 500);
      act(g, 'next');
      g.advance(100);
      act(g, 'throw');
      
      g.advance(400 + LAG_MS);
      expect(g.tv().reveal?.how).toBe('boom');
    });
  });

  it('goes on when the holder leaves mid-shout, and ends when one player is left', () => {
    const g = play(3, (g) => {
      toShout(g);
      const from = holder(g);
      g.leave(from);
      expect(g.tv().reveal?.how).toBe('lost');
      expect(holder(g)).not.toBe(from);
      g.advance(REVEAL_MS);
      expect(g.tv().phase).toBe('read');
      g.leave(holder(g));
      expect(g.tv().phase).toBe('done');
      g.advance(10_000);
    });
    expect(Object.keys(g.scores!)).toHaveLength(1);
  });

  it('ranks a player who left with the points they had', () => {
    const g = play(2, (g) => {
      toShout(g);
      shoutAll(g);
      const [other] = others(g) as [number];
      answer(g, other, rightDir(g));
      act(g, 'throw');
      g.advance(LAG_MS + TICK);
      g.leave(other);
      g.advance(10_000);
      expect(g.left).toEqual({ [g.players[other]!.id]: 1 });
    });
    expect(g.scores).not.toBeNull();
  });

  it('hands the potato on when the holder’s phone drops, before or during the shouting', () => {
    play(4, (g) => {
      g.advance(READY);
      const first = holder(g);
      g.connection(first, false);
      expect(holder(g)).not.toBe(first);
      expect(g.tv()).toMatchObject({ phase: 'read', round: 1 });
      expect(g.pad(first).big).toBe('Read the TV');
      g.advance(READ_MS);
      const second = holder(g);
      g.connection(second, false);
      expect(g.tv().reveal).toMatchObject({ how: 'lost', holder: g.players[second]!.id });
      expect([first, second]).not.toContain(holder(g));
      g.connection(first, true);
      g.advance(REVEAL_MS);
      expect(g.tv()).toMatchObject({ phase: 'read', round: 2 });
    });
  });

  it('does not wait for a phone that is away, nor hold it against the holder', () => {
    play(4, (g) => {
      toShout(g);
      const from = holder(g);
      const [a, b, c] = others(g) as [number, number, number];
      g.connection(b, false);
      g.connection(c, false);
      shoutAll(g);
      answer(g, a, rightDir(g));
      expect(g.pad(from).note).toContain('Everyone is in!');
      act(g, 'throw');
      g.advance(LAG_MS + TICK);
      expect(g.tv().scores[g.players[from]!.id]).toBe(1);
      expect(holder(g)).toBe(a);
    });
  });

  it('keeps going to the results when every phone is away', () => {
    const g = play(3, (g) => {
      toShout(g);
      for (const i of [0, 1, 2]) g.connection(i, false);
      for (let i = 0; i < 20_000 && g.tv().phase !== 'done'; i++) g.advance(100);
      expect(g.tv().phase).toBe('done');
      g.advance(10_000);
    });
    expect(Object.keys(g.scores!)).toHaveLength(3);
  });

  it.each([2, 3, 8])('plays a whole game with %i players', (players) => {
    const held = new Set<number>();
    const g = play(players, (g) => {
      g.advance(READY);
      for (let round = 1; round <= ROUNDS; round++) {
        expect(g.tv()).toMatchObject({ phase: 'read', round });
        held.add(holder(g));
        g.advance(READ_MS);
        shoutAll(g);
        for (const i of others(g)) answer(g, i, (i + round) % 3 ? rightDir(g) : wrongDir(g));
        act(g, 'throw');
        g.advance(LAG_MS + TICK);
        expect(g.tv().reveal?.how).toBe('thrown');
        g.advance(REVEAL_MS);
      }
      expect(g.tv().phase).toBe('done');
      g.advance(10_000);
    });
    expect(Object.keys(g.scores!)).toHaveLength(players);
    expect(held.size).toBe(players);
  });
});
