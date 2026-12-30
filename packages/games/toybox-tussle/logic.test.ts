import { describe, expect, it } from 'vitest';
import { avatarFor } from '@tapup/engine/avatar';
import type { Ctx } from '@tapup/engine/game-sdk';
import { playGame, type Played } from '@tapup/engine/testing';
import { DONE_MS, HAND_MAX, HAND_START, HOME, STARS_TO_WIN, TOYS, TURN_MS, toyboxTussle } from './logic';

type Game = Parameters<Parameters<typeof playGame<unknown, Input, Tv, Pad>>[2]>[0];
type Input = { place: { toy: number; node: number } } | { draw: true } | { cursor: 'bag' | { toy: number; node: number | null } };
type Tv = ReturnType<typeof toyboxTussle.tvView>;
type Pad = ReturnType<typeof toyboxTussle.padView>;

const play = (players: number | string[], script: (g: Played<Input, Tv, Pad>) => void, seed = 1) =>
  playGame(toyboxTussle, players, script as (g: Game) => void, { seed }) as unknown as Played<Input, Tv, Pad>;

/** Index of the player whose turn it is. */
const turn = (g: Played<Input, Tv, Pad>) => g.players.findIndex((p) => p.id === g.tv().turn);

/** Plays the first legal drop of the current player that satisfies `want`, else draws. Returns what was dropped. */
function step(g: Played<Input, Tv, Pad>, want: (toy: number, node: number) => boolean = () => true) {
  const i = turn(g);
  const pad = g.pad(i);
  for (const [h, toy] of pad.hand.entries()) {
    const node = pad.targets[h]!.find((n) => want(toy, n));
    if (node !== undefined) {
      g.input(i, { place: { toy, node } });
      return { player: i, toy, node };
    }
  }
  if (pad.canDraw) g.input(i, { draw: true });
  else g.advance(TURN_MS);
  return null;
}

describe('Toybox Tussle', () => {
  it('splits the room into two teams and deals each player a hand', () => {
    play(5, (g) => {
      expect(g.tv().teams).toEqual([['p1', 'p3', 'p5'], ['p2', 'p4']]);
      for (let i = 0; i < 5; i++) expect(g.pad(i).hand).toHaveLength(HAND_START);
      const copies = TOYS.reduce((n, toy) => n + toy.copies, 0);
      expect(g.tv().bags).toEqual([copies - 3 * HAND_START, copies - 2 * HAND_START]);
      expect(g.tv().turn).toBe('p1');
      expect(g.pad(1).targets.flat()).toEqual([]);
    });
  });

  it('keeps hands off the TV', () => {
    play(2, (g) => {
      expect(JSON.stringify(g.tv())).not.toContain(JSON.stringify(g.pad(0).hand));
      expect(g.tv().hands).toEqual({ p1: HAND_START, p2: HAND_START });
    });
  });

  it('shows the room the toy the mover holds, where it points and where else it may go', () => {
    play(2, (g) => {
      expect(g.tv()).toMatchObject({ held: null, cursor: null, open: [] });
      const toy = g.pad(0).hand[0]!;
      g.input(0, { cursor: { toy, node: 3 } });
      expect(g.tv()).toMatchObject({ held: toy, cursor: 3 });
      expect(new Set(g.tv().open)).toEqual(new Set([1, 2, 3]));

      // A spot the toy cannot reach, or no spot for a toy that has some, leaves nothing held.
      g.input(0, { cursor: { toy, node: 6 } });
      expect(g.tv()).toMatchObject({ held: null, cursor: null, open: [] });
      g.input(0, { cursor: { toy, node: null } });
      expect(g.tv().held).toBeNull();
      // The bag is held like a toy, with nowhere to point.
      g.input(0, { cursor: 'bag' });
      expect(g.tv()).toMatchObject({ held: 'bag', cursor: null, open: [] });

      // A waiting player's aim is not shown, and a dropped toy is no longer held.
      g.input(1, { cursor: { toy: g.pad(1).hand[0]!, node: 9 } });
      expect(g.tv().held).toBe('bag');
      g.input(0, { cursor: { toy, node: 3 } });
      g.input(0, { place: { toy, node: 3 } });
      if (g.tv().turn === 'p1') expect(g.tv().held).toBeNull();
    });
  });

  it('lets a toy start only next to its own toy box', () => {
    play(2, (g) => {
      expect(new Set(g.pad(0).targets.flat())).toEqual(new Set([1, 2, 3]));
      const toy = g.pad(0).hand[0]!;
      g.input(0, { place: { toy, node: 6 } });
      expect(g.tv().turn).toBe('p1');
      g.input(0, { place: { toy, node: 3 } });
      expect(g.tv().spots[3]).toEqual({ team: 0, toy });
      expect(g.pad(0).hand).toHaveLength(HAND_START - 1);
      expect(g.tv().turn).toBe('p2');
    });
  });

  it('ignores input from the player who is waiting', () => {
    play(2, (g) => {
      g.input(1, { draw: true });
      g.input(1, { place: { toy: g.pad(1).hand[0]!, node: 9 } });
      expect(g.pad(1).hand).toHaveLength(HAND_START);
      expect(g.tv().turn).toBe('p1');
    });
  });

  it('draws two toys, up to a full hand, and passes the turn', () => {
    play(2, (g) => {
      g.input(0, { draw: true });
      expect(g.pad(0).hand).toHaveLength(HAND_START + 2);
      expect(g.pad(0).hand).toHaveLength(HAND_MAX);
      expect(g.tv().turn).toBe('p2');
      g.input(1, { draw: true });
      expect(g.pad(0).canDraw).toBe(false);
    });
  });

  it('draws for a player whose time runs out', () => {
    play(2, (g) => {
      g.advance(TURN_MS);
      expect(g.pad(0).hand).toHaveLength(HAND_START + 2);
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
          const before = g.pad(turn(g)).hand.length;
          const done = step(g, (toy, node) => (toy === 2 || toy === 3) && node !== HOME[0] && node !== HOME[1]);
          if (done?.toy === 3 && g.tv().phase === 'play') {
            expect(turn(g)).toBe(done.player);
            sawTabby = true;
          }
          if (done?.toy === 2) {
            expect(g.pad(done.player).hand).toHaveLength(before);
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
    s.bags[0] = [];
    s.hands = { p1: [3], p2: [4], p3: [4], p4: [4] };
    toyboxTussle.onInput(s, ctx, 'p1', { place: { toy: 3, node: 3 } });
    expect(toyboxTussle.tvView(s).spots[3]).toEqual({ team: 0, toy: 3 });
    expect(toyboxTussle.tvView(s).turn).toBe('p2');
  });

  it('awards a patch of the mat once all its corners are held', () => {
    play(2, (g) => {
      // Patch 0 is the toy box, node 1 and node 3.
      while (g.tv().spots[1]?.team !== 0 || g.tv().spots[3]?.team !== 0) {
        if (turn(g) === 0) step(g, (_t, node) => (node === 1 || node === 3) && !g.tv().spots[node]);
        else g.input(1, { draw: true }), g.tv().turn === 'p2' && g.advance(TURN_MS);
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
        } else if (g.pad(1).canDraw) g.input(1, { draw: true });
        else g.advance(TURN_MS);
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
        const pad = g.pad(me);
        const team = pad.team!;
        // Every target touches the toy box or a toy of the team that is linked to it.
        for (const node of pad.targets.flat()) expect(node).not.toBe(HOME[team]);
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
});
