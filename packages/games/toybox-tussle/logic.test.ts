import { describe, expect, it } from 'vitest';
import { avatarFor } from '@tapup/engine/avatar';
import type { Ctx } from '@tapup/engine/game-sdk';
import { AWAY_MS } from '@tapup/engine';
import { playGame } from '@tapup/engine/testing';
import { DONE_MS, DOUBLE_TAP_MS, HAND_MAX, HAND_START, STARS_TO_WIN, TOYS, TURN_MS, toyboxTussle, type ToyHand } from './logic';
import { MAPS } from './maps';
import { standing, toyboxTussleUi } from './ui';

type Input = Parameters<typeof toyboxTussle.onInput>[3];
type Tv = ReturnType<typeof toyboxTussle.tvView>;
type Pad = ReturnType<typeof toyboxTussle.padView>;
/** The two toy boxes of the mat for two. */
const HOME = MAPS[2]!.homes as [number, number];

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
  it('gives everyone a toy box of their own and a hand, one toy short for the player who opens', () => {
    for (const players of [2, 3, 4]) {
      play(players, (g) => {
        const dealt = g.players.map((_, i) => HAND_START + (i === 0 ? 0 : 1));
        expect(g.tv().sides).toEqual(g.players.map((p) => p.id));
        expect(g.players.map((_, i) => hand(g, i).length)).toEqual(dealt);
        expect(g.players.map((_, i) => scene(g, i).side)).toEqual(g.players.map((_, i) => i));
        expect(g.tv().turn).toBe('p1');
        expect(g.pad(1)).toMatchObject({ use: [], scene: { held: null } });
      });
    }
  });

  it('plays on mats that treat every player alike', () => {
    for (const players of [2, 3, 4]) {
      const { nodes, homes, patches, neighbours, steps } = MAPS[players]!;
      expect(homes).toHaveLength(players);
      // What a player sees from their toy box: how far every spot, patch and rival is, whoever they are.
      const seen = homes.map((home, side) => ({
        spots: nodes.map((_, n) => `${steps[home]![n]} away, ${neighbours[n]!.length} paths`).sort(),
        patches: patches.map(({ corners, stars }) => `${corners.map((n) => steps[home]![n]).sort()}: ${stars}`).sort(),
        rivals: homes.map((_, k) => steps[home]![homes[(side + k) % players]!]),
      }));
      for (const other of seen) expect(other).toEqual(seen[0]);
      // Nobody is stormed before they have had a turn or two to answer.
      expect(Math.min(...seen[0]!.rivals.slice(1).map(Number))).toBe(4);
    }
  });

  it('keeps hands off the TV', () => {
    play(2, (g) => {
      expect(JSON.stringify(g.tv())).not.toContain(JSON.stringify(scene(g, 0).cards));
      expect(g.tv().hands).toEqual({ p1: HAND_START, p2: HAND_START + 1 });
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
      expect(g.tv().spots[3]).toEqual({ side: 0, toy });
      expect(hand(g, 0)).toHaveLength(HAND_START - 1);
      expect(g.tv().turn).toBe('p2');
    });
  });

  it('ignores the player who is waiting, and a tap meant for a turn that is over', () => {
    play(2, (g) => {
      tap(g, 1);
      swipe(g, 1, 'right');
      expect(hand(g, 1)).toHaveLength(HAND_START + 1);
      expect(g.tv().turn).toBe('p1');
      const old = g.pad(0).turn;
      g.advance(TURN_MS * 2);
      expect(g.tv().turn).toBe('p1');
      const before = g.tv();
      tap(g, 0, old);
      expect(g.tv()).toEqual(before);
    });
  });

  it('tells the results that sharing first place is a draw', () => {
    expect(toyboxTussle.draws).toBe(true);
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

  it('goes round the mat clockwise', () => {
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

  it('passes the turn on when a Tabby player cannot go again', () => {
    // Random play almost never reaches this, so the state is set up by hand.
    const ctx: Ctx = { now: () => 0, rng: () => 0, setTimer: () => 0, clearTimer: () => {}, connected: () => true, fx: () => {}, end: () => {} };
    const roster = ['p1', 'p2', 'p3', 'p4'].map((id) => ({ id, name: id, avatar: avatarFor(0), color: '#fff', glyph: '●', connected: true }));
    const s = toyboxTussle.init(ctx, roster);
    // p1's last toy is a Tabby and their bag is empty.
    s.table.bags[0] = [];
    s.table.hands = { p1: [3], p2: [4], p3: [4], p4: [4] };
    s.table.aim = { toy: 3, node: 3 };
    toyboxTussle.onInput(s, ctx, 'p1', { control: 'drop', value: true, at: 0, turn: s.turn });
    expect(toyboxTussle.tvView(s).spots[3]).toEqual({ side: 0, toy: 3 });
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
      while (g.tv().spots[1]?.side !== 0 || g.tv().spots[3]?.side !== 0) {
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
          const next = march.find((n) => n === HOME[1] || g.tv().spots[n]?.side !== 0)!;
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
        // Every target touches the toy box or a toy of the player's that is linked to it.
        for (const _ of scene(g, me).cards) {
          expect(g.tv().open).not.toContain(HOME[scene(g, me).side]);
          swipe(g, me, 'right');
        }
        step(g, (_t, node) => node !== HOME[0] && node !== HOME[1]);
      }
    });
  });

  it('always ends: on stars, or when everyone runs out of moves', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const game = play(seed % 3 + 2, (g) => {
        const { homes } = MAPS[g.players.length]!;
        for (let i = 0; i < 400 && g.tv().phase === 'play'; i++) step(g, (_t, node) => !homes.includes(node));
        expect(g.tv().phase).toBe('done');
        expect(['stars', 'stuck']).toContain(g.tv().ending);
        g.advance(DONE_MS);
      }, seed);
      expect(game.scores).not.toBeNull();
    }
  });

  it('never counts more gems than it takes to win', () => {
    let over = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const game = play(seed % 3 + 2, (g) => {
        const { homes } = MAPS[g.players.length]!;
        for (let i = 0; i < 400 && g.tv().phase === 'play'; i++) {
          const before = Math.max(...g.tv().stars);
          step(g, (_t, node) => !homes.includes(node));
          // A patch worth more than the gems still missing is what used to push the count past the goal.
          const { last } = g.tv();
          if (before + (last?.stars ?? 0) > STARS_TO_WIN) over++;
        }
        expect(Math.max(...g.tv().stars)).toBeLessThanOrEqual(STARS_TO_WIN);
        g.advance(DONE_MS);
      }, seed);
      expect(Math.max(...Object.values(game.scores!))).toBeLessThanOrEqual(STARS_TO_WIN);
    }
    expect(over).toBeGreaterThan(0);
  });

  it('stands the winner on the mat where their last toy landed, whichever way they won', () => {
    // On gems.
    play(['Ann', 'Bob'], (g) => {
      const { homes } = MAPS[2]!;
      for (let i = 0; i < 400 && g.tv().phase === 'play'; i++) step(g, (_t, node) => !homes.includes(node));
      const { ending, last } = g.tv();
      expect(ending).toBe('stars');
      expect(standing(g.tv())).toEqual({ by: last!.by, node: last!.node, held: null });
    }, 2);
    // By storming a toy box: the toy that got there is still in their hands.
    play(['Ann', 'Bob'], (g) => {
      const march = [3, 6, 9, HOME[1]];
      let toy = 0;
      while (g.tv().phase === 'play') {
        if (turn(g) === 0) toy = step(g, (_t, node) => node === march.find((n) => n === HOME[1] || g.tv().spots[n]?.side !== 0))?.toy ?? toy;
        else draw(g);
      }
      expect(standing(g.tv())).toEqual({ by: 'p1', node: HOME[1], held: toy });
    });
    // Nobody stands on the mat of a game that ended any other way.
    play(['Ann', 'Bob'], (g) => {
      g.leave(1);
      expect(g.tv().ending).toBe('left');
      expect(standing(g.tv())).toBeNull();
    });
  });

  it('lets a player storm the toy box of any rival', () => {
    for (const rival of [1, 2, 3]) {
      play(4, (g) => {
        const { homes, steps } = MAPS[4]!;
        const goal = homes[rival]!;
        while (g.tv().phase === 'play') {
          // Straight for that toy box, past the others.
          const held = (n: number) => g.tv().spots[n]?.side === 0;
          if (turn(g) === 0) step(g, (_t, node) => node === goal || (!homes.includes(node) && steps[goal]![node]! < Math.min(4, ...g.tv().spots.map((_, n) => (held(n) ? steps[goal]![n]! : 4)))));
          else g.advance(TURN_MS);
        }
        expect(g.tv()).toMatchObject({ winner: 0, ending: 'box', last: { by: 'p1', node: goal } });
      }, rival);
    }
  });

  it('clears the toys of a player who leaves, closes their toy box and plays on', () => {
    play(3, (g) => {
      const { homes, neighbours } = MAPS[3]!;
      tap(g, 0);
      while (g.tv().turn === 'p1') g.advance(TURN_MS);
      expect(g.tv().spots.some((top) => top?.side === 0)).toBe(true);
      g.leave(0);
      expect(g.tv().sides).toEqual([null, 'p2', 'p3']);
      expect(g.tv().spots.some((top) => top?.side === 0)).toBe(false);
      // The turns skip them, and nobody can walk into the empty toy box.
      for (let i = 0; i < 60 && g.tv().phase === 'play'; i++) {
        expect(g.tv().turn).not.toBe('p1');
        expect(g.tv().open).not.toContain(homes[0]);
        step(g, (_t, node) => neighbours[homes[0]!]!.includes(node));
      }
      if (g.tv().phase === 'play') {
        g.leave(1);
        expect(g.tv()).toMatchObject({ phase: 'done', winner: 2, ending: 'left' });
      }
    });
  });

  it('takes the aim off the toy box of a player who leaves', () => {
    const { homes } = MAPS[4]!;
    let closed = 0;
    for (let seed = 1; seed <= 40; seed++) {
      play(4, (g) => {
        while (g.tv().phase === 'play' && !homes.includes(g.tv().cursor!)) step(g, (_t, node) => !homes.includes(node));
        if (g.tv().phase !== 'play') return;
        const mover = turn(g);
        const goal = g.tv().cursor!;
        g.leave(homes.indexOf(goal));
        expect(g.tv().cursor).not.toBe(goal);
        tap(g, mover);
        expect(g.tv().ending).not.toBe('box');
        closed++;
      }, seed);
    }
    expect(closed).toBeGreaterThan(0);
  });

  it('ranks a player who left in the lead below whoever is ahead once nobody can move', () => {
    const { homes, steps } = MAPS[3]!;
    const game = play(3, (g) => {
      while (g.tv().stars[0] === 0) {
        if (turn(g) === 0) step(g, (_t, node) => steps[homes[0]!]![node] === 1 && !g.tv().spots[node]);
        else draw(g);
      }
      g.leave(0);
      // Nobody drops a toy again: hands fill up, then every turn runs out.
      while (g.tv().phase === 'play') g.advance(TURN_MS);
      expect(g.tv()).toMatchObject({ winner: null, ending: 'stuck' });
      g.advance(DONE_MS);
    });
    expect(game.left!.p1).toBeGreaterThan(0);
    expect(game.scores).toEqual({ p2: STARS_TO_WIN, p3: STARS_TO_WIN });
  });

  it('moves on when the player whose turn it is leaves', () => {
    play(4, (g) => {
      g.leave(0);
      expect(g.tv().turn).toBe('p2');
      g.leave(1);
      g.leave(3);
      expect(g.tv()).toMatchObject({ phase: 'done', winner: 2, ending: 'left' });
    });
  });

  it('ranks a player who left with the stars they had, below the player who won by it', () => {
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

describe('Toybox Tussle with a phone that is gone', () => {
  it('plays the turn of a player whose phone is gone the way one that ran out is, until they are back', () => {
    play(2, (g) => {
      const gone = turn(g);
      g.connection(gone, false);
      g.advance(AWAY_MS);
      expect(turn(g)).toBe(1 - gone);
      expect(g.tv().last).toMatchObject({ by: g.players[gone]!.id });
      // Their next turn is not waited for either.
      // A Tabby would move again.
      const slow = (toy: number) => toy !== 3;
      step(g, slow);
      expect(turn(g)).toBe(1 - gone);
      g.connection(gone, true);
      step(g, slow);
      expect(turn(g)).toBe(gone);
      g.advance(TURN_MS - 1);
      expect(turn(g)).toBe(gone);
    });
  });
});
