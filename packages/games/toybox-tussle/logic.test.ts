import { describe, expect, it } from 'vitest';
import { avatarFor } from '@tapup/engine/avatar';
import type { Ctx } from '@tapup/engine/game-sdk';
import { playGame } from '@tapup/engine/testing';
import { DONE_MS, DOUBLE_TAP_MS, HAND_MAX, HAND_START, HOME, STARS_TO_WIN, TOYS, TURN_MS, toyboxTussle, type ToyHand } from './logic';
import { toyboxTussleUi } from './ui';

type Input = Parameters<typeof toyboxTussle.onInput>[3];
type Tv = ReturnType<typeof toyboxTussle.tvView>;
type Pad = ReturnType<typeof toyboxTussle.padView>;
type Game = Parameters<Parameters<typeof playGame<unknown, Input, Tv, Pad>>[2]>[0];

const play = (players: number | string[], script: (g: Game) => void, seed = 1) => playGame(toyboxTussle, players, script, { seed });

/** Index of the player whose turn it is. */
const turn = (g: Game) => g.players.findIndex((p) => p.id === g.tv().turn);
const scene = (g: Game, player: number) => g.pad(player).scene as ToyHand;
/** The toys in a hand, weakest first. */
const hand = (g: Game, player: number) => scene(g, player).cards.flatMap(({ card, copies }) => (card === 'bag' ? [] : Array<number>(copies).fill(card)));

const swipe = (g: Game, player: number, dir: 'left' | 'right' | 'up' | 'down', turn = g.pad(player).turn) => g.input(player, { control: 'aim', value: dir, at: g.now(), turn });
const tap = (g: Game, player: number, turn = g.pad(player).turn) => g.input(player, { control: 'drop', value: true, at: g.now(), turn });

/** Swipes the mover to the first card that `want` takes; false when they hold none. */
function holding(g: Game, want: (card: number | 'bag') => boolean): boolean {
  const i = turn(g);
  for (const _ of scene(g, i).cards) {
    if (want(g.tv().held!)) return true;
    swipe(g, i, 'right');
  }
  return false;
}
function draw(g: Game) {
  if (holding(g, (card) => card === 'bag')) tap(g, turn(g));
  else g.advance(TURN_MS);
}

/** Drops the first toy on the first spot `want` takes, else draws. Returns what was dropped. */
function step(g: Game, want: (toy: number, node: number) => boolean = () => true) {
  const player = turn(g);
  // Past the pause after a Tabby.
  g.advance(DOUBLE_TAP_MS);
  if (!holding(g, (card) => card !== 'bag' && g.tv().open.some((node) => want(card, node)))) {
    draw(g);
    return null;
  }
  const toy = g.tv().held as number;
  while (!want(toy, g.tv().cursor!)) swipe(g, player, 'down');
  const node = g.tv().cursor!;
  tap(g, player);
  return { player, toy, node };
}

describe('Toybox Tussle', () => {
  it('splits the room into two teams and deals each player a hand', () => {
    play(5, (g) => {
      expect(g.tv().teams).toEqual([['p1', 'p3', 'p5'], ['p2', 'p4']]);
      for (let i = 0; i < 5; i++) expect(hand(g, i)).toHaveLength(HAND_START);
      const copies = TOYS.reduce((n, toy) => n + toy.copies, 0);
      expect(g.tv().bags).toEqual([copies - 3 * HAND_START, copies - 2 * HAND_START]);
      expect(g.tv().turn).toBe('p1');
      expect(g.pad(1)).toMatchObject({ use: [], scene: { held: null } });
    });
  });

  it('keeps hands off the TV', () => {
    play(2, (g) => {
      expect(JSON.stringify(g.tv())).not.toContain(JSON.stringify(scene(g, 0).cards));
      expect(g.tv().hands).toEqual({ p1: HAND_START, p2: HAND_START });
    });
  });

  it('shows the room the card the mover holds, where it points and where else it may go', () => {
    play(2, (g) => {
      // It opens on a playable toy, aimed at the spot closest to the other toy box.
      const { cards } = scene(g, 0);
      expect(g.tv()).toMatchObject({ held: cards[0]!.card, cursor: 3 });
      expect(new Set(g.tv().open)).toEqual(new Set([1, 2, 3]));
      expect(scene(g, 0)).toMatchObject({ held: cards[0]!.card, node: 3, spot: { at: 2, of: 3, box: false, top: null } });

      // Up and down go through the spots the way the TV shows them, and around.
      const spots = [1, 2, 3].map(() => (swipe(g, 0, 'down'), g.tv().cursor));
      expect(spots).toEqual([2, 1, 3]);
      swipe(g, 0, 'up');
      expect(g.tv().cursor).toBe(1);

      // Sideways goes through the cards, with the bag last and nowhere to point.
      swipe(g, 0, 'left');
      expect(g.tv()).toMatchObject({ held: 'bag', cursor: null, open: [] });
      swipe(g, 0, 'up');
      expect(g.tv().held).toBe('bag');
      swipe(g, 0, 'right');
      expect(g.tv()).toMatchObject({ held: cards[0]!.card, cursor: 3 });
    });
  });

  it('turns the card and its spot on the phone just as the server will', () => {
    play(3, (g) => {
      for (let n = 0; n < 12 && g.tv().phase === 'play'; n++) {
        const player = turn(g);
        for (const dir of [...scene(g, player).cards.flatMap(() => ['down', 'down', 'up', 'right'] as const), 'left'] as const) {
          const told = g.pad(player);
          swipe(g, player, dir);
          const { note, scene, ahead } = toyboxTussleUi.ahead!(told, 'aim', dir);
          expect(g.pad(player)).toMatchObject({ note, scene, ahead });
        }
        step(g);
      }
    });
  });

  it('drops the held toy next to its own toy box and passes the turn', () => {
    play(2, (g) => {
      const toy = g.tv().held;
      tap(g, 0);
      expect(g.tv().spots[3]).toEqual({ team: 0, toy });
      expect(hand(g, 0)).toHaveLength(HAND_START - 1);
      expect(g.tv().turn).toBe('p2');
    });
  });

  it('ignores the player who is waiting, and a tap meant for a turn that is over', () => {
    play(2, (g) => {
      tap(g, 1);
      swipe(g, 1, 'right');
      expect(hand(g, 1)).toHaveLength(HAND_START);
      expect(g.tv().turn).toBe('p1');
      const old = g.pad(0).turn;
      g.advance(TURN_MS * 2);
      expect(g.tv().turn).toBe('p1');
      const before = g.tv();
      tap(g, 0, old);
      expect(g.tv()).toEqual(before);
    });
  });

  it('draws two toys, up to a full hand, and passes the turn', () => {
    play(2, (g) => {
      draw(g);
      expect(hand(g, 0)).toHaveLength(HAND_START + 2);
      expect(hand(g, 0)).toHaveLength(HAND_MAX);
      expect(g.tv().turn).toBe('p2');
      draw(g);
      // With a full hand the bag is not among the cards.
      expect(scene(g, 0).cards.map(({ card }) => card)).not.toContain('bag');
    });
  });

  it('draws for a player whose time runs out', () => {
    play(2, (g) => {
      g.advance(TURN_MS);
      expect(hand(g, 0)).toHaveLength(HAND_START + 2);
      expect(g.tv().last).toEqual({ by: 'p1', kind: 'draw' });
      expect(g.tv().turn).toBe('p2');
    });
  });

  it('rotates through teammates', () => {
    play(4, (g) => {
      const order: string[] = [];
      for (let i = 0; i < 6; i++) {
        order.push(g.tv().turn!);
        g.advance(TURN_MS);
      }
      expect(order).toEqual(['p1', 'p2', 'p3', 'p4', 'p1', 'p2']);
    });
  });

  it('covers only weaker toys, except the sneaky Chick', () => {
    // Search seeds for a game where each rule shows up, so the test does not depend on one shuffle.
    let sawCover = false;
    let sawSneak = false;
    for (let seed = 1; seed <= 30 && !(sawCover && sawSneak); seed++) {
      play(2, (g) => {
        for (let i = 0; i < 80 && g.tv().phase === 'play'; i++) {
          const before = structuredClone(g.tv().spots);
          const done = step(g, (_toy, node) => node !== HOME[0] && node !== HOME[1]);
          if (!done) continue;
          const under = before[done.node];
          if (!under) continue;
          if (done.toy === 1) {
            expect(under.toy).toBeGreaterThan(1);
            sawSneak = true;
          } else {
            expect(under.toy).toBeLessThan(done.toy);
            sawCover = true;
          }
        }
      }, seed);
    }
    expect(sawCover && sawSneak).toBe(true);
  });

  it('gives the Tabby another turn and the Jelly a fresh toy', () => {
    let sawTabby = false;
    let sawJelly = false;
    for (let seed = 1; seed <= 30 && !(sawTabby && sawJelly); seed++) {
      play(2, (g) => {
        for (let i = 0; i < 12; i++) {
          const before = hand(g, turn(g)).length;
          const done = step(g, (toy, node) => (toy === 2 || toy === 3) && node !== HOME[0] && node !== HOME[1]);
          if (done?.toy === 3 && g.tv().phase === 'play') {
            expect(turn(g)).toBe(done.player);
            sawTabby = true;
          }
          if (done?.toy === 2) {
            expect(hand(g, done.player)).toHaveLength(before);
            sawJelly = true;
          }
        }
      }, seed);
    }
    expect(sawTabby && sawJelly).toBe(true);
  });

  it('passes to the other team, not a teammate, when a Tabby player cannot go again', () => {
    // Random play almost never reaches this, so the state is set up by hand.
    const ctx: Ctx = { now: () => 0, rng: () => 0, setTimer: () => 0, clearTimer: () => {}, connected: () => true, fx: () => {}, end: () => {} };
    const roster = ['p1', 'p2', 'p3', 'p4'].map((id) => ({ id, name: id, avatar: avatarFor(0), color: '#fff', glyph: '●', connected: true }));
    const s = toyboxTussle.init(ctx, roster);
    // p1's last toy is a Tabby and Red Box's bag is empty; teammate p3 still holds a toy.
    s.table.bags[0] = [];
    s.table.hands = { p1: [3], p2: [4], p3: [4], p4: [4] };
    s.table.aim = { toy: 3, node: 3 };
    toyboxTussle.onInput(s, ctx, 'p1', { control: 'drop', value: true, at: 0, turn: s.turn });
    expect(toyboxTussle.tvView(s).spots[3]).toEqual({ team: 0, toy: 3 });
    expect(toyboxTussle.tvView(s).turn).toBe('p2');
  });

  it('takes a hurried second tap after a Tabby for a double tap', () => {
    let saw = false;
    for (let seed = 1; seed <= 30 && !saw; seed++) {
      play(2, (g) => {
        if (step(g, (toy) => toy === 3)?.toy !== 3) return;
        saw = true;
        expect(g.tv().turn).toBe('p1');
        const placed = () => g.tv().spots.filter(Boolean).length;
        g.advance(DOUBLE_TAP_MS - 1);
        tap(g, 0);
        expect(placed()).toBe(1);
        g.advance(1);
        tap(g, 0);
        expect(placed()).toBe(2);
      }, seed);
    }
    expect(saw).toBe(true);
  });

  it('awards a patch of the mat once all its corners are held', () => {
    play(2, (g) => {
      // Patch 0 is the toy box, node 1 and node 3.
      while (g.tv().spots[1]?.team !== 0 || g.tv().spots[3]?.team !== 0) {
        if (turn(g) === 0) step(g, (_t, node) => (node === 1 || node === 3) && !g.tv().spots[node]);
        else draw(g);
      }
      expect(g.tv().patches[0]).toBe(0);
      expect(g.tv().stars).toEqual([1, 0]);
      expect(g.tv().last?.stars).toBe(1);
    });
  });

  it('wins at once by reaching the other toy box', () => {
    const game = play(['Ann', 'Bob'], (g) => {
      // Ann marches down the middle; Bob only draws or lets his turn run out.
      const march = [3, 6, 9, HOME[1]];
      while (g.tv().phase === 'play') {
        if (turn(g) === 0) {
          const next = march.find((n) => n === HOME[1] || g.tv().spots[n]?.team !== 0)!;
          step(g, (_t, node) => node === next);
        } else draw(g);
      }
      expect(g.tv().winner).toBe(0);
      expect(g.tv().ending).toBe('box');
      g.advance(DONE_MS);
    });
    expect(game.scores!.p1).toBeGreaterThanOrEqual(STARS_TO_WIN);
    expect(game.scores!.p1).toBeGreaterThan(game.scores!.p2!);
  });

  it('cuts off toys that lose their link to the toy box', () => {
    play(2, (g) => {
      for (let i = 0; i < 200 && g.tv().phase === 'play'; i++) {
        const me = turn(g);
        // Every target touches the toy box or a toy of the team that is linked to it.
        for (const _ of scene(g, me).cards) {
          expect(g.tv().open).not.toContain(HOME[scene(g, me).team]);
          swipe(g, me, 'right');
        }
        step(g, (_t, node) => node !== HOME[0] && node !== HOME[1]);
      }
    });
  });

  it('always ends: on stars, or when both teams run out of moves', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const game = play(seed % 7 + 2, (g) => {
        for (let i = 0; i < 400 && g.tv().phase === 'play'; i++) step(g, (_t, node) => node !== HOME[0] && node !== HOME[1]);
        expect(g.tv().phase).toBe('done');
        expect(['stars', 'stuck']).toContain(g.tv().ending);
        g.advance(DONE_MS);
      }, seed);
      expect(game.scores).not.toBeNull();
    }
  });

  it('survives players leaving: their toys return to the bag and the turn moves on', () => {
    play(4, (g) => {
      const bag = g.tv().bags[0];
      g.leave(0);
      expect(g.tv().teams[0]).toEqual(['p3']);
      expect(g.tv().bags[0]).toBe(bag + HAND_START);
      expect(g.tv().turn).toBe('p3');
      g.leave(2);
      expect(g.tv().phase).toBe('done');
      expect(g.tv().winner).toBe(1);
      expect(g.tv().ending).toBe('left');
    });
  });

  it('ranks a player who left with the stars their team had, below the team that won by it', () => {
    const game = play(2, (g) => {
      while (g.tv().stars[0] === 0) {
        if (turn(g) === 0) step(g, (_t, node) => (node === 1 || node === 3) && !g.tv().spots[node]);
        else draw(g);
      }
      g.leave(0);
      g.advance(DONE_MS);
    });
    expect(game.left).toEqual({ p1: 1 });
    expect(game.scores).toEqual({ p2: STARS_TO_WIN });
  });
});
