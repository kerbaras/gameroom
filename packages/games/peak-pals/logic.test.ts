import { describe, expect, it } from 'vitest';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { COIN_POINTS, CRATE_PUSHERS, GAME_MS, LEVEL_POINTS, TICK_MS, peakPals } from './logic';
import { CHAPTERS, LEVELS, PARSED } from './levels';

type Game = Played<ControlInput, ReturnType<typeof peakPals.tvView>, PhoneView>;

/** Drives the players the way phones do: a direction held, and jumps. */
function pilot(g: Game) {
  const lastAt = g.players.map(() => 0);
  /** No two inputs of one phone share a time. */
  const stamp = (i: number, at: number) => (lastAt[i] = Math.max(at, lastAt[i]! + 1));
  const pal = (i: number) => g.tv().pals[g.players[i]!.id]!;
  const api = {
    pal,
    /** `lag` is how long the message took to arrive: the thumb moved that long ago. */
    hold(i: number, dir: -1 | 0 | 1, lag = 0) {
      g.input(i, { control: 'walk', value: dir, at: stamp(i, g.now() - lag) });
    },
    jump(i: number) {
      g.input(i, { control: 'jump', value: true, at: stamp(i, g.now()) });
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

/** Every coin the team has picked up, those of players who left included. */
const teamCoins = (g: Game) => Object.values(g.tv().pals).reduce((sum, pal) => sum + pal.coins, g.tv().gone ?? 0);

const two = (script: (g: Game, p: ReturnType<typeof pilot>) => void, level?: string) =>
  playGame(peakPals, ['Ann', 'Bob'], (g) => script(g as Game, pilot(g as Game)), { level });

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
  // Cliffs.
  (g, p) => {
    // The crate holds the plate down for good.
    p.walkTo(1, 9.6, [0]);
    p.hold(0, 1);
    p.hold(1, 1);
    p.wait(2_000);
    expect(g.tv().crate![0]).toBeCloseTo(12.5, 1);
    expect(g.tv().gateOpen).toBe(true);
    for (const i of [1, 0]) {
      p.hold(i, 0);
      p.hop(i, 1, 600);
      p.walkTo(i, 14.5 + i * 2);
      expect(p.pal(i).y).toBe(10);
    }
    p.climbOn(0, 1);
    p.hop(0, 1, 400, 250);
    p.walkTo(0, 19.5);
    expect(g.tv().holder).toBe('p1');
    p.walkTo(0, 22.5);
    p.walkTo(1, 22.5);
  },
  (g, p) => {
    for (const i of [1, 0]) {
      for (const from of [7.4, 11.4, 15.4]) {
        p.walkTo(i, from);
        // Ann lands short of Bob, who is waiting under the ledge.
        p.hop(i, 1, i === 0 && from > 15 ? 500 : 600);
      }
      p.wait(300);
      expect(p.pal(i).y).toBe(11);
      if (i === 1) p.walkTo(1, 19.5);
    }
    p.climbOn(0, 1);
    p.hop(0, 1, 300, 250);
    p.walkTo(0, 21.5);
    expect(g.tv().holder).toBe('p1');
    p.walkTo(0, 22.5);
    p.wait(500);
    p.walkTo(1, 22.5);
  },
  (g, p) => {
    p.walkTo(1, 9.6, [0]);
    p.hold(0, 1);
    p.hold(1, 1);
    p.wait(4_500);
    expect(g.tv().crate![0]).toBeCloseTo(19.5, 1);
    p.hold(0, 0);
    p.hold(1, 0);
    // Bob on the crate, Ann on Bob: only from there is the top in reach.
    p.hop(1, 1, 300, 200);
    p.wait(600);
    expect(p.pal(1).y).toBe(10);
    p.walkTo(1, 19.5);
    p.climbOn(0, 1);
    p.hop(0, 1, 300, 250);
    expect(p.pal(0).y).toBe(7);
    p.walkTo(0, 21.5);
    expect(g.tv().holder).toBe('p1');
    p.walkTo(0, 16.5);
    p.wait(600);
    p.walkTo(0, 16.5);
    p.walkTo(1, 16.5);
    p.wait(600);
    p.walkTo(1, 16.5);
  },
  (g, p) => {
    p.walkTo(1, 7.5);
    p.walkTo(0, 5.5);
    expect(g.tv().gateOpen).toBe(true);
    p.walkTo(1, 10.4);
    p.hop(1, 1, 600);
    p.wait(300);
    p.walkTo(1, 14.5);
    p.walkTo(0, 10.4);
    p.hop(0, 1, 500);
    p.wait(300);
    p.hold(0, 1);
    p.hold(1, 1);
    p.wait(2_500);
    expect(g.tv().crate![0]).toBeCloseTo(18.5, 1);
    for (const i of [1, 0]) {
      p.hold(i, 0);
      p.hop(i, 1, 600);
      p.hop(i, 1, 600);
      expect(p.pal(i).y).toBe(8);
      p.walkTo(i, 22.5);
    }
  },
  // Summit.
  (g, p) => {
    p.walkTo(1, 8.4);
    p.hop(1, 1, 600);
    p.walkTo(1, 13.4);
    p.walkTo(0, 8.4);
    p.hop(0, 1, 600);
    // Ann holds the plate on the stone, Bob leaps through the gate and holds it from the far side.
    p.walkTo(0, 11.5);
    expect(g.tv().gateOpen).toBe(true);
    p.hop(1, 1, 600);
    p.walkTo(1, 19.5);
    p.walkTo(0, 13.4);
    p.hop(0, 1, 600);
    p.walkTo(0, 18.5);
    expect(p.pal(0).x).toBeGreaterThan(18);
    p.walkTo(1, 21.5);
    p.jump(1);
    p.wait(700);
    expect(g.tv().holder).toBe('p2');
    p.walkTo(1, 22.5);
    p.walkTo(0, 22.5);
  },
  (g, p) => {
    p.walkTo(1, 9.5);
    p.climbOn(0, 1);
    p.hop(0, 1, 300, 250);
    p.walkTo(0, 11.5);
    expect(g.tv().gateOpen).toBe(true);
    // Bob comes up through the hatch Ann holds open.
    p.walkTo(1, 18.5);
    p.hop(1, 1, 150);
    p.wait(600);
    p.walkTo(1, 19.5);
    expect(p.pal(1).y).toBe(10);
    p.hop(1, 1, 200, 300);
    p.wait(300);
    expect(p.pal(1).y).toBe(8);
    p.walkTo(1, 22.5);
    expect(g.tv().holder).toBe('p2');
    // Shut, the hatch is the floor.
    p.walkTo(0, 12.5);
    expect(g.tv().gateOpen).toBe(false);
    p.walkTo(1, 15.5);
    p.walkTo(0, 15.5);
  },
  (g, p) => {
    p.walkTo(1, 9.6, [0]);
    p.hold(0, 1);
    p.hold(1, 1);
    for (let n = 0; n < 100 && g.tv().crate![0] < 12.3; n++) p.wait(TICK_MS);
    p.hold(0, 0);
    p.hold(1, 0);
    p.wait(TICK_MS);
    expect(g.tv().crate![0]).toBeLessThanOrEqual(12.5);
    p.hop(1, 1, 150);
    p.wait(600);
    p.walkTo(1, g.tv().crate![0]);
    expect(p.pal(1).y).toBe(10);
    p.climbOn(0, 1);
    p.hop(0, 1, 300, 250);
    expect(p.pal(0).y).toBe(7);
    p.walkTo(0, 14.5);
    expect(g.tv().holder).toBe('p1');
    p.walkTo(0, 17.5);
    p.wait(600);
    p.hop(0, 1, 750);
    p.walkTo(0, 22.5);
    p.walkTo(1, 17.5);
    p.wait(600);
    p.walkTo(1, 17.5);
    p.hop(1, 1, 750);
    p.walkTo(1, 22.5);
  },
  (g, p) => {
    p.walkTo(1, 4.5);
    p.climbOn(0, 1);
    p.hop(0, 1, 300, 250);
    p.walkTo(0, 7.5);
    expect(g.tv().gateOpen).toBe(true);
    p.walkTo(1, 10.4);
    p.hop(1, 1, 600);
    p.wait(300);
    p.walkTo(1, 14.5);
    p.walkTo(0, 4);
    p.wait(600);
    p.walkTo(0, 10.4);
    p.hop(0, 1, 500);
    p.wait(300);
    // The crate holds the last gate: a player on that plate would be left behind.
    p.hold(0, 1);
    p.hold(1, 1);
    p.wait(2_500);
    expect(g.tv().crate![0]).toBeCloseTo(18.5, 1);
    expect(g.tv().gateOpen).toBe(true);
    for (const i of [1, 0]) {
      p.hold(i, 0);
      p.hop(i, 1, 600);
      expect(p.pal(i).y).toBe(10);
      p.walkTo(i, 22.5);
    }
  },
];

describe('Peak Pals', () => {
  it.each(CHAPTERS)('has a solution for two players on every level of $name, and ends with the team score', ({ id, is }) => {
    const game = two((g, p) => {
      solve.slice(is.from, is.from + is.count).forEach((play, n) => {
        expect(g.tv().level).toBe(is.from + n);
        expect(g.tv().phase).toBe('play');
        play(g, p);
        expect(g.tv().phase).toBe('clear');
        expect(g.tv().cleared).toBe(n + 1);
        p.wait(3_000);
      });
    }, id);
    const coins = (i: number) => game.tv().pals[`p${i + 1}`]!.coins;
    // One score for the climb, whoever picked the coins up, and one team: the results name no winner among friends.
    const team = is.count * LEVEL_POINTS + (coins(0) + coins(1)) * COIN_POINTS;
    expect(coins(0) + coins(1)).toBeGreaterThan(0);
    expect(game.scores).toEqual({ p1: team, p2: team });
    expect(game.teams).toEqual({ p1: 0, p2: 0 });
  });

  it('keeps the coins of a player who left in the score of those who climb on', () => {
    const game = playGame(peakPals, ['Ann', 'Bob', 'Cy'], (g) => {
      const p = pilot(g as Game);
      p.walkTo(2, 15.5);
      p.hop(2, 1, 600);
      const coins = p.pal(2).coins;
      expect(coins).toBeGreaterThan(0);
      g.leave(2);
      expect(teamCoins(g as Game)).toBe(coins);
      g.advance(GAME_MS);
    });
    expect(game.scores).toEqual({ p1: teamCoins(game) * COIN_POINTS, p2: teamCoins(game) * COIN_POINTS });
    expect(teamCoins(game)).toBeGreaterThan(0);
    expect(game.teams).toEqual({ p1: 0, p2: 0, p3: 0 });
  });

  it('tells each phone where the key and the door stand', () => {
    two((g, p) => {
      const notes = () => [0, 1].map((i) => g.pad(i).note);
      expect(notes()).toEqual(['Find the key', 'Find the key']);
      p.walkTo(1, 8.5);
      p.climbOn(0, 1);
      p.hop(0, 1, 300, 250);
      p.walkTo(0, 11.5);
      expect(notes()).toEqual(['You have the key: take it to the door', 'A friend has the key']);
      p.walkTo(0, 21.5);
      expect(notes()).toEqual(['You are in: Jump to hop back out', 'The door is open: walk in']);
    });
  });

  it('splits every level between the chapters, and starts on the foothills when the level is not one it has', () => {
    expect(CHAPTERS.flatMap(({ is }) => Array.from({ length: is.count }, (_, n) => is.from + n))).toEqual(LEVELS.map((_, i) => i));
    expect(solve).toHaveLength(LEVELS.length);
    expect(peakPals.levels).toEqual([
      { id: 'foothills', name: 'Foothills' },
      { id: 'cliffs', name: 'Cliffs' },
      { id: 'summit', name: 'Summit' },
    ]);
    for (const level of [undefined, 'k2']) expect(two(() => {}, level).tv().level).toBe(0);
    expect(two(() => {}, 'summit').tv().level).toBe(8);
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

  it('still jumps when the press lands a moment before the feet do', () => {
    two((g, p) => {
      p.jump(0);
      p.wait(600);
      expect(p.pal(0).pose).toBe('jump');
      p.jump(0);
      p.wait(250);
      expect(p.pal(0).y).toBeLessThan(11);
      g.rawInput(0, { control: 'walk', value: 2, at: g.now() });
      g.rawInput(0, { control: 'jump', value: -1, at: g.now() });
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
      g.advance(0);
    });
    expect(game.scores).toEqual({ p2: LEVEL_POINTS + teamCoins(game) * COIN_POINTS });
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
      g.advance(0);
    });
    expect(game.scores).toEqual({ p2: 2 * LEVEL_POINTS + teamCoins(game) * COIN_POINTS });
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
        g.input(1, { control: 'walk', value: 0, at: g.now() - 50 });
        g.input(1, { control: 'walk', value: 1, at: g.now() - 250 });
        g.advance(500);
        expect(p.pal(1).x).toBe(from);
      });
    });
  });

  /** Level two, with both players over the pit and standing short of the gate. */
  const pastPit = (g: Game, p: ReturnType<typeof pilot>) => {
    solve[0]!(g, p);
    p.wait(3_000);
    for (const i of [1, 0]) {
      p.walkTo(i, 8.4);
      p.hop(i, 1, 600);
    }
  };
  /** Steps until `done`, and fails rather than hanging when it never is. */
  const until = (p: ReturnType<typeof pilot>, done: () => boolean, each?: () => void) => {
    for (let n = 0; !done(); n++) {
      expect(n).toBeLessThan(400);
      p.wait(TICK_MS);
      each?.();
    }
  };
  const apart = (g: Game) => {
    const [a, b] = Object.values(g.tv().pals);
    return Math.abs(a!.x - b!.x) >= 0.7 - 0.011 || Math.abs(a!.y - b!.y) >= 0.9 - 0.011;
  };

  it('faces the way the thumb went at once, before the first step that way', () => {
    two((g, p) => {
      p.walkTo(1, 5);
      p.hold(1, -1);
      expect(p.pal(1).facing).toBe(-1);
    });
  });

  it('moves on a tap whose press and release arrive together', () => {
    two((g, p) => {
      g.advance(500);
      const from = p.pal(1).x;
      g.input(1, { control: 'walk', value: 1, at: g.now() - 80 });
      g.input(1, { control: 'walk', value: 0, at: g.now() });
      g.advance(300);
      expect(p.pal(1).x - from).toBeCloseTo(0.48, 1);
    });
  });

  it('does not take a player standing on a friend through the door over their head', () => {
    two((g, p) => {
      p.walkTo(1, 8.5);
      p.climbOn(0, 1);
      p.hop(0, 1, 300, 250);
      p.walkTo(0, 11.5);
      // Bob waits in the doorway; Ann, with the key, rides in on his head.
      p.walkTo(1, 21.5);
      p.walkTo(0, 20.7);
      p.jump(0);
      p.wait(100);
      p.hold(0, 1);
      p.wait(150);
      p.hold(0, 0);
      p.wait(900);
      expect(g.tv().doorOpen).toBe(true);
      expect(p.pal(1).pose).toBe('inside');
      // She drops to the floor once he is through, and follows him from there.
      expect(g.tv().phase).toBe('clear');
    });
    two((g, p) => {
      p.walkTo(1, 8.5);
      p.climbOn(0, 1);
      p.hop(0, 1, 300, 250);
      p.walkTo(0, 11.5);
      p.walkTo(0, 21.5);
      expect(p.pal(0).pose).toBe('inside');
      // The door is open; Ann hops back out and Bob carries her in from short of it.
      p.walkTo(1, 16);
      p.jump(0);
      p.hold(0, -1);
      p.wait(650);
      p.hold(0, 0);
      p.wait(300);
      p.climbOn(0, 1);
      // She shuffles to the front of his head, so she is the first to reach the door.
      p.hold(0, 1);
      p.wait(TICK_MS * 2);
      p.hold(0, 0);
      expect(p.pal(0).x).toBeGreaterThan(p.pal(1).x);
      p.hold(1, 1);
      until(p, () => p.pal(1).pose === 'inside', () => expect(p.pal(0).pose).not.toBe('inside'));
      // He is through and she is not: she drops to the floor first.
      expect(p.pal(0).pose).toBe('jump');
      p.wait(500);
      p.walkTo(0, 21.5);
      expect(p.pal(0).pose).toBe('inside');
    });
  });

  it('puts a player back from the water beside a friend who has taken their spot, not inside them', () => {
    two((g, p) => {
      solve[0]!(g, p);
      p.wait(3_000);
      // Bob jumps for the pit from its edge and Ann walks up to where he stood.
      p.walkTo(1, 8.6);
      p.walkTo(0, 7.8);
      p.jump(1);
      p.hold(1, 1);
      p.wait(200);
      p.hold(1, 0);
      p.hold(0, 1);
      p.wait(TICK_MS);
      until(p, () => p.pal(1).y > 11.5 || p.pal(1).pose !== 'jump', () => p.pal(0).x >= 8.55 && p.hold(0, 0));
      p.hold(0, 0);
      p.wait(TICK_MS * 2);
      expect(p.pal(1).y).toBe(11);
      expect(apart(g)).toBe(true);
      expect(p.pal(1).x).toBeLessThan(9);
    });
  });

  it('hops out of the door beside a friend standing in the doorway, not inside them', () => {
    playGame(peakPals, ['Ann', 'Bob', 'Cy'], (raw) => {
      const g = raw as Game;
      const p = pilot(g);
      p.walkTo(2, 8.5);
      p.climbOn(1, 2);
      p.hop(1, 1, 300, 250);
      p.walkTo(1, 11.5);
      p.walkTo(1, 21.5);
      p.walkTo(2, 21.5);
      expect([p.pal(1).pose, p.pal(2).pose]).toEqual(['inside', 'inside']);
      // Both come back out for Ann in the same moment.
      p.jump(1);
      p.jump(2);
      p.wait(TICK_MS);
      const [bob, cy] = [p.pal(1), p.pal(2)];
      expect(Math.abs(bob.x - cy.x)).toBeGreaterThanOrEqual(0.69);
    });
  });

  it('does not slide a player who stopped late back off the edge they jumped to, into the water', () => {
    two((g, p) => {
      solve[0]!(g, p);
      p.wait(3_000);
      p.walkTo(1, 8.4);
      // Bob clears the pit and lets go as he lands; the message is 300 ms late.
      p.jump(1);
      p.hold(1, 1);
      until(p, () => p.pal(1).pose === 'jump');
      until(p, () => p.pal(1).pose !== 'jump');
      expect(p.pal(1).x).toBeGreaterThan(11);
      p.hold(1, 0, 300);
      p.wait(1_000);
      // He keeps a foot on the edge he landed on.
      expect(p.pal(1).x).toBeGreaterThan(10.65);
      expect(p.pal(1).y).toBe(11);
    });
  });

  it('tells the TV which plates are held down, one by one', () => {
    two((g, p) => {
      pastPit(g, p);
      // They landed on the first plate. The gate is open, and the plate beyond it is not down.
      expect(g.tv().gateOpen).toBe(true);
      expect(g.tv().pressed).toEqual([0]);
      p.walkTo(1, 13.4);
      expect(g.tv().pressed).toEqual([]);
    });
  });

  it('gives the key back and stops waiting for a player whose phone is away, until they play again', () => {
    two((g, p) => {
      p.walkTo(1, 8.5);
      p.climbOn(0, 1);
      p.hop(0, 1, 300, 250);
      p.walkTo(0, 11.5);
      expect(g.tv().holder).toBe('p1');
      g.connection(0, false);
      p.wait(TICK_MS);
      expect(g.tv().holder).toBeNull();
      expect(p.pal(0).away).toBe(true);
      // Back, their phone reports a thumb that is not down: that is not playing yet.
      g.connection(0, true);
      p.hold(0, 0);
      expect(p.pal(0).away).toBe(true);
      p.hold(0, 1);
      p.wait(TICK_MS);
      expect(p.pal(0).away).toBe(false);
    });
    playGame(peakPals, ['Ann', 'Bob', 'Cy'], (raw) => {
      const g = raw as Game;
      const p = pilot(g);
      p.walkTo(2, 8.5);
      p.climbOn(1, 2);
      p.hop(1, 1, 300, 250);
      p.walkTo(1, 11.5);
      g.connection(0, false);
      p.walkTo(1, 21.5);
      p.walkTo(2, 21.5);
      // Ann's phone is away: the two who are playing move on, and she is at the next start when she is back.
      expect(g.tv().phase).toBe('clear');
      p.wait(3_000);
      expect(g.tv().level).toBe(1);
      expect(Object.keys(g.tv().pals)).toHaveLength(3);
    });
  });

  it('ends when the time is up, with what the team has so far', () => {
    const game = two((g, p) => {
      solve[0]!(g, p);
      p.wait(GAME_MS);
    });
    expect(game.scores!.p1).toBeGreaterThanOrEqual(LEVEL_POINTS);
  });

  it('brings back a crate pushed the wrong way, on every level with one: the way back ends in water', () => {
    for (const [level, map] of PARSED.entries()) {
      if (!map.crate) continue;
      const [x, y] = map.crate;
      // Left along the ground the crate stands on, until the ground ends or something stands in the way.
      let end = x;
      while (end > 0 && map.solid[y + 1]![end - 1] && !map.solid[y]![end - 1] && !map.gates.some(([gx, gy]) => gx === end - 1 && gy === y)) end--;
      expect(end > 0 && !map.solid[y]![end - 1] && map.water.some(([wx]) => wx === end - 1), LEVELS[level]!.name).toBe(true);
    }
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
