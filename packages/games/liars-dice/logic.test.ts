import { describe, expect, it } from 'vitest';
import { AWAY_MS } from '@tapup/engine';
import { playGame } from '@tapup/engine/testing';
import type { ControlInput } from '@tapup/engine';
import { liarsDiceUi } from './ui';
import { REVEAL_MS, TURN_MS, countFace, diceFor, liarsDice, lowestRaise, raises, secondsLeft, turnDial } from './logic';

type TvView = ReturnType<typeof liarsDice.tvView>;
type PadView = ReturnType<typeof liarsDice.padView>;
type Input = Parameters<typeof liarsDice.onInput>[3];
type Game = Parameters<Parameters<typeof playGame<unknown, Input, TvView, PadView>>[2]>[0];

/** Whose turn it is, as a player index. */
const turn = (g: Game) => g.players.findIndex((p) => p.id === g.tv().turn);
const send = (g: Game, player: number, control: string, value: ControlInput['value'] = true, turn = g.pad(player).turn) =>
  g.input(player, { control, value, at: g.now(), turn });
const liar = (g: Game, player: number) => send(g, player, 'liar');
/** What the phone shows as big: a bid, or the count. */
const shown = (g: Game, player: number) => {
  const { big, die } = g.pad(player);
  return { qty: parseInt(big!), face: die! };
};
const mine = (g: Game, player: number) => g.pad(player).hand!.map(({ face }) => face);
/** Swipes the dial to a bid and taps. */
function bid(g: Game, player: number, qty: number, face: number) {
  while (shown(g, player).qty < qty) send(g, player, 'dial', 'up');
  for (let i = 0; i < 5 && shown(g, player).face !== face; i++) send(g, player, 'dial', shown(g, player).face < face ? 'right' : 'left');
  expect(shown(g, player)).toEqual({ qty, face });
  send(g, player, 'bid');
}
const total = (g: Game) => g.tv().players.reduce((n, p) => n + p.dice, 0);
/** How many dice on the table count toward `face`, read from every phone. */
const onTable = (g: Game, face: number) => g.players.reduce((n, _, i) => n + countFace(mine(g, i), face), 0);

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
        expect(JSON.stringify(tv)).not.toContain('hand');
        g.players.forEach((_, i) => {
          expect(mine(g, i)).toHaveLength(diceFor(players));
          expect(mine(g, i).every((d) => d >= 1 && d <= 6)).toBe(true);
        });
      });
    }
    const rolls = (seed: number) => playGame(liarsDice, 2, () => {}, { seed }).pad(0).hand;
    expect(rolls(1)).not.toEqual(rolls(2));
  });

  it('turns the dial only to bids that raise and that the table has dice for', () => {
    const over = { qty: 2, face: 4 };
    expect(turnDial({ qty: 2, face: 5 }, 'right', over, 10)).toEqual({ qty: 2, face: 6 });
    expect(turnDial({ qty: 2, face: 6 }, 'right', over, 10)).toEqual({ qty: 2, face: 6 });
    expect(turnDial({ qty: 2, face: 5 }, 'left', over, 10)).toEqual({ qty: 2, face: 5 });
    expect(turnDial({ qty: 2, face: 5 }, 'up', over, 10)).toEqual({ qty: 3, face: 5 });
    expect(turnDial({ qty: 3, face: 2 }, 'left', over, 10)).toEqual({ qty: 3, face: 2 });
    // Two twos would not beat two fours: the way down lands on the lowest face that does.
    expect(turnDial({ qty: 3, face: 2 }, 'down', over, 10)).toEqual({ qty: 2, face: 5 });
    expect(turnDial({ qty: 2, face: 5 }, 'down', over, 10)).toEqual({ qty: 2, face: 5 });
    expect(turnDial({ qty: 10, face: 3 }, 'up', over, 10)).toEqual({ qty: 10, face: 3 });
  });

  it('turns the dial on the phone just as the server will', () => {
    playGame(liarsDice, 2, (g) => {
      for (const setup of [[], ['bid']]) {
        for (const control of setup) send(g, turn(g), control);
        const player = turn(g);
        for (const dir of ['up', 'right', 'right', 'up', 'left', 'down', 'down', 'down', 'down', 'left', 'up'] as const) {
          const told = g.pad(player);
          send(g, player, 'dial', dir);
          const { big, die } = liarsDiceUi.ahead!(told, 'dial', dir);
          expect({ big, die }).toEqual({ big: g.pad(player).big, die: g.pad(player).die });
        }
      }
    });
  });

  it('passes the turn with each bid, and hears only the player whose turn it is', () => {
    playGame(liarsDice, ['Ann', 'Bob', 'Cy'], (g) => {
      const first = turn(g);
      const second = (first + 1) % 3;
      // There is no bid to call yet.
      liar(g, first);
      expect(g.tv().phase).toBe('bid');
      send(g, second, 'bid');
      expect(g.tv().bid).toBeNull();

      bid(g, first, 2, 3);
      expect(g.tv().bid).toEqual({ qty: 2, face: 3, by: g.players[first]!.id });
      expect(turn(g)).toBe(second);
      expect(g.tv().deadline).toBe(g.now() + TURN_MS);

      // The dial starts on the lowest raise.
      send(g, second, 'bid');
      expect(g.tv().bid).toEqual({ qty: 2, face: 4, by: g.players[second]!.id });
      expect(turn(g)).toBe((second + 1) % 3);
    });
  });

  it('drops an input sent for an earlier turn', () => {
    playGame(liarsDice, 2, (g) => {
      const a = turn(g);
      const b = 1 - a;
      const stale = g.pad(a).turn;
      bid(g, a, 1, 2);
      bid(g, b, 1, 3);
      send(g, a, 'liar', true, stale);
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
      expect(g.tv().reveal!.dice[loser]).toEqual(mine(g, a));
      expect(g.fx.at(-1)).toMatchObject({ to: 'all', name: 'liar' });

      g.advance(REVEAL_MS);
      expect(g.tv()).toMatchObject({ phase: 'bid', round: 2, bid: null, reveal: null, turn: loser });
      expect(mine(g, a)).toHaveLength(4);
      expect(mine(g, b)).toHaveLength(5);
      expect(total(g)).toBe(9);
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
      expect(mine(g, b)).toHaveLength(4);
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
        bid(g, a, total(g), 6);
        if (onTable(g, 6) === total(g)) throw new Error('seed rolled all sixes');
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
      expect(total(g)).toBe(12);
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

  it('never ranks a player who left above the ones still in, whatever dice they left with', () => {
    let loser = '';
    const game = playGame(liarsDice, 3, (g) => {
      const a = turn(g);
      loser = g.players[a]!.id;
      bid(g, a, 12, 6);
      liar(g, (a + 1) % 3);
      g.advance(REVEAL_MS);
      g.leave((a + 1) % 3);
      g.leave((a + 2) % 3);
    });
    // Both left with every die they were dealt, the one who stayed is a die down.
    expect(Object.values(game.left!)).toEqual([0, 0]);
    expect(game.scores).toEqual({ [loser]: diceFor(3) - 1 });
  });

  it('ends at once when only one player is left', () => {
    const game = playGame(liarsDice, 2, (g) => g.leave(0));
    expect(game.scores).toEqual({ p2: 5 });
  });
});

describe('the turn countdown on the TV', () => {
  it('never reads more than the turn is long, when the TV clock runs behind the server', () => {
    expect(secondsLeft(TURN_MS + 400, 0)).toBe(TURN_MS / 1000);
  });
  it('counts whole seconds down to zero and stops there', () => {
    expect(secondsLeft(TURN_MS, 0)).toBe(30);
    expect(secondsLeft(TURN_MS, 1)).toBe(30);
    expect(secondsLeft(TURN_MS, 1_000)).toBe(29);
    expect(secondsLeft(TURN_MS, TURN_MS + 5_000)).toBe(0);
  });
});

describe('a phone that is gone', () => {
  it('passes the turn over a player whose phone is gone: no bid is made for them and they keep their dice', () => {
    playGame(liarsDice, 3, (g: Game) => {
      const first = turn(g);
      const gone = (first + 1) % 3;
      const last = (first + 2) % 3;
      const id = g.players[gone]!.id;
      g.connection(gone, false);
      g.advance(AWAY_MS);
      bid(g, first, 1, 2);
      expect(turn(g)).toBe(last);
      bid(g, last, 1, 3);
      expect(turn(g)).toBe(first);
      expect(g.tv().bid).toMatchObject({ by: g.players[last]!.id });

      g.connection(gone, true);
      bid(g, first, 1, 4);
      expect(turn(g)).toBe(gone);
      bid(g, gone, 1, 5);
      expect(g.tv().bid).toMatchObject({ by: id });
      expect(g.tv().players.find((p) => p.id === id)!.dice).toBe(diceFor(3));
    });
  });

  it('moves on from a player whose phone goes in their turn, with the same dice when they were to open', () => {
    playGame(liarsDice, 3, (g: Game) => {
      const gone = turn(g);
      const hands = [0, 1, 2].map((i) => mine(g, i));
      g.connection(gone, false);
      g.advance(AWAY_MS);
      expect(turn(g)).toBe((gone + 1) % 3);
      expect(g.tv()).toMatchObject({ round: 1, bid: null });
      expect([0, 1, 2].map((i) => mine(g, i))).toEqual(hands);
      bid(g, turn(g), 1, 2);
      expect(turn(g)).toBe((gone + 2) % 3);
    });
  });

  it('does not hand the turn back to whoever made the bid that stands', () => {
    playGame(liarsDice, 3, (g: Game) => {
      const first = turn(g);
      const second = (first + 1) % 3;
      const last = (first + 2) % 3;
      g.connection(second, false);
      g.advance(AWAY_MS);
      bid(g, first, 1, 2);
      expect(turn(g)).toBe(last);
      // The player passed over is back, and the one in turn goes: the bidder is next in line.
      g.connection(second, true);
      g.connection(last, false);
      g.advance(AWAY_MS);
      expect(turn(g)).toBe(last);
      g.advance(TURN_MS);
      expect(turn(g)).toBe(first);
      expect(g.tv().bid).toMatchObject({ by: g.players[last]!.id });
    });
  });

  it('waits for a phone that is gone when only one player is here to bid', () => {
    playGame(liarsDice, 2, (g: Game) => {
      const first = turn(g);
      g.connection(1 - first, false);
      g.advance(AWAY_MS);
      bid(g, first, 1, 2);
      expect(turn(g)).toBe(1 - first);
      g.advance(TURN_MS);
      expect(turn(g)).toBe(first);
      expect(g.tv().bid).toMatchObject({ qty: 1, face: 3 });
    });
  });
});
