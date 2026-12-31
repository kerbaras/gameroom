import { describe, expect, it } from 'vitest';
import { AWAY_MS, type ControlInput, type Fling, type PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { actionOf, headlineOf, marks } from './ui';
import { FRAMES, LEVELS, RELEASE_MS, boardwalkBowl, frameDone, scoreOf } from './logic';
import { ALL_PINS, BALL_RADIUS, PIN_COUNT, PIN_RADIUS, bumperY, pinsIn, roll } from './physics';
import { BUMPERS, RACKS, setupOf } from './racks';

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

describe('Boardwalk Bowl on the TV', () => {
  /** How long a character's throw plays for, and a little more. */
  const THROWN = 700;
  const best = (g: Game) => Math.max(0, ...Object.values(g.tv().bowlers).map((b) => scoreOf(b.frames)));
  const doing = (g: Game, id: string) => actionOf(g.tv(), g.tv().bowlers[id]!, best(g), g.now());
  /** Bowls `player` up to their last ball of the game, which `last` then is. */
  const toLastBall = (g: Game, player: number, ball: Fling) => {
    g.advance(READY);
    for (let n = 0; n < 2 * FRAMES - 1; n++) {
      bowl(g, player, ball);
      g.advance(SETTLE);
    }
  };

  it('leaves a lane that has bowled its frame empty until the next frame, not set with ten new pins', () => {
    playGame(boardwalkBowl, 2, (g) => {
      g.advance(READY);
      bowl(g, 0, STRIKE);
      g.advance(SETTLE);
      // The other lane has not bowled: the frame is still on, and the strike's lane has nothing left to bowl at.
      expect(g.tv().phase).toBe('bowling');
      expect(g.tv().bowlers.p1!.standing).toBe(0);
    });
  });

  it('stands a bowler at ease, not ready to throw, while their own ball is rolling', () => {
    playGame(boardwalkBowl, 1, (g) => {
      g.advance(READY);
      expect(doing(g, 'p1')).toBe('ready');
      bowl(g, 0, { power: 0, aim: 1 });
      expect(doing(g, 'p1')).toBe('bowl');
      g.advance(THROWN);
      expect(doing(g, 'p1')).toBe('idle');
      g.advance(SETTLE);
      expect(doing(g, 'p1')).toBe('ready');
    });
  });

  it('calls the final scores, and cheers the winner, only once the last ball has come to rest', () => {
    playGame(boardwalkBowl, 1, (g) => {
      toLastBall(g, 0, { power: 0, aim: 0.3 });
      bowl(g, 0, { power: 0, aim: 0.3 });
      g.advance(THROWN);
      // The game is over in the rules, and the ball is still on its way down the lane.
      expect(g.tv().phase).toBe('over');
      expect(headlineOf(g.tv(), g.now())).toBe(`Frame ${FRAMES} of ${FRAMES}`);
      expect(doing(g, 'p1')).toBe('idle');
      g.advance(g.tv().bowlers.p1!.readyAt - g.now());
      expect(headlineOf(g.tv(), g.now())).toBe('Final scores!');
      expect(doing(g, 'p1')).toBe('win');
    });
  });

  it('does not cheer a bowler who scored nothing', () => {
    playGame(boardwalkBowl, 1, (g) => {
      toLastBall(g, 0, GUTTER);
      bowl(g, 0, GUTTER);
      g.advance(SETTLE);
      expect(headlineOf(g.tv(), g.now())).toBe('Final scores!');
      expect(doing(g, 'p1')).toBe('idle');
    });
  });
});

describe('Boardwalk Bowl levels', () => {
  const AIMS = Array.from({ length: 41 }, (_, i) => (i - 20) / 50);
  const POWERS = [0.3, 0.5, 0.7, 0.9];
  /** Every throw of a spread of them. */
  const throws = POWERS.flatMap((power) => AIMS.map((aim) => ({ power, aim })));

  it('has the ten pins of today first, then the trick racks and the bumpers', () => {
    expect(LEVELS.map(({ name }) => name)).toEqual(['Ten Pins', 'Trick Racks', 'Bumper Lane']);
    expect(setupOf(undefined, 0)).toEqual({});
    playGame(boardwalkBowl, 1, (g) => {
      expect(g.tv().lane).toBeUndefined();
      g.advance(READY);
      bowl(g, 0, STRIKE);
      expect(g.tv().bowlers.p1!.frames[0]).toEqual([10]);
    });
  });

  it('stands ten pins in every rack, apart from each other, on the deck and the same on both sides', () => {
    expect(RACKS).toHaveLength(FRAMES);
    for (const { name, rack } of RACKS) {
      expect(rack, name).toHaveLength(PIN_COUNT);
      for (const [i, pin] of rack.entries()) {
        expect(Math.abs(pin.y) + PIN_RADIUS, name).toBeLessThan(0.5);
        expect(rack.some(({ x, y }) => x === pin.x && y === -pin.y), name).toBe(true);
        for (const other of rack.slice(i + 1)) expect(Math.hypot(pin.x - other.x, pin.y - other.y), name).toBeGreaterThan(2 * PIN_RADIUS);
      }
    }
  });

  it('can be cleared on every rack, the big split by two balls or one steep diagonal', () => {
    for (const { name, rack } of RACKS) {
      const left = throws.map((ball) => roll(ball, ALL_PINS, false, { rack }).standing);
      expect(left.includes(0), name).toBe(name !== 'The Big Split');
      const spare = left.some((standing) => throws.some((ball) => roll(ball, standing, false, { rack }).standing === 0));
      expect(spare, name).toBe(true);
    }
    expect(roll({ power: 0.1, aim: 0.6 }, ALL_PINS, false, { rack: RACKS[4]!.rack }).standing).toBe(0);
  });

  it('plays both sides of a rack alike', () => {
    for (const { rack } of RACKS) {
      for (const aim of [0.1, 0.24, 0.4]) {
        const [left, right] = [-aim, aim].map((to) => roll({ power: 0.6, aim: to }, ALL_PINS, false, { rack }).standing) as [number, number];
        const across = rack.flatMap(({ x, y }, i) => (right & (1 << i) ? [rack.findIndex((spot) => spot.x === x && spot.y === -y)] : []));
        expect(across.reduce((mask, i) => mask | (1 << i), 0)).toBe(left);
      }
    }
  });

  it('sets the next rack for the next frame, and the same one for a bonus ball', () => {
    playGame(boardwalkBowl, 1, (g) => {
      g.advance(READY);
      for (let frame = 0; frame < FRAMES; frame++) {
        const { frame: at, until } = g.tv();
        expect(at).toBe(frame);
        bowl(g, 0, STRIKE);
        const { shot } = g.tv().bowlers.p1!;
        expect(shot!.after).toBe(roll(STRIKE, ALL_PINS, false, { rack: RACKS[frame]!.rack }).standing);
        g.advance(until - g.now() + 10_000 - (frame === FRAMES - 1 ? 20_000 : 0));
      }
    }, { level: 'racks' });
  });

  it('slides the bumpers across the lane and back, inside the rails', () => {
    for (const bumper of BUMPERS) {
      const ys = Array.from({ length: 360 }, (_, i) => bumperY(bumper, i * 10));
      expect(Math.max(...ys)).toBeCloseTo(0.36, 1);
      expect(Math.min(...ys)).toBeCloseTo(-0.36, 1);
      expect(bumperY(bumper, 3_600)).toBeCloseTo(ys[0]!);
    }
  });

  it('turns a ball off a bumper, keeps it out of the gutters and always sends it on to the pit', () => {
    let hits = 0;
    for (let from = 0; from < 3_600; from += 300) {
      for (const ball of throws.filter((_, i) => i % 3 === 0)) {
        const { frames, bumps, ms } = roll({ ...ball, aim: ball.aim * 2 }, ALL_PINS, true, { bumpers: BUMPERS, from });
        hits += bumps.length;
        for (const [at] of frames) if (!at!.gone) expect(Math.abs(at!.y)).toBeLessThan(0.5 - BALL_RADIUS + 0.03);
        expect(frames.at(-1)![0]!.gone).toBe(true);
        expect(ms).toBeLessThan(4_000);
      }
    }
    expect(hits).toBeGreaterThan(300);
  });

  it('rewards waiting for the gap: the same straight ball strikes at one moment and hits a bumper at another', () => {
    const at = Array.from({ length: 36 }, (_, i) => roll(STRIKE, ALL_PINS, false, { bumpers: BUMPERS, from: i * 100 }));
    expect(at.some(({ standing, bumps }) => standing === 0 && !bumps.length)).toBe(true);
    expect(at.filter(({ bumps }) => bumps.length).length).toBeGreaterThan(12);
  });

  it('gives the TV what it needs to replay the roll the server decided', () => {
    playGame(boardwalkBowl, 1, (g) => {
      g.advance(READY);
      for (let ball = 0; ball < 2; ball++) {
        bowl(g, 0, { power: 0.5, aim: 0.2 });
        const { lane, startsAt, frame, bowlers } = g.tv();
        const { shot } = bowlers.p1!;
        const seen = roll(shot!, shot!.before, true, { ...setupOf(lane, frame), from: shot!.at - startsAt + RELEASE_MS });
        expect(seen).toMatchObject({ standing: shot!.after, ms: shot!.ms });
        g.advance(SETTLE);
      }
    }, { level: 'bumpers' });
  });
});

describe('Boardwalk Bowl with a phone that is gone', () => {
  it('does not hold the frame for a lane whose phone is gone, which forfeits its balls', () => {
    playGame(boardwalkBowl, 2, (g: Game) => {
      g.advance(READY);
      g.connection(1, false);
      bowl(g, 0, STRIKE);
      g.advance(SETTLE);
      expect(g.tv()).toMatchObject({ frame: 1, bowlers: { p1: { frames: [[10], []] }, p2: { frames: [[0, 0], []] } } });
    });
  });

  it('lets a lane that is back in time bowl its frame, and holds the frame when every phone is gone', () => {
    playGame(boardwalkBowl, 2, (g: Game) => {
      g.advance(READY);
      g.connection(1, false);
      g.advance(AWAY_MS + 1_000);
      g.connection(1, true);
      bowl(g, 0, STRIKE);
      bowl(g, 1, STRIKE);
      g.advance(SETTLE);
      expect(g.tv()).toMatchObject({ frame: 1, bowlers: { p1: { frames: [[10], []] }, p2: { frames: [[10], []] } } });
      g.connection(0, false);
      g.connection(1, false);
      g.advance(SETTLE);
      expect(g.tv()).toMatchObject({ frame: 1, phase: 'bowling' });
    });
  });

  it('lets a player leave a game saved before lanes were told whose phone is gone', () => {
    let saved: ReturnType<Game['save']> = null;
    playGame(boardwalkBowl, 3, (g: Game) => {
      g.advance(READY);
      bowl(g, 0, STRIKE);
      saved = structuredClone(g.save());
    });
    const { gone: _, world: { away: __, ...world }, ...state } = saved!.state as { gone: string[]; world: { away: string[] } };
    playGame(boardwalkBowl, { ...saved!, state: { ...state, world } }, (g: Game) => {
      g.leave(2);
      expect(g.tv()).toMatchObject({ frame: 0, phase: 'bowling' });
    });
  });
});
