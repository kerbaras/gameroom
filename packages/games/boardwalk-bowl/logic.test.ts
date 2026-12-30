import { describe, expect, it } from 'vitest';
import type { ControlInput, Fling, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { marks } from './ui';
import { FRAMES, boardwalkBowl, frameDone, scoreOf } from './logic';
import { ALL_PINS, PIN_COUNT, pinsIn, roll } from './physics';

const STRIKE = { power: 0.6, aim: 0.1 };
const GUTTER = { power: 0.6, aim: 1 };
type Game = Played<ControlInput, ReturnType<typeof boardwalkBowl.tvView>, PhoneView>;
const bowl = (g: Game, player: number, value: Fling) => g.input(player, { control: 'bowl', value, at: g.now() });
/** To just after the first frame opens. */
const READY = 3_600;
/** Longer than any ball takes to roll and be swept. */
const SETTLE = 6_000;

describe('Boardwalk Bowl physics', () => {
  it('rolls the same ball the same way every time', () => {
    expect(roll(STRIKE, ALL_PINS, true)).toEqual(roll(STRIKE, ALL_PINS, true));
  });

  it('strikes through the pocket, leaves pins dead centre and finds the gutter out wide', () => {
    expect(roll(STRIKE, ALL_PINS).standing).toBe(0);
    const centre = pinsIn(roll({ power: 0.6, aim: 0 }, ALL_PINS).standing);
    expect(centre).toBeGreaterThan(0);
    expect(centre).toBeLessThan(5);
    expect(roll(GUTTER, ALL_PINS).standing).toBe(ALL_PINS);
  });

  it('mirrors: the same ball to the other side fells as many pins', () => {
    for (const aim of [0.1, 0.3, 0.37, 0.5]) {
      for (const power of [0.5, 0.6]) {
        expect(pinsIn(roll({ power, aim }, ALL_PINS).standing)).toBe(pinsIn(roll({ power, aim: -aim }, ALL_PINS).standing));
      }
    }
    // The 7 pin is the far left corner, the 10 pin the far right: what one side leaves, the other mirrors.
    const right = roll({ power: 0.6, aim: 0.5 }, ALL_PINS, true);
    const left = roll({ power: 0.6, aim: -0.5 }, ALL_PINS, true);
    expect(right.standing & (1 << 6)).not.toBe(0);
    expect(left.standing & (1 << 9)).not.toBe(0);
    expect(left.frames.at(-1)![0]!.y).toBeCloseTo(-right.frames.at(-1)![0]!.y);
  });

  it('a harder throw gets there sooner', () => {
    expect(roll({ power: 1, aim: 1 }, ALL_PINS).ms).toBeLessThan(roll({ power: 0, aim: 1 }, ALL_PINS).ms);
  });

  it('only knocks down pins that were standing, and records every step for the TV', () => {
    const first = roll({ power: 0.6, aim: 0.5 }, ALL_PINS, true);
    expect(first.frames.length).toBeGreaterThan(10);
    expect(first.frames[0]).toHaveLength(1 + PIN_COUNT);
    const second = roll({ power: 0.6, aim: -0.1 }, first.standing);
    expect(second.standing & ~first.standing).toBe(0);
    expect(pinsIn(second.standing)).toBeLessThan(pinsIn(first.standing));
  });
});

describe('Boardwalk Bowl scoring', () => {
  it('ends a frame on a strike or two balls, and gives the last frame its bonus balls', () => {
    expect(frameDone([10], false)).toBe(true);
    expect(frameDone([3], false)).toBe(false);
    expect(frameDone([3, 4], false)).toBe(true);
    expect(frameDone([10], true)).toBe(false);
    expect(frameDone([10, 10], true)).toBe(false);
    expect(frameDone([3, 7], true)).toBe(false);
    expect(frameDone([3, 4], true)).toBe(true);
    expect(frameDone([10, 3, 4], true)).toBe(true);
  });

  it('adds the next two balls to a strike and the next one to a spare', () => {
    expect(scoreOf([[3, 4], [2, 0]])).toBe(9);
    expect(scoreOf([[10], [3, 4]])).toBe(24);
    expect(scoreOf([[6, 4], [3, 4]])).toBe(20);
    expect(scoreOf([[10], [10], [10], [10], [10, 10, 10]])).toBe(150);
    expect(scoreOf([[10], [10]])).toBe(30);
    expect(FRAMES).toBe(5);
  });

  it('writes a frame the way a score sheet does', () => {
    expect(marks([10])).toBe('X');
    expect(marks([3, 7])).toBe('3/');
    expect(marks([0, 10])).toBe('-/');
    expect(marks([3, 0])).toBe('3-');
    expect(marks([10, 10, 10])).toBe('XXX');
    expect(marks([3, 7, 10])).toBe('3/X');
    expect(marks([10, 3, 7])).toBe('X3/');
  });
});

describe('Boardwalk Bowl', () => {
  it('plays five frames to the results: a perfect game beats gutter balls', () => {
    const game = playGame(boardwalkBowl, ['Ann', 'Bob'], (g) => {
      bowl(g, 0, STRIKE); // too early: still counting down
      expect(g.tv().bowlers.p1!.shot).toBeNull();
      g.advance(READY);
      for (let frame = 0; frame < FRAMES; frame++) {
        expect(g.tv()).toMatchObject({ phase: 'bowling', frame });
        // A strike ends Ann's frame, and earns her two more balls in the last one. Bob bowls two into the gutter.
        for (let ball = 0; ball < (frame === FRAMES - 1 ? 3 : 2); ball++) {
          bowl(g, 0, STRIKE);
          bowl(g, 1, GUTTER);
          g.advance(SETTLE);
        }
      }
      expect(g.scores).toBeNull();
      expect(g.tv().phase).toBe('over');
      expect(g.pad(0)).toMatchObject({ use: [], note: 'Watch the TV' });
      g.advance(SETTLE);
    });
    expect(game.scores).toEqual({ p1: 150, p2: 0 });
  });

  it('drops a throw sent while the last ball is still rolling, so a lagging phone cannot bowl twice', () => {
    playGame(boardwalkBowl, 1, (g) => {
      g.advance(READY);
      bowl(g, 0, { power: 0.6, aim: 0.5 });
      bowl(g, 0, STRIKE);
      g.advance(200);
      bowl(g, 0, STRIKE);
      expect(g.tv().bowlers.p1!.frames[0]).toEqual([3]);
      expect(g.tv().bowlers.p1!.shot!.n).toBe(1);
      g.advance(SETTLE);
      bowl(g, 0, GUTTER);
      expect(g.tv().bowlers.p1!.frames[0]).toEqual([3, 0]);
    });
  });

  it('waits for the slowest ball before moving on, and scores a frame nobody bowled as zero', () => {
    const game = playGame(boardwalkBowl, 2, (g) => {
      g.advance(READY);
      bowl(g, 0, STRIKE);
      expect(g.tv().phase).toBe('bowling');
      bowl(g, 1, { power: 0, aim: 0.1 });
      // Both frames are bowled, and the second ball is still on its way.
      expect(g.tv().phase).toBe('pause');
      expect(g.tv().until).toBeGreaterThan(g.tv().bowlers.p2!.readyAt);
      g.advance(g.tv().until - g.now() + 100);
      expect(g.tv()).toMatchObject({ phase: 'bowling', frame: 1 });
      expect(g.tv().bowlers.p1!.standing).toBe(ALL_PINS);
      // Nobody bowls again: every frame times out.
      g.advance(10 * 60_000);
    });
    expect(game.scores).toEqual({ p1: 10, p2: 10 });
  });

  it('calls a cleared deck a strike only on the first ball at a full rack', () => {
    playGame(boardwalkBowl, 1, (g) => {
      g.advance(READY);
      bowl(g, 0, GUTTER);
      g.advance(SETTLE);
      bowl(g, 0, STRIKE);
      // Ten pins with the second ball is a spare, though the rack was full.
      expect(g.tv().bowlers.p1!.frames[0]).toEqual([0, 10]);
      expect(g.tv().bowlers.p1!.shot).toMatchObject({ after: 0, fresh: false });
      g.advance(g.tv().until - g.now() + 100);
      bowl(g, 0, STRIKE);
      expect(g.tv().bowlers.p1!.shot).toMatchObject({ after: 0, fresh: true });
    });
  });

  it('gives a last-frame strike a fresh rack for its bonus balls', () => {
    playGame(boardwalkBowl, 1, (g) => {
      g.advance(READY);
      for (let frame = 0; frame < FRAMES - 1; frame++) {
        bowl(g, 0, STRIKE);
        g.advance(g.tv().until - g.now() + 100);
      }
      expect(g.tv().frame).toBe(FRAMES - 1);
      bowl(g, 0, STRIKE);
      g.advance(SETTLE);
      bowl(g, 0, STRIKE);
      expect(g.tv().bowlers.p1!.shot).toMatchObject({ after: 0, fresh: true });
      g.advance(SETTLE);
      bowl(g, 0, GUTTER);
      expect(g.tv().bowlers.p1!.frames[FRAMES - 1]).toEqual([10, 10, 0]);
      g.advance(2 * SETTLE);
      expect(g.scores).toEqual({ p1: 30 + 30 + 30 + 30 + 20 });
    });
  });

  it('drops input that fails the schema, and plays on when a bowler leaves', () => {
    const game = playGame(boardwalkBowl, 2, (g) => {
      g.advance(READY);
      g.rawInput(0, { control: 'bowl', value: { power: 4, aim: 0 }, at: g.now() });
      g.rawInput(0, { control: 'bowl', value: { power: 0.5 }, at: g.now() });
      g.rawInput(0, null);
      expect(g.tv().bowlers.p1!.shot).toBeNull();
      bowl(g, 0, STRIKE);
      bowl(g, 1, STRIKE);
      g.leave(1);
      expect(Object.keys(g.tv().bowlers)).toEqual(['p1']);
      g.advance(10 * 60_000);
    });
    expect(game.scores).toEqual({ p1: 10 });
    expect(game.left).toEqual({ p2: 10 });
  });
});
