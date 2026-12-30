import { describe, expect, it } from 'vitest';
import { playGame, type Played } from '@tapup/engine/testing';
import { COIN_POINTS, CRATE_PUSHERS, GAME_MS, LEVEL_POINTS, TICK_MS, peakPals } from './logic';
import { LEVELS, PARSED } from './levels';

type Game = Parameters<Parameters<typeof playGame<unknown, { dir: -1 | 0 | 1; jumps: number; at: number }, ReturnType<typeof peakPals.tvView>, ReturnType<typeof peakPals.padView>>>[2]>[0];

/** Drives the players the way phones do: a direction held, and a running count of jumps. */
function pilot(g: Game) {
  const held = g.players.map(() => ({ dir: 0 as -1 | 0 | 1, jumps: 0, at: g.now() }));
  const pal = (i: number) => g.tv().pals[g.players[i]!.id]!;
  const api = {
    pal,
    /** `lag` is how long the message took to arrive: the thumb moved that long ago. */
    hold(i: number, dir: -1 | 0 | 1, lag = 0) {
      Object.assign(held[i]!, { dir, at: g.now() - lag });
      g.input(i, held[i]!);
    },
    jump(i: number) {
      held[i]!.jumps++;
      g.input(i, held[i]!);
    },
    wait: (ms: number) => g.advance(ms),
    /** Walks until the player's centre is at `x`, or they are through the door. */
    walkTo(i: number, x: number, others: number[] = []) {
      const dir = x > pal(i).x ? 1 : -1;
      for (const j of [i, ...others]) api.hold(j, dir);
      for (let n = 0; n < 200 && (x - pal(i).x) * dir > 0.1 && pal(i).pose !== 'inside'; n++) g.advance(TICK_MS);
      for (const j of [i, ...others]) api.hold(j, 0);
      g.advance(TICK_MS);
    },
    /** Jumps, rises for `rise`, then steers in the air for `ms`. */
    hop(i: number, dir: -1 | 0 | 1, ms = 700, rise = 0) {
      api.jump(i);
      g.advance(rise);
      api.hold(i, dir);
      g.advance(ms);
      api.hold(i, 0);
      g.advance(TICK_MS * 2);
    },
    /** Player `top` climbs onto `base`, who is standing still. */
    climbOn(top: number, base: number) {
      const side = pal(top).x < pal(base).x ? -1 : 1;
      api.walkTo(top, pal(base).x + side * 0.75);
      api.jump(top);
      g.advance(100);
      api.hold(top, -side as -1 | 1);
      g.advance(150);
      api.hold(top, 0);
      g.advance(600);
      expect(pal(top).y).toBeCloseTo(pal(base).y - 0.9, 1);
    },
  };
  return api;
}

const two = (script: (g: Game, p: ReturnType<typeof pilot>) => void) =>
  playGame(peakPals, ['Ann', 'Bob'], (g) => script(g as Game, pilot(g as Game)));

/**
 * Each level, solved by two players. Players cannot walk through each other, so Bob, who starts
 * in front, leads.
 */
const solve: Array<(g: Game, p: ReturnType<typeof pilot>) => void> = [
  (g, p) => {
    // Bob waits beside the ledge, Ann climbs on him and jumps up for the key.
    p.walkTo(1, 8.5);
    p.climbOn(0, 1);
    p.hop(0, 1, 300, 250);
    p.walkTo(0, 11.5);
    expect(g.tv().holder).toBe('p1');
    p.walkTo(0, 21.5);
    expect(g.tv().doorOpen).toBe(true);
    p.walkTo(1, 21.5);
  },
  (g, p) => {
    const overPit = (i: number) => {
      p.walkTo(i, 8.4);
      p.hop(i, 1, 600);
    };
    const upTheBlock = (i: number) => {
      p.walkTo(i, 18.4);
      p.hop(i, 1, 600);
      p.walkTo(i, 20.5);
    };
    overPit(1);
    p.walkTo(1, 13.4);
    expect(p.pal(1).x).toBeLessThan(14);
    overPit(0);
    // Ann holds the gate for Bob, then Bob holds it for Ann from the far side.
    p.walkTo(0, 11.5);
    expect(g.tv().gateOpen).toBe(true);
    p.walkTo(1, 16.5);
    p.walkTo(0, 15.4);
    upTheBlock(1);
    expect(g.tv().gateOpen).toBe(false);
    expect(g.tv().holder).toBe('p2');
    p.walkTo(1, 22.5);
    upTheBlock(0);
    p.walkTo(0, 22.5);
    // She walks off the block and lands in the doorway.
    p.wait(300);
  },
  (g, p) => {
    p.walkTo(1, 10.1, [0]);
    expect(g.tv().crate![0]).toBe(11.5);
    // Both lean on the crate until it is against the cliff.
    p.hold(0, 1);
    p.hold(1, 1);
    p.wait(3_000);
    expect(g.tv().crate![0]).toBeCloseTo(15.5, 1);
    for (const i of [1, 0]) {
      p.hold(i, 0);
      p.hop(i, 1, 600);
      p.hop(i, 1, 600);
      expect(p.pal(i).y).toBe(8);
      p.walkTo(i, 17.5);
      p.walkTo(i, 22.5);
    }
  },
  (g, p) => {
    // Bob gives Ann a leg up to the plate, walks through the gate and holds it from the far side.
    p.walkTo(1, 9.5);
    p.climbOn(0, 1);
    p.hop(0, -1, 300, 250);
    p.walkTo(0, 5.5);
    expect(g.tv().gateOpen).toBe(true);
    p.walkTo(1, 15.5);
    expect(g.tv().holder).toBe('p2');
    p.walkTo(1, 18.5);
    p.walkTo(0, 14.5);
    p.walkTo(1, 21.5);
    p.walkTo(0, 21.5);
  },
];

describe('Peak Pals', () => {
  it('has a solution for two players on every level, and ends with the team score', () => {
    const game = two((g, p) => {
      solve.forEach((play, level) => {
        expect(g.tv().level).toBe(level);
        expect(g.tv().phase).toBe('play');
        play(g, p);
        expect(g.tv().phase).toBe('clear');
        expect(g.tv().cleared).toBe(level + 1);
        p.wait(3_000);
      });
    });
    const coins = (i: number) => game.tv().pals[`p${i + 1}`]!.coins;
    expect(game.scores).toEqual({
      p1: LEVELS.length * LEVEL_POINTS + coins(0) * COIN_POINTS,
      p2: LEVELS.length * LEVEL_POINTS + coins(1) * COIN_POINTS,
    });
    expect(coins(0) + coins(1)).toBeGreaterThan(0);
  });

  it('keeps the key out of reach of one player alone', () => {
    two((g, p) => {
      p.walkTo(1, 8.5);
      p.hop(1, 1);
      expect(p.pal(1).y).toBe(11);
      p.walkTo(1, 21.5);
      expect(g.tv().holder).toBeNull();
      expect(g.tv().doorOpen).toBe(false);
      expect(p.pal(1).pose).not.toBe('inside');
    });
  });

  it('carries whoever stands on a walking player', () => {
    two((_g, p) => {
      p.walkTo(1, 8.5);
      p.climbOn(0, 1);
      p.walkTo(1, 15);
      expect(p.pal(0).x).toBeCloseTo(p.pal(1).x, 1);
      expect(p.pal(0).y).toBeCloseTo(11 - 0.9, 1);
    });
  });

  it('moves a player once for a jump that arrives twice or late', () => {
    two((g, p) => {
      g.input(0, { dir: 0, jumps: 1, at: g.now() });
      g.input(0, { dir: 0, jumps: 1, at: g.now() });
      p.wait(1_500);
      expect(p.pal(0).y).toBe(11);
      // An older message overtaken on the way must not jump again.
      g.input(0, { dir: 0, jumps: 0, at: g.now() });
      p.wait(TICK_MS * 2);
      expect(p.pal(0).pose).toBe('idle');
      expect(g.pad(0).jumps).toBe(1);
    });
  });

  it('still jumps when the press lands a moment before the feet do', () => {
    two((g, p) => {
      p.jump(0);
      p.wait(600);
      expect(p.pal(0).pose).toBe('jump');
      p.jump(0);
      p.wait(250);
      expect(p.pal(0).y).toBeLessThan(11);
      g.rawInput(0, { dir: 2, jumps: 1, at: g.now() });
      g.rawInput(0, { dir: 1, jumps: -1, at: g.now() });
    });
  });

  it('puts a player who falls in the water back on the ground they left', () => {
    const game = two((_g, p) => {
      solve[0]!(_g, p);
      p.wait(3_000);
      p.hold(1, 1);
      p.wait(1_500);
      p.hold(1, 0);
      p.wait(1_000);
      expect(p.pal(1).y).toBe(11);
      expect(p.pal(1).x).toBeLessThan(9);
    });
    expect(game.scores).toBeNull();
  });

  it(`needs ${CRATE_PUSHERS} players to move the crate, and brings it back when it is pushed into the water`, () => {
    two((g, p) => {
      solve[0]!(g, p);
      p.wait(3_000);
      solve[1]!(g, p);
      p.wait(3_000);
      const start = PARSED[2]!.crate![0] + 0.5;
      p.hold(1, 1);
      p.wait(2_000);
      expect(g.tv().crate![0]).toBe(start);
      expect(g.tv().pushing).toBe(1);
      p.hold(1, 0);
      // Both hop over it and shove it the wrong way, off the edge.
      p.hop(1, 1, 700);
      p.walkTo(1, 15.6);
      p.walkTo(0, 10.1);
      p.hop(0, 1, 700);
      expect(p.pal(0).x).toBeGreaterThan(12.3);
      p.hold(0, -1);
      p.hold(1, -1);
      p.wait(6_000);
      p.hold(0, 0);
      p.hold(1, 0);
      p.wait(2_000);
      expect(g.tv().crate).toEqual([start, 11]);
    });
  });

  it('goes on without a player who left, and hands back the key they held', () => {
    const game = playGame(peakPals, ['Ann', 'Bob', 'Cy'], (raw) => {
      const g = raw as Game;
      const p = pilot(g);
      p.walkTo(2, 8.5);
      p.climbOn(1, 2);
      p.hop(1, 1, 300, 250);
      p.walkTo(1, 11.5);
      expect(g.tv().holder).toBe('p2');
      g.leave(1);
      expect(g.tv().holder).toBeNull();
      expect(Object.keys(g.tv().pals)).toEqual(['p1', 'p3']);
      // The key is back on its ledge: Ann fetches it from Cy's head.
      p.climbOn(0, 2);
      p.hop(0, 1, 300, 250);
      p.walkTo(0, 11.5);
      p.walkTo(0, 21.5);
      p.walkTo(2, 21.5);
      expect(g.tv().phase).toBe('clear');
    });
    expect(game.scores).toBeNull();
  });

  it('lets a player who went through the door too soon hop back out for a friend stuck behind the gate', () => {
    two((g, p) => {
      solve[0]!(g, p);
      p.wait(3_000);
      const toTheDoor = (i: number) => {
        p.walkTo(i, 18.4);
        p.hop(i, 1, 600);
        p.walkTo(i, 22.5);
        p.wait(300);
      };
      for (const i of [1, 0]) {
        p.walkTo(i, 8.4);
        p.hop(i, 1, 600);
        p.walkTo(i, i ? 13.4 : 11.5);
      }
      // Ann holds the gate; Bob takes the key straight through the door and leaves her behind it.
      toTheDoor(1);
      expect(p.pal(1).pose).toBe('inside');
      p.walkTo(0, 13.4);
      expect(g.tv().gateOpen).toBe(false);
      expect(p.pal(0).x).toBeLessThan(14);

      p.hop(1, -1, 600);
      expect(p.pal(1).pose).not.toBe('inside');
      p.walkTo(1, 16.5);
      expect(g.tv().gateOpen).toBe(true);
      p.walkTo(0, 15.4);
      toTheDoor(1);
      toTheDoor(0);
      expect(g.tv().phase).toBe('clear');
    });
  });

  it('ends with the score so far when a player is left on their own', () => {
    const game = two((g, p) => {
      solve[0]!(g, p);
      p.wait(3_000);
      g.leave(0);
    });
    expect(game.scores).toEqual({ p2: LEVEL_POINTS + game.tv().pals.p2!.coins * COIN_POINTS });
  });

  it('counts the level for a player already through the door when the last friend leaves', () => {
    const game = two((g, p) => {
      solve[0]!(g, p);
      p.wait(3_000);
      for (const i of [1, 0]) {
        p.walkTo(i, 8.4);
        p.hop(i, 1, 600);
        p.walkTo(i, i ? 13.4 : 11.5);
      }
      p.walkTo(1, 18.4);
      p.hop(1, 1, 600);
      p.walkTo(1, 22.5);
      p.wait(300);
      expect(p.pal(1).pose).toBe('inside');
      g.leave(0);
    });
    expect(game.scores).toEqual({ p2: 2 * LEVEL_POINTS + game.tv().pals.p2!.coins * COIN_POINTS });
  });

  describe('over a slow link', () => {
    /** Bob walks right for `heldMs` with every message `lag` late, and returns how far he went. */
    const walked = (heldMs: number, lag: number) => {
      let far = 0;
      two((g, p) => {
        const from = p.pal(1).x;
        g.advance(lag);
        p.hold(1, 1, lag);
        g.advance(heldMs);
        p.hold(1, 0, lag);
        g.advance(500);
        far = p.pal(1).x - from;
      });
      return far;
    };

    it('stops where the TV showed the player when the thumb lifted, not a round trip further on', () => {
      // The picture was as old as the message is late, so the player let go at one second less a round trip.
      expect(walked(1_000, 0)).toBeCloseTo(6, 0);
      expect(walked(1_000, 100)).toBeCloseTo(4.8, 0);
      expect(walked(1_000, 200)).toBeCloseTo(3.6, 0);
    });

    it('still moves on a tap shorter than the round trip', () => {
      expect(walked(150, 200)).toBeGreaterThan(0.3);
    });

    it('does not pull a player back through what they walked into', () => {
      two((g, p) => {
        // Ann walks into Bob and keeps pushing; a late stop leaves her against him.
        p.hold(0, 1);
        g.advance(1_500);
        const against = p.pal(0).x;
        p.hold(0, 0, 200);
        g.advance(200);
        expect(p.pal(0).x).toBeCloseTo(against, 1);
      });
    });

    it('takes a friend standing on the player back with them', () => {
      two((g, p) => {
        p.walkTo(1, 8.5);
        p.climbOn(0, 1);
        p.hold(1, 1);
        g.advance(500);
        p.hold(1, 0, 150);
        g.advance(300);
        expect(Math.abs(p.pal(0).x - p.pal(1).x)).toBeLessThan(0.2);
        expect(p.pal(0).y).toBeCloseTo(p.pal(1).y - 0.9, 1);
      });
    });

    /** Level one up to Ann standing on the ledge with the key. */
    const onLedge = (g: Game, p: ReturnType<typeof pilot>) => {
      p.walkTo(1, 8.5);
      p.climbOn(0, 1);
      p.hop(0, 1, 300, 250);
      p.walkTo(0, 11.5);
    };

    it('does not pull a player who walked off a ledge back inside it', () => {
      two((g, p) => {
        onLedge(g, p);
        p.hold(0, 1);
        while (p.pal(0).x < 14.5) g.advance(TICK_MS);
        g.advance(150);
        p.hold(0, 0, 300);
        expect(p.pal(0).x).toBeGreaterThan(14.3);
        g.advance(1_000);
        expect(p.pal(0).y).toBe(11);
      });
    });

    it('brings a player back out of the door they only reached after letting go', () => {
      two((g, p) => {
        onLedge(g, p);
        p.hold(0, 1);
        while (p.pal(0).pose !== 'inside') g.advance(TICK_MS);
        g.advance(100);
        p.hold(0, 0, 200);
        expect(p.pal(0).pose).not.toBe('inside');
        expect(p.pal(0).x).toBeLessThan(21);
        g.advance(500);
        expect(p.pal(0).pose).toBe('idle');
      });
    });

    it('leaves a player inside the door they were shown walking through', () => {
      two((g, p) => {
        onLedge(g, p);
        p.hold(0, 1);
        while (p.pal(0).pose !== 'inside') g.advance(TICK_MS);
        g.advance(400);
        p.hold(0, 0, 200);
        expect(p.pal(0).pose).toBe('inside');
      });
    });

    it('ignores a walk message older than the one it already acted on', () => {
      two((g, p) => {
        const from = p.pal(1).x;
        g.advance(300);
        g.input(1, { dir: 0, jumps: 0, at: g.now() - 50 });
        g.input(1, { dir: 1, jumps: 0, at: g.now() - 250 });
        g.advance(500);
        expect(p.pal(1).x).toBe(from);
      });
    });
  });

  it('ends when the time is up, with what the team has so far', () => {
    const game = two((g, p) => {
      solve[0]!(g, p);
      p.wait(GAME_MS);
    });
    expect(game.scores!.p1).toBeGreaterThanOrEqual(LEVEL_POINTS);
  });

  it('fits eight players on every level without anyone starting inside anything', () => {
    for (let level = 0; level < LEVELS.length; level++) {
      const map = PARSED[level]!;
      expect(LEVELS[level]!.map.every((row) => row.length === 24)).toBe(true);
      for (let i = 0; i < 8; i++) {
        const x = map.spawn[0] + 0.5 + i * 0.9;
        expect(map.solid[map.spawn[1] + 1]![Math.floor(x)]).toBe(true);
        expect(map.solid[map.spawn[1]]![Math.floor(x + 0.35)]).toBe(false);
        if (map.crate) expect(x + 0.35).toBeLessThan(map.crate[0]);
      }
    }
  });
});
