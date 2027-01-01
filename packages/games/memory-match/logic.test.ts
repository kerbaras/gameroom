import { describe, expect, it } from 'vitest';
import { AWAY_MS } from '@tapup/engine';
import type { ControlInput, PhoneView, SwipeDir } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { DONE_MS, FACES, LATE_MS, LEVELS, MISS_MS, TURN_MS, TWIN, memoryMatch, pairsFor, step } from './logic';

type TvView = ReturnType<typeof memoryMatch.tvView>;
type Game = Played<ControlInput, TvView, PhoneView>;

const move = (g: Game, player: number, value: SwipeDir) => g.input(player, { control: 'move', value, at: g.now(), turn: g.pad(player).turn });
const tapCard = (g: Game, player: number) => g.input(player, { control: 'flip', value: true, at: g.now(), turn: g.pad(player).turn });

/** The player in turn swipes to a card and taps it. */
function flip(g: Game, player: number, card: number): void {
  while (g.tv().cursor !== card) move(g, player, g.tv().cursor! < card ? 'right' : 'left');
  tapCard(g, player);
}

/** Whose turn it is, as a player index. */
const turn = (g: Game) => g.players.findIndex((p) => p.id === g.tv().turn);

/** Peeks at every face by flipping cards two at a time and letting each miss time out. Returns face by card index. */
function solve(seed: number, players: number, level?: string): string[] {
  const faces: string[] = [];
  playGame(
    memoryMatch,
    players,
    (g) => {
      const total = g.tv().cards.length;
      for (let i = 0; i < total; i += 2) {
        const p = turn(g);
        flip(g, p, i);
        flip(g, p, i + 1);
        const cards = g.tv().cards;
        faces[i] = cards[i]!.face!;
        faces[i + 1] = cards[i + 1]!.face!;
        if (g.tv().phase === 'miss') g.advance(MISS_MS);
      }
    },
    { seed, level },
  );
  return faces;
}

/** Indexes of two different cards that match / do not match, among cards still face down. */
function pick(g: Game, faces: string[], match: boolean): [number, number] {
  const down = g.tv().cards.flatMap((c, i) => (c.owner === null ? [i] : []));
  for (const a of down) for (const b of down) if (a < b && (faces[a] === faces[b]) === match) return [a, b];
  throw new Error('no such pair');
}

/** A seed that lets the first player start, so that a test can say who plays. */
function seedFor(players: number): number {
  for (let seed = 1; ; seed++) {
    let first = -1;
    playGame(memoryMatch, players, (g) => void (first = turn(g)), { seed });
    if (first === 0) return seed;
  }
}

describe('Memory Match', () => {
  it('deals a shuffled deck of pairs sized to the player count, face down', () => {
    expect([2, 3, 4, 5, 6, 8].map(pairsFor)).toEqual([8, 8, 10, 10, 12, 12]);
    for (const players of [2, 4, 8]) {
      playGame(memoryMatch, players, (g) => {
        expect(g.tv().cards).toHaveLength(pairsFor(players) * 2);
        expect(g.tv().cards.every((c) => c.face === null && c.owner === null)).toBe(true);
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
    const seed = seedFor(2);
    const faces = solve(seed, 2);
    playGame(
      memoryMatch,
      ['Ann', 'Bob'],
      (g) => {
        expect(g.tv().turn).toBe('p1');
        expect(g.pad(0)).toMatchObject({ done: false, buzz: true, note: 'Your turn' });
        expect(g.pad(1)).toMatchObject({ done: true, note: "Ann's turn. Watch the TV" });

        const [a, b] = pick(g, faces, true);
        flip(g, 0, a);
        expect(g.tv().cards[a]).toEqual({ face: faces[a], owner: null });
        flip(g, 0, b);
        expect(g.tv().cards[a]).toEqual({ face: faces[a], owner: 'p1' });
        expect(g.tv().cards[b]).toEqual({ face: faces[b], owner: 'p1' });
        expect(g.tv().scores).toEqual({ p1: 1, p2: 0 });
        expect(g.tv().turn).toBe('p1');
        expect(g.fx.at(-1)).toMatchObject({ to: 'all', name: 'match' });
      },
      { seed },
    );
  });

  it('shows a miss to everyone, then hides it and passes the turn', () => {
    const seed = seedFor(3);
    const faces = solve(seed, 3);
    playGame(
      memoryMatch,
      3,
      (g) => {
        const [a, b] = pick(g, faces, false);
        flip(g, 0, a);
        flip(g, 0, b);
        expect(g.tv().phase).toBe('miss');
        expect(g.tv().cards[a]!.face).toBe(faces[a]);

        // Nobody can flip while the miss is showing.
        expect(g.pad(0)).toMatchObject({ done: true, use: [] });
        tapCard(g, 0);
        tapCard(g, 1);
        expect(g.tv().cards.filter((x) => x.face !== null)).toHaveLength(2);

        g.advance(MISS_MS);
        expect(g.tv().cards.every((x) => x.face === null)).toBe(true);
        expect(g.tv()).toMatchObject({ phase: 'pick', turn: 'p2', scores: { p1: 0, p2: 0, p3: 0 } });
        expect(g.tv().deadline).toBe(g.now() + TURN_MS);
      },
      { seed },
    );
  });

  it('ignores flips out of turn, repeated taps, matched cards and invalid input', () => {
    const seed = seedFor(2);
    const faces = solve(seed, 2);
    playGame(
      memoryMatch,
      2,
      (g) => {
        const up = () => g.tv().cards.filter((x) => x.face !== null);
        const [a, b] = pick(g, faces, true);
        tapCard(g, 1);
        expect(up()).toHaveLength(0);

        flip(g, 0, a);
        tapCard(g, 0); // a double tap must not count as the second card
        expect(g.tv().phase).toBe('pick');
        g.rawInput(0, { control: 'move', value: 'sideways', at: 1, turn: 1 });
        g.rawInput(0, { control: 'peek', value: true, at: 1, turn: 1 });
        g.rawInput(0, 'b');
        expect(up()).toHaveLength(1);

        flip(g, 0, b);
        tapCard(g, 0); // already matched
        expect(g.tv().scores.p1).toBe(1);
        expect(up()).toHaveLength(2);
      },
      { seed },
    );
  });

  it('passes the turn when a player runs out of time, hiding a lone flipped card', () => {
    playGame(memoryMatch, 2, (g) => {
      g.advance(TURN_MS - 1);
      expect(g.tv().turn).toBe('p1');
      flip(g, 0, 0); // the first flip restarts the clock
      g.advance(TURN_MS - 1);
      expect(g.tv().turn).toBe('p1');
      g.advance(1 + LATE_MS);
      expect(g.tv().turn).toBe('p2');
      expect(g.tv().cards[0]!.face).toBeNull();
      g.advance(TURN_MS + LATE_MS);
      expect(g.tv().turn).toBe('p1');
    }, { seed: seedFor(2) });
  });

  it('ends once every pair is found, with pairs as scores', () => {
    const seed = seedFor(2);
    const faces = solve(seed, 2);
    const game = playGame(
      memoryMatch,
      2,
      (g) => {
        // Ann misses once, Bob then clears the board.
        flip(g, 0, pick(g, faces, false)[0]);
        flip(g, 0, pick(g, faces, false)[1]);
        g.advance(MISS_MS);
        for (let i = 0; i < 8; i++) {
          const [a, b] = pick(g, faces, true);
          flip(g, 1, a);
          flip(g, 1, b);
        }
        expect(g.tv()).toMatchObject({ phase: 'done', turn: null });
        expect(g.scores).toBeNull();
        g.advance(DONE_MS);
      },
      { seed },
    );
    expect(game.scores).toEqual({ p1: 0, p2: 8 });
  });

  it('skips a player who leaves, also in the middle of their turn', () => {
    const seed = seedFor(5);
    const faces = solve(seed, 5);
    playGame(
      memoryMatch,
      5,
      (g) => {
        g.leave(2); // not their turn: order becomes p1, p2, p4, p5
        expect(g.tv().turn).toBe('p1');
        expect(g.tv().scores).toEqual({ p1: 0, p2: 0, p4: 0, p5: 0 });

        const [a, b] = pick(g, faces, false);
        flip(g, 0, a);
        flip(g, 0, b);
        g.leave(0); // leaves while their miss is showing: it stays up for its time
        expect(g.tv().phase).toBe('miss');
        g.advance(MISS_MS);
        expect(g.tv()).toMatchObject({ phase: 'pick', turn: 'p2' });
        expect(g.tv().cards.every((x) => x.face === null)).toBe(true);
        g.advance(TURN_MS - 1);

        flip(g, 1, a);
        g.leave(1); // leaves with one card up
        expect(g.tv().turn).toBe('p4');
        expect(g.tv().cards[a]!.face).toBeNull();
        expect(g.tv().deadline).toBe(g.now() + TURN_MS); // whoever takes over has a whole turn
      },
      { seed },
    );
  });

  it('ends early when only one player is left', () => {
    const seed = seedFor(2);
    const faces = solve(seed, 2);
    const game = playGame(
      memoryMatch,
      2,
      (g) => {
        const [a, b] = pick(g, faces, true);
        flip(g, 0, a);
        flip(g, 0, b);
        g.leave(1);
      },
      { seed },
    );
    expect(game.scores).toEqual({ p1: 1 });
  });

  it('shows the TV where the player in turn points, and only that player', () => {
    playGame(memoryMatch, 3, (g) => {
      expect(g.tv().cursor).toBe(0);
      move(g, 1, 'right');
      expect(g.tv().cursor).toBe(0);
      move(g, 0, 'down');
      expect(g.tv().cursor).toBe(4);

      // The turn times out: the next player starts from their own cursor, and the first finds theirs again.
      g.advance(TURN_MS + LATE_MS);
      expect(g.tv()).toMatchObject({ turn: 'p2', cursor: 0 });
      g.advance(2 * (TURN_MS + LATE_MS));
      expect(g.tv()).toMatchObject({ turn: 'p1', cursor: 4 });
    }, { seed: seedFor(3) });
  });

  it('hides the cursor while a miss is shown and moves it to a flipped card', () => {
    const seed = seedFor(2);
    const faces = solve(seed, 2);
    playGame(
      memoryMatch,
      2,
      (g) => {
        const p = turn(g);
        const [a, b] = pick(g, faces, false);
        flip(g, p, a);
        expect(g.tv().cursor).toBe(a);
        flip(g, p, b);
        expect(g.tv().phase).toBe('miss');
        expect(g.tv().cursor).toBeNull();
      },
      { seed },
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
  it('tells every screen about a miss with a payload the wire accepts', () => {
    const faces = solve(7, 2);
    playGame(
      memoryMatch,
      2,
      (g) => {
        const p = turn(g);
        const [a, b] = pick(g, faces, false);
        flip(g, p, a);
        flip(g, p, b);
        // An effect with no payload is dropped by every screen as an invalid message.
        expect(g.fx.at(-1)).toEqual({ to: 'all', name: 'miss', d: { playerId: g.players[p]!.id } });
      },
      { seed: 7 },
    );
  });

  it('shows the room that a player ran out of time before the turn moves on', () => {
    playGame(memoryMatch, 3, (g) => {
      const p = turn(g);
      const next = g.players[(p + 1) % 3]!.id;
      flip(g, p, 0);
      g.advance(TURN_MS);
      // Their name stays up with the card they flipped, and nobody can play.
      expect(g.tv()).toMatchObject({ phase: 'late', turn: g.players[p]!.id, cursor: null });
      expect(g.tv().cards[0]!.face).not.toBeNull();
      expect(g.pad(p)).toMatchObject({ done: true, use: [], note: 'Out of time' });
      tapCard(g, (p + 1) % 3);
      g.advance(LATE_MS - 1);
      expect(g.tv().phase).toBe('late');
      g.advance(1);
      expect(g.tv()).toMatchObject({ phase: 'pick', turn: next });
      expect(g.tv().deadline).toBe(g.now() + TURN_MS);
    });
  });

  it('passes the turn once when a player leaves while their time-out is showing', () => {
    playGame(memoryMatch, 3, (g) => {
      const p = turn(g);
      const next = g.players[(p + 1) % 3]!.id;
      g.advance(TURN_MS);
      g.leave(p);
      expect(g.tv().phase).toBe('late');
      g.advance(LATE_MS);
      expect(g.tv()).toMatchObject({ phase: 'pick', turn: next });
    });
  });

  it('does not start every game with the first player to join', () => {
    const first = (seed: number) => {
      let id: string | null = null;
      playGame(memoryMatch, 4, (g) => void (id = g.tv().turn), { seed });
      return id;
    };
    expect(new Set(Array.from({ length: 20 }, (_, seed) => first(seed))).size).toBe(4);
  });

  it('starts a turn pointing at a card that can still be flipped', () => {
    const faces = solve(7, 2);
    playGame(
      memoryMatch,
      2,
      (g) => {
        const p = turn(g);
        // The pair under the other player's untouched cursor is taken before their first turn.
        const twin = faces.findIndex((face, i) => i > 0 && face === faces[0]);
        flip(g, p, 0);
        flip(g, p, twin);
        const [a, b] = pick(g, faces, false);
        flip(g, p, a);
        flip(g, p, b);
        g.advance(MISS_MS);
        expect(g.tv().turn).toBe(g.players[1 - p]!.id);
        expect(g.tv().cards[g.tv().cursor!]!.owner).toBeNull();
        tapCard(g, 1 - p);
        expect(g.tv().cards.filter((card) => card.face !== null && card.owner === null)).toHaveLength(1);
      },
      { seed: 7 },
    );
  });

  describe('levels', () => {
    it('offers the board as it always was first, then a larger one and one of look-alikes', () => {
      expect(memoryMatch.levels).toEqual([
        { id: 'classic', name: 'Classic' },
        { id: 'big-board', name: 'Big Board' },
        { id: 'look-alikes', name: 'Look-alikes' },
      ]);
      expect(LEVELS.map((level) => level.id)).toEqual(memoryMatch.levels!.map((level) => level.id));
    });

    it('deals the first level card for card as a game with no level picked, in four rows of the first creatures', () => {
      for (const players of [2, 4, 8]) {
        const faces = solve(3, players);
        expect(solve(3, players, 'classic')).toEqual(faces);
        expect(new Set(faces)).toEqual(new Set(FACES.slice(0, pairsFor(players))));
        playGame(memoryMatch, players, (g) => expect(g.tv().rows).toBe(4), { seed: 3, level: 'classic' });
      }
      // The very deal of the game before it had levels.
      expect(solve(1, 2)).toEqual([
        'bluebird', 'turtle', 'shark', 'koi', 'chick', 'tabby', 'turtle', 'corgi', 'bluebird', 'bee', 'tabby', 'shark', 'bee', 'chick', 'koi', 'corgi',
      ]);
      expect(solve(1, 5)).toEqual([
        'tabby', 'bat', 'bee', 'bluebird', 'jelly', 'shark', 'tabby', 'chick', 'jelly', 'koi',
        'bee', 'bluebird', 'koi', 'shark', 'turtle', 'corgi', 'chick', 'turtle', 'bat', 'corgi',
      ]);
    });

    it('lays a big board in five rows of six, or six rows of six from four players on, with every creature at most once', () => {
      for (const [players, rows, pairs] of [[2, 5, 15], [3, 5, 15], [4, 6, 18], [8, 6, 18]] as const) {
        playGame(
          memoryMatch,
          players,
          (g) => {
            expect(g.tv().rows).toBe(rows);
            expect(g.tv().cards).toHaveLength(rows * 6);
          },
          { level: 'big-board' },
        );
        const counts = new Map<string, number>();
        for (const face of solve(1, players, 'big-board')) counts.set(face, (counts.get(face) ?? 0) + 1);
        expect(counts.size).toBe(pairs);
        expect([...counts.values()].every((n) => n === 2)).toBe(true);
        expect([...counts.keys()].every((face) => (FACES as readonly string[]).includes(face))).toBe(true);
      }
    });

    it('moves the cursor up and down a column of a big board', () => {
      playGame(
        memoryMatch,
        2,
        (g) => {
          const p = turn(g);
          for (const row of [1, 2, 3, 4]) {
            move(g, p, 'down');
            expect(g.tv().cursor).toBe(row * 6);
          }
          move(g, p, 'down');
          expect(g.tv().cursor).toBe(24);
          move(g, p, 'right');
          move(g, p, 'up');
          expect(g.tv().cursor).toBe(19);
        },
        { level: 'big-board' },
      );
    });

    it('deals look-alikes as the first level\'s board, with every creature beside its twin in other colours', () => {
      for (const players of [2, 4, 8]) {
        const faces = solve(1, players, 'look-alikes');
        expect(faces).toHaveLength(pairsFor(players) * 2);
        playGame(memoryMatch, players, (g) => expect(g.tv().rows).toBe(4), { level: 'look-alikes' });
        const counts = new Map<string, number>();
        for (const face of faces) counts.set(face, (counts.get(face) ?? 0) + 1);
        expect(counts.size).toBe(pairsFor(players));
        expect([...counts.values()].every((n) => n === 2)).toBe(true);
        const plain = [...counts.keys()].filter((face) => !face.endsWith(TWIN));
        expect(plain).toHaveLength(pairsFor(players) / 2);
        for (const face of plain) expect(counts.has(face + TWIN)).toBe(true);
      }
      expect(new Set(solve(1, 2, 'look-alikes'))).not.toEqual(new Set(solve(2, 2, 'look-alikes')));
    });

    it('does not pair a creature with its twin', () => {
      const seed = seedFor(2);
      const faces = solve(seed, 2, 'look-alikes');
      playGame(
        memoryMatch,
        2,
        (g) => {
          const p = turn(g);
          const a = faces.findIndex((face) => !face.endsWith(TWIN));
          const twin = faces.indexOf(faces[a]! + TWIN);
          flip(g, p, a);
          flip(g, p, twin);
          expect(g.tv().phase).toBe('miss');
          expect(g.tv().scores[g.players[p]!.id]).toBe(0);
          g.advance(MISS_MS);
          const q = turn(g);
          expect(q).not.toBe(p);
          flip(g, q, a);
          flip(g, q, faces.lastIndexOf(faces[a]!));
          expect(g.tv().scores[g.players[q]!.id]).toBe(1);
        },
        { seed, level: 'look-alikes' },
      );
    });
  });
});

describe('a phone that is gone', () => {
  it('ends the turn of a player whose phone goes, and passes them over until they are back', () => {
    playGame(memoryMatch, 3, (g: Game) => {
      const gone = turn(g);
      const next = (gone + 1) % 3;
      const last = (gone + 2) % 3;
      g.connection(gone, false);
      g.advance(AWAY_MS);
      expect(g.tv().phase).toBe('late');
      g.advance(LATE_MS);
      expect(turn(g)).toBe(next);
      g.advance(TURN_MS + LATE_MS);
      expect(turn(g)).toBe(last);
      g.advance(TURN_MS + LATE_MS);
      expect(g.tv().phase).toBe('pick');
      expect(turn(g)).toBe(next);
      expect(g.tv().scores).toHaveProperty(g.players[gone]!.id, 0);

      g.connection(gone, true);
      g.advance(TURN_MS + LATE_MS);
      g.advance(TURN_MS + LATE_MS);
      expect(turn(g)).toBe(gone);
      tapCard(g, gone);
      expect(g.tv().cards.filter((card) => card.face !== null)).toHaveLength(1);
    });
  });
});
