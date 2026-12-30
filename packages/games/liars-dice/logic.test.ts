import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { REVEAL_MS, TURN_MS, countFace, diceFor, liarsDice, lowestRaise, raises } from './logic';

type TvView = ReturnType<typeof liarsDice.tvView>;
type PadView = ReturnType<typeof liarsDice.padView>;
type Input = Parameters<typeof liarsDice.onInput>[3];
type Game = Parameters<Parameters<typeof playGame<unknown, Input, TvView, PadView>>[2]>[0];

/** Whose turn it is, as a player index. */
const turn = (g: Game) => g.players.findIndex((p) => p.id === g.tv().turn);
const bid = (g: Game, player: number, qty: number, face: number) =>
  g.input(player, { type: 'bid', seq: g.pad(player).seq, qty, face });
const liar = (g: Game, player: number) => g.input(player, { type: 'liar', seq: g.pad(player).seq });
/** How many dice on the table count toward `face`, read from every phone. */
const onTable = (g: Game, face: number) => g.players.reduce((n, _, i) => n + countFace(g.pad(i).mine, face), 0);

describe("Liar's Dice", () => {
  it('orders bids by quantity, then face', () => {
    expect(raises({ qty: 1, face: 2 }, null)).toBe(true);
    expect(raises({ qty: 2, face: 2 }, { qty: 1, face: 6 })).toBe(true);
    expect(raises({ qty: 2, face: 5 }, { qty: 2, face: 4 })).toBe(true);
    expect(raises({ qty: 2, face: 4 }, { qty: 2, face: 4 })).toBe(false);
    expect(raises({ qty: 1, face: 6 }, { qty: 2, face: 2 })).toBe(false);
    expect(lowestRaise(null, 10)).toEqual({ qty: 1, face: 2 });
    expect(lowestRaise({ qty: 3, face: 4 }, 10)).toEqual({ qty: 3, face: 5 });
    expect(lowestRaise({ qty: 3, face: 6 }, 10)).toEqual({ qty: 4, face: 2 });
    expect(lowestRaise({ qty: 10, face: 6 }, 10)).toBeNull();
  });

  it('counts ones as every face', () => {
    expect(countFace([1, 1, 3, 4, 6], 4)).toBe(3);
    expect(countFace([2, 3, 5], 6)).toBe(0);
  });

  it('deals fewer dice each in bigger rooms and shows a roll only to its owner', () => {
    expect([2, 3, 4, 5, 8].map(diceFor)).toEqual([5, 4, 4, 3, 3]);
    for (const players of [2, 4, 8]) {
      playGame(liarsDice, players, (g) => {
        const tv = g.tv();
        expect(tv.players).toEqual(g.players.map((p) => ({ id: p.id, dice: diceFor(players) })));
        expect(tv).toMatchObject({ phase: 'bid', round: 1, bid: null, reveal: null });
        expect(JSON.stringify(tv)).not.toContain('mine');
        g.players.forEach((_, i) => {
          const { mine, total } = g.pad(i);
          expect(mine).toHaveLength(diceFor(players));
          expect(mine.every((d) => d >= 1 && d <= 6)).toBe(true);
          expect(total).toBe(players * diceFor(players));
        });
      });
    }
    const rolls = (seed: number) => playGame(liarsDice, 2, () => {}, { seed }).pad(0).mine;
    expect(rolls(1)).not.toEqual(rolls(2));
  });

  it('passes the turn with each bid and refuses bids that do not raise', () => {
    playGame(liarsDice, ['Ann', 'Bob', 'Cy'], (g) => {
      const first = turn(g);
      const second = (first + 1) % 3;
      liar(g, first);
      expect(g.tv().phase).toBe('bid');

      bid(g, second, 2, 3);
      expect(g.tv().bid).toBeNull();

      bid(g, first, 2, 3);
      expect(g.tv().bid).toEqual({ qty: 2, face: 3, by: g.players[first]!.id });
      expect(turn(g)).toBe(second);
      expect(g.tv().deadline).toBe(g.now() + TURN_MS);

      for (const [qty, face] of [[2, 3], [1, 6], [2, 2], [13, 2]] as const) bid(g, second, qty, face);
      g.rawInput(second, { type: 'bid', seq: g.pad(second).seq, qty: 3, face: 1 });
      expect(g.tv().bid).toMatchObject({ qty: 2, face: 3 });

      bid(g, second, 2, 4);
      expect(g.tv().bid).toEqual({ qty: 2, face: 4, by: g.players[second]!.id });
      expect(turn(g)).toBe((second + 1) % 3);
    });
  });

  it('drops an input sent for an earlier turn', () => {
    playGame(liarsDice, 2, (g) => {
      const a = turn(g);
      const b = 1 - a;
      const stale = g.pad(a).seq;
      bid(g, a, 1, 2);
      bid(g, b, 1, 3);
      g.input(a, { type: 'liar', seq: stale });
      expect(g.tv().phase).toBe('bid');
      liar(g, a);
      expect(g.tv().phase).toBe('reveal');
    });
  });

  it('takes a die from the bidder when the bid was a lie, and the loser opens the next round', () => {
    playGame(liarsDice, ['Ann', 'Bob'], (g) => {
      const a = turn(g);
      const b = 1 - a;
      const have = onTable(g, 4);
      bid(g, a, have + 1, 4);
      liar(g, b);

      const loser = g.players[a]!.id;
      expect(g.tv().reveal).toMatchObject({
        bid: { qty: have + 1, face: 4 },
        bidder: loser,
        challenger: g.players[b]!.id,
        count: have,
        loser,
        final: false,
      });
      expect(g.tv().turn).toBeNull();
      expect(g.tv().reveal!.dice[loser]).toEqual(g.pad(a).mine);
      expect(g.fx.at(-1)).toMatchObject({ to: 'all', name: 'liar' });

      g.advance(REVEAL_MS);
      expect(g.tv()).toMatchObject({ phase: 'bid', round: 2, bid: null, reveal: null, turn: loser });
      expect(g.pad(a).mine).toHaveLength(4);
      expect(g.pad(b).mine).toHaveLength(5);
      expect(g.pad(a).total).toBe(9);
    });
  });

  it('takes a die from the challenger when the bid holds', () => {
    playGame(liarsDice, ['Ann', 'Bob'], (g) => {
      const a = turn(g);
      const b = 1 - a;
      const have = onTable(g, 5);
      expect(have).toBeGreaterThan(0);
      bid(g, a, have, 5);
      liar(g, b);
      expect(g.tv().reveal).toMatchObject({ count: have, loser: g.players[b]!.id });
      g.advance(REVEAL_MS);
      expect(g.pad(b).mine).toHaveLength(4);
      expect(g.tv().turn).toBe(g.players[b]!.id);
    });
  });

  it('raises for a player who runs out of time, and challenges when no raise is left', () => {
    playGame(liarsDice, 2, (g) => {
      const a = turn(g);
      g.advance(TURN_MS);
      expect(g.tv().bid).toEqual({ qty: 1, face: 2, by: g.players[a]!.id });
      g.advance(TURN_MS);
      expect(g.tv().bid).toEqual({ qty: 1, face: 3, by: g.players[1 - a]!.id });

      bid(g, a, 10, 6);
      g.advance(TURN_MS);
      expect(g.tv().reveal).toMatchObject({ challenger: g.players[1 - a]!.id, bidder: g.players[a]!.id });
    });
  });

  it('ends when a player is out of dice, scoring the dice each has left', () => {
    const game = playGame(liarsDice, ['Ann', 'Bob'], (g) => {
      // Whoever opens bids more dice than exist and is called on it. The loser opens again, so one player loses all five.
      for (let round = 1; round <= 5; round++) {
        const a = turn(g);
        expect(g.tv().round).toBe(round);
        bid(g, a, g.pad(a).total, 6);
        if (onTable(g, 6) === g.pad(a).total) throw new Error('seed rolled all sixes');
        liar(g, 1 - a);
        expect(g.tv().reveal!.final).toBe(round === 5);
        expect(g.scores).toBeNull();
        g.advance(REVEAL_MS);
      }
    });
    expect(Object.values(game.scores!).sort()).toEqual([0, 5]);
  });

  it('deals the round again without a player who left, keeping the turn where it was', () => {
    playGame(liarsDice, 4, (g) => {
      const first = turn(g);
      bid(g, first, 1, 2);
      const acting = turn(g);
      const gone = (acting + 1) % 4;
      g.leave(gone);
      expect(g.tv().players.map((p) => p.id)).not.toContain(g.players[gone]!.id);
      expect(g.tv()).toMatchObject({ phase: 'bid', round: 1, bid: null, turn: g.players[acting]!.id });
      expect(g.pad(acting).total).toBe(12);
    });
  });

  it('moves the turn on when the player to act leaves', () => {
    playGame(liarsDice, 3, (g) => {
      const acting = turn(g);
      g.leave(acting);
      expect(turn(g)).toBe((acting + 1) % 3);
      expect(g.tv().deadline).toBe(g.now() + TURN_MS);
    });
  });

  it('lets the next seat open when the loser leaves during the reveal', () => {
    playGame(liarsDice, 3, (g) => {
      const a = turn(g);
      bid(g, a, 12, 6);
      liar(g, (a + 1) % 3);
      g.leave(a);
      expect(g.tv().phase).toBe('reveal');
      // The reveal still shows the whole challenged table, so the announced count adds up.
      const { reveal, players } = g.tv();
      expect(players.map((p) => p.id)).toEqual(g.players.map((p) => p.id));
      expect(players.reduce((n, p) => n + countFace(reveal!.dice[p.id]!, 6), 0)).toBe(reveal!.count);
      g.advance(REVEAL_MS);
      expect(g.tv()).toMatchObject({ phase: 'bid', round: 2 });
      expect(turn(g)).toBe((a + 1) % 3);
    });
  });

  it('ends at once when only one player is left', () => {
    const game = playGame(liarsDice, 2, (g) => g.leave(0));
    expect(game.scores).toEqual({ p2: 5 });
  });
});
