import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { DONE_MS, MISS_MS, TURN_MS, memoryMatch, pairsFor, step } from './logic';

type Game = Parameters<Parameters<typeof playGame<unknown, { card: number } | { cursor: number }, TvView, PadView>>[2]>[0];
type TvView = ReturnType<typeof memoryMatch.tvView>;
type PadView = ReturnType<typeof memoryMatch.padView>;

/** Whose turn it is, as a player index. */
const turn = (g: Game) => g.players.findIndex((p) => p.id === g.tv().turn);

/** Peeks at every face by flipping cards two at a time and letting each miss time out. Returns face by card index. */
function solve(seed: number, players: number): string[] {
  const faces: string[] = [];
  playGame(
    memoryMatch,
    players,
    (g) => {
      const total = g.tv().cards.length;
      for (let i = 0; i < total; i += 2) {
        const p = turn(g);
        g.input(p, { card: i });
        g.input(p, { card: i + 1 });
        const cards = g.tv().cards;
        faces[i] = cards[i]!.face!;
        faces[i + 1] = cards[i + 1]!.face!;
        if (g.tv().phase === 'miss') g.advance(MISS_MS);
      }
    },
    { seed },
  );
  return faces;
}

/** Indexes of two different cards that match / do not match, among cards still face down. */
function pick(g: Game, faces: string[], match: boolean): [number, number] {
  const down = g.tv().cards.flatMap((c, i) => (c.owner === null ? [i] : []));
  for (const a of down) for (const b of down) if (a < b && (faces[a] === faces[b]) === match) return [a, b];
  throw new Error('no such pair');
}

describe('Memory Match', () => {
  it('deals a shuffled deck of pairs sized to the player count, face down', () => {
    expect([2, 3, 4, 5, 6, 8].map(pairsFor)).toEqual([8, 8, 10, 10, 12, 12]);
    for (const players of [2, 4, 8]) {
      playGame(memoryMatch, players, (g) => {
        expect(g.tv().cards).toHaveLength(pairsFor(players) * 2);
        expect(g.tv().cards.every((c) => c.face === null && c.owner === null)).toBe(true);
        expect(g.pad(0).open.every(Boolean)).toBe(true);
      });
      const faces = solve(1, players);
      const counts = new Map<string, number>();
      for (const f of faces) counts.set(f, (counts.get(f) ?? 0) + 1);
      expect(counts.size).toBe(pairsFor(players));
      expect([...counts.values()].every((n) => n === 2)).toBe(true);
    }
    expect(solve(1, 2)).not.toEqual(solve(2, 2));
  });

  it('scores a pair, keeps it face up and gives the same player another turn', () => {
    const faces = solve(7, 2);
    playGame(
      memoryMatch,
      ['Ann', 'Bob'],
      (g) => {
        expect(g.tv().turn).toBe('p1');
        expect(g.pad(0).myTurn).toBe(true);
        expect(g.pad(1)).toMatchObject({ myTurn: false, turnName: 'Ann' });

        const [a, b] = pick(g, faces, true);
        g.input(0, { card: a });
        expect(g.tv().cards[a]).toEqual({ face: faces[a], owner: null });
        g.input(0, { card: b });
        expect(g.tv().cards[a]).toEqual({ face: faces[a], owner: 'p1' });
        expect(g.tv().cards[b]).toEqual({ face: faces[b], owner: 'p1' });
        expect(g.tv().scores).toEqual({ p1: 1, p2: 0 });
        expect(g.pad(1).open.map((open, i) => (open ? [] : [i])).flat()).toEqual([a, b].sort((x, y) => x - y));
        expect(g.tv().turn).toBe('p1');
        expect(g.fx.at(-1)).toMatchObject({ to: 'all', name: 'match' });
      },
      { seed: 7 },
    );
  });

  it('shows a miss to everyone, then hides it and passes the turn', () => {
    const faces = solve(7, 3);
    playGame(
      memoryMatch,
      3,
      (g) => {
        const [a, b] = pick(g, faces, false);
        g.input(0, { card: a });
        g.input(0, { card: b });
        expect(g.tv().phase).toBe('miss');
        expect(g.tv().cards[a]!.face).toBe(faces[a]);
        expect(g.pad(2).open[b]).toBe(false);

        // Nobody can flip while the miss is showing.
        const [c] = pick(g, faces, true);
        g.input(0, { card: c });
        g.input(1, { card: c });
        expect(g.tv().cards.filter((x) => x.face !== null)).toHaveLength(2);

        g.advance(MISS_MS);
        expect(g.tv().cards.every((x) => x.face === null)).toBe(true);
        expect(g.tv()).toMatchObject({ phase: 'pick', turn: 'p2', scores: { p1: 0, p2: 0, p3: 0 } });
        expect(g.tv().deadline).toBe(g.now() + TURN_MS);
      },
      { seed: 7 },
    );
  });

  it('ignores flips out of turn, repeated taps, matched cards and invalid input', () => {
    const faces = solve(3, 2);
    playGame(
      memoryMatch,
      2,
      (g) => {
        const [a, b] = pick(g, faces, true);
        g.input(1, { card: a });
        expect(g.tv().cards[a]!.face).toBeNull();

        g.input(0, { card: a });
        g.input(0, { card: a }); // a double tap must not count as the second card
        expect(g.tv().phase).toBe('pick');
        expect(g.tv().cards.filter((x) => x.face !== null)).toHaveLength(1);

        g.rawInput(0, { card: 99 });
        g.rawInput(0, { card: -1 });
        g.rawInput(0, { card: 1.5 });
        g.rawInput(0, 'b');
        g.input(0, { card: 23 }); // in the schema, but not on a 16-card board
        expect(g.tv().cards.filter((x) => x.face !== null)).toHaveLength(1);

        g.input(0, { card: b });
        g.input(0, { card: a }); // already matched
        expect(g.tv().scores.p1).toBe(1);
        expect(g.tv().cards.filter((x) => x.face !== null)).toHaveLength(2);
      },
      { seed: 3 },
    );
  });

  it('passes the turn when a player runs out of time, hiding a lone flipped card', () => {
    playGame(memoryMatch, 2, (g) => {
      g.advance(TURN_MS - 1);
      expect(g.tv().turn).toBe('p1');
      g.input(0, { card: 0 }); // the first flip restarts the clock
      g.advance(TURN_MS - 1);
      expect(g.tv().turn).toBe('p1');
      g.advance(1);
      expect(g.tv().turn).toBe('p2');
      expect(g.tv().cards[0]!.face).toBeNull();
      g.advance(TURN_MS);
      expect(g.tv().turn).toBe('p1');
    });
  });

  it('ends once every pair is found, with pairs as scores', () => {
    const faces = solve(5, 2);
    const game = playGame(
      memoryMatch,
      2,
      (g) => {
        // Ann misses once, Bob then clears the board.
        g.input(0, { card: pick(g, faces, false)[0] });
        g.input(0, { card: pick(g, faces, false)[1] });
        g.advance(MISS_MS);
        for (let i = 0; i < 8; i++) {
          const [a, b] = pick(g, faces, true);
          g.input(1, { card: a });
          g.input(1, { card: b });
        }
        expect(g.tv()).toMatchObject({ phase: 'done', turn: null });
        expect(g.scores).toBeNull();
        g.advance(DONE_MS);
      },
      { seed: 5 },
    );
    expect(game.scores).toEqual({ p1: 0, p2: 8 });
  });

  it('skips a player who leaves, also in the middle of their turn', () => {
    const faces = solve(9, 5);
    playGame(
      memoryMatch,
      5,
      (g) => {
        g.leave(2); // not their turn: order becomes p1, p2, p4, p5
        expect(g.tv().turn).toBe('p1');
        expect(g.tv().scores).toEqual({ p1: 0, p2: 0, p4: 0, p5: 0 });

        const [a, b] = pick(g, faces, false);
        g.input(0, { card: a });
        g.input(0, { card: b });
        g.leave(0); // leaves while their miss is showing
        expect(g.tv()).toMatchObject({ phase: 'pick', turn: 'p2' });
        expect(g.tv().cards.every((x) => x.face === null)).toBe(true);
        g.advance(MISS_MS); // the cancelled hide timer must not skip p2
        expect(g.tv().turn).toBe('p2');

        g.input(1, { card: a });
        g.leave(1); // leaves with one card up
        expect(g.tv().turn).toBe('p4');
        expect(g.tv().cards[a]!.face).toBeNull();
      },
      { seed: 9 },
    );
  });

  it('ends early when only one player is left', () => {
    const faces = solve(4, 2);
    const game = playGame(
      memoryMatch,
      2,
      (g) => {
        const [a, b] = pick(g, faces, true);
        g.input(0, { card: a });
        g.input(0, { card: b });
        g.leave(1);
        expect(g.tv().phase).toBe('done');
        g.advance(DONE_MS);
      },
      { seed: 4 },
    );
    expect(game.scores).toEqual({ p1: 1 });
  });

  it('shows the TV where the player in turn points, and only that player', () => {
    playGame(memoryMatch, 3, (g) => {
      const p = turn(g);
      const other = (p + 1) % 3;
      expect(g.tv().cursor).toBe(0);

      g.input(other, { cursor: 9 });
      expect(g.tv().cursor).toBe(0);
      g.input(p, { cursor: 5 });
      expect(g.tv().cursor).toBe(5);
      expect(g.pad(p).cursor).toBe(5);
      expect(g.pad(other).cursor).toBe(9);

      g.rawInput(p, { cursor: 16 });
      g.rawInput(p, { cursor: 2, card: 2 });
      expect(g.tv().cursor).toBe(5);

      // The turn times out: the next player's own cursor takes over.
      g.advance(TURN_MS);
      expect(turn(g)).toBe(other);
      expect(g.tv().cursor).toBe(9);
    });
  });

  it('hides the cursor while a miss is shown and moves it to a flipped card', () => {
    const faces = solve(7, 2);
    playGame(
      memoryMatch,
      2,
      (g) => {
        const p = turn(g);
        const [a, b] = pick(g, faces, false);
        g.input(p, { card: a });
        expect(g.tv().cursor).toBe(a);
        g.input(p, { card: b });
        expect(g.tv().phase).toBe('miss');
        expect(g.tv().cursor).toBeNull();
      },
      { seed: 7 },
    );
  });

  describe('a swipe', () => {
    /** A 4 by 4 table from four rows of text: `o` is a card still face down, `.` one already turned. */
    const table = (...rows: string[]) => [...rows.join('')].map((c) => c === 'o');

    it('moves one card over on a full table, running on into the next row at a side edge', () => {
      const open = table('oooo', 'oooo', 'oooo', 'oooo');
      expect(step(open, 5, 'right')).toBe(6);
      expect(step(open, 5, 'left')).toBe(4);
      expect(step(open, 5, 'up')).toBe(1);
      expect(step(open, 5, 'down')).toBe(9);
      expect(step(open, 3, 'right')).toBe(4);
      expect(step(open, 4, 'left')).toBe(3);
      expect(step(open, 15, 'right')).toBe(15);
      expect(step(open, 0, 'left')).toBe(0);
      expect(step(open, 2, 'up')).toBe(2);
      expect(step(open, 14, 'down')).toBe(14);
    });

    it('steps over cards that are already turned', () => {
      const open = table('o..o', 'oooo', '.ooo', 'oooo');
      expect(step(open, 0, 'right')).toBe(3);
      expect(step(open, 3, 'left')).toBe(0);
      expect(step(open, 4, 'down')).toBe(12);
      expect(step(open, 12, 'up')).toBe(4);
    });

    it('leaves the row or column when nothing in it is left that way, taking the nearest card', () => {
      const open = table('o...', '..o.', '...o', '....');
      expect(step(open, 0, 'right')).toBe(6);
      expect(step(open, 0, 'down')).toBe(6);
      expect(step(open, 6, 'right')).toBe(11);
      expect(step(open, 11, 'up')).toBe(6);
      expect(step(open, 11, 'left')).toBe(6);
      expect(step(open, 11, 'down')).toBe(11);
      // From a card that is itself turned, as after a flip.
      expect(step(open, 15, 'up')).toBe(11);
    });

    it('reaches a card boxed in by the four corners', () => {
      const open = table('o..o', '.o..', '....', 'o..o');
      expect(step(open, 0, 'right')).toBe(3);
      expect(step(open, 3, 'right')).toBe(5);
      expect(step(open, 12, 'left')).toBe(5);
    });

    it('walks every card still face down with sideways swipes alone, on every table of 16 there can be', () => {
      for (let left = 1; left < 1 << 16; left++) {
        const open = Array.from({ length: 16 }, (_, i) => Boolean((left >> i) & 1));
        const cards = open.flatMap((isOpen, i) => (isOpen ? [i] : []));
        const walk = (from: number, dir: 'left' | 'right') => {
          const seen: number[] = [];
          for (let at = from, to = step(open, at, dir); to !== at; at = to, to = step(open, at, dir)) seen.push(to);
          return seen;
        };
        // Starting on a turned card at either end, as after a flip.
        const start = open[0] ? [0] : [];
        const end = open[15] ? [15] : [];
        if (`${[...start, ...walk(0, 'right')]}` !== `${cards}`) throw new Error(`right skips a card on ${left.toString(2)}`);
        if (`${[...walk(15, 'left').reverse(), ...end]}` !== `${cards}`) throw new Error(`left skips a card on ${left.toString(2)}`);
      }
    });

    it('can reach every card still face down from anywhere, whatever is left', () => {
      const dirs = ['left', 'right', 'up', 'down'] as const;
      let seed = 7;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (const size of [16, 20, 24]) {
        for (let round = 0; round < 300; round++) {
          const share = random();
          const open = Array.from({ length: size }, () => random() < share);
          for (let start = 0; start < size; start++) {
            const reached = new Set([start]);
            for (const from of reached) for (const dir of dirs) reached.add(step(open, from, dir));
            expect(open.every((isOpen, i) => !isOpen || reached.has(i))).toBe(true);
          }
        }
      }
    });
  });
});
