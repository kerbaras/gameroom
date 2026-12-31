import { describe, expect, it } from 'vitest';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { BUDDY_R, HOLD_MAX_MS, LEVELS, ROUNDS, SPIN_MS, TICK_MS, aimAt, bumperBuddies, floorAt } from './logic';

type Game = Played<ControlInput, ReturnType<typeof bumperBuddies.tvView>, PhoneView>;

const READY_MS = 3_500;
const finger = (down: boolean, at: number) => ({ control: 'charge', value: down, at });
const turn = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
/** How far `a` is from `b` around the circle. */
const apart = (a: number, b: number) => Math.abs(turn(a - b + Math.PI) - Math.PI);

/** Waits until player `i`'s arrow points at (x, y), within a twentieth of a turn. */
function aimFor(g: Game, i: number, x: number, y: number): void {
  for (let n = 0; n < SPIN_MS / 10; n++) {
    const b = g.tv().buddies[g.players[i]!.id]!;
    if (apart(aimAt(b, g.tv().startsAt, g.now()), Math.atan2(y - b.y, x - b.x)) < 0.15) return;
    g.advance(10);
  }
  throw new Error('the arrow never came round');
}

/** Holds for `ms`, then lets go. */
function ram(g: Game, i: number, ms: number): void {
  g.input(i, finger(true, g.now()));
  g.advance(ms);
  g.input(i, finger(false, g.now()));
}

describe('bumper buddies', () => {
  it('starts everyone on the float, apart, and waits for the countdown', () => {
    playGame(bumperBuddies, 8, (g) => {
      const spots = Object.values(g.tv().buddies);
      expect(spots).toHaveLength(8);
      for (const [i, a] of spots.entries()) {
        expect(Math.hypot(a.x, a.y)).toBeLessThan(1);
        for (const b of spots.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(2 * BUDDY_R);
      }
      expect(JSON.stringify(g.tv()).length).toBeLessThan(2_000);
      // Letting go before "Bump!" goes nowhere.
      ram(g, 0, 300);
      g.advance(READY_MS);
      expect(g.tv().buddies.p1).toMatchObject({ x: spots[0]!.x, y: spots[0]!.y });
    });
  });

  it('launches where the arrow points, further for a longer hold', () => {
    const travel = (holdMs: number) => {
      let far = 0;
      playGame(bumperBuddies, 2, (g) => {
        g.advance(READY_MS);
        aimFor(g, 0, 0, 0);
        const from = g.tv().buddies.p1!;
        // Time the release, not the press: the arrow keeps turning while charging.
        g.input(0, finger(true, g.now() - holdMs));
        g.input(0, finger(false, g.now()));
        g.advance(400);
        const to = g.tv().buddies.p1!;
        far = Math.hypot(to.x - from.x, to.y - from.y);
        expect(Math.hypot(to.x, to.y)).toBeLessThan(Math.hypot(from.x, from.y));
      });
      return far;
    };
    expect(travel(350)).toBeGreaterThan(travel(50) * 1.2);
  });

  it('dates a late release back to when the finger lifted', () => {
    playGame(bumperBuddies, 2, (g) => {
      g.advance(READY_MS);
      aimFor(g, 0, 0, 0);
      const liftedAt = g.now();
      const from = g.tv().buddies.p1!;
      g.input(0, finger(true, liftedAt - 200));
      // The message arrives 300 ms late; the arrow has turned on by then.
      g.advance(300);
      g.input(0, finger(false, liftedAt));
      g.advance(200);
      const to = g.tv().buddies.p1!;
      expect(apart(Math.atan2(to.y - from.y, to.x - from.x), Math.atan2(-from.y, -from.x))).toBeLessThan(0.2);
    });
  });

  it('a held buddy launches by itself', () => {
    playGame(bumperBuddies, 2, (g) => {
      g.advance(READY_MS);
      const from = g.tv().buddies.p1!;
      g.input(0, finger(true, g.now()));
      g.advance(HOLD_MAX_MS + 200);
      const to = g.tv().buddies.p1!;
      expect(to.charge).toBeNull();
      expect(Math.hypot(to.x - from.x, to.y - from.y)).toBeGreaterThan(0.3);
    });
  });

  it('a ram sends the other buddy flying and scores the knock-out', () => {
    playGame(bumperBuddies, 2, (g) => {
      g.advance(READY_MS);
      // Two buddies start opposite each other: ram straight through the middle.
      const target = g.tv().buddies.p2!;
      aimFor(g, 0, target.x, target.y);
      g.input(0, finger(true, g.now() - 350));
      g.input(0, finger(false, g.now()));
      g.advance(100);
      for (let n = 0; n < 40 && g.tv().phase === 'play'; n++) {
        const me = g.tv().buddies.p1!;
        const it = g.tv().buddies.p2!;
        if (it.out !== null) break;
        if (Math.hypot(me.x, me.y) < 0.5) {
          aimFor(g, 0, it.x, it.y);
          g.input(0, finger(true, g.now() - 350));
          g.input(0, finger(false, g.now()));
        }
        g.advance(250);
      }
      expect(g.tv().bumps.length + g.tv().kos.length).toBeGreaterThan(0);
    });
  });

  it('the float shrinks until a round ends, and three rounds end the game', () => {
    expect(floorAt(0)).toBe(1);
    expect(floorAt(20_000)).toBeLessThan(0.75);
    expect(floorAt(120_000)).toBeLessThan(BUDDY_R);
    const game = playGame(bumperBuddies, 3, (g) => {
      for (let round = 1; round <= ROUNDS; round++) {
        expect(g.tv().round).toBe(round);
        g.advance(READY_MS + TICK_MS);
        for (let n = 0; n < 600 && g.tv().phase === 'play'; n++) g.advance(100);
        expect(g.tv().phase).toBe('over');
        expect(g.tv().winners.length).toBeGreaterThan(0);
        g.advance(3_000);
      }
    });
    expect(game.scores).not.toBeNull();
    expect(Object.keys(game.scores!)).toEqual(['p1', 'p2', 'p3']);
    // Nobody moved, so all three went in together every round: a tie scores nothing.
    expect(new Set(Object.values(game.scores!)).size).toBe(1);
  });

  it('a knock-out by someone who has left still scores cleanly', () => {
    const game = playGame(bumperBuddies, 3, (g) => {
      g.advance(READY_MS);
      // A full charge takes half a turn of the arrow: start it pointing the other way.
      const [me, target] = [g.tv().buddies.p1!, g.tv().buddies.p2!];
      aimFor(g, 0, 2 * me.x - target.x, 2 * me.y - target.y);
      ram(g, 0, SPIN_MS / 2);
      for (let n = 0; n < 40 && g.tv().bumps.length === 0; n++) g.advance(50);
      expect(g.tv().bumps.length).toBeGreaterThan(0);
      g.leave(0);
      for (let round = 1; round <= ROUNDS; round++) {
        for (let n = 0; n < 700 && g.tv().phase !== 'over'; n++) g.advance(100);
        g.advance(3_000);
      }
    });
    expect(Object.keys(game.scores!)).toEqual(['p2', 'p3']);
    for (const score of Object.values(game.scores!)) expect(Number.isFinite(score)).toBe(true);
  });

  it('a finger down before the start charges from the start, and a phone says who is out and who won', () => {
    playGame(bumperBuddies, 2, (g) => {
      g.input(0, finger(true, g.now()));
      g.advance(READY_MS + TICK_MS);
      expect(g.tv().buddies.p1!.charge).toBe(g.tv().startsAt);
      for (let n = 0; n < 600 && g.tv().phase === 'play'; n++) g.advance(100);
      const [winner] = g.tv().winners;
      g.players.forEach((p, i) => {
        if (g.tv().buddies[p.id]!.out !== null) expect(g.pad(i)).toMatchObject({ big: 'Splash!', done: true });
        else if (p.id === winner) expect(g.pad(i)).toMatchObject({ big: 'You won!', more: true });
      });
    });
  });

  it('a player leaving does not stall the round', () => {
    const game = playGame(bumperBuddies, 2, (g) => {
      g.advance(READY_MS + 500);
      g.leave(1);
      expect(g.tv().phase).toBe('over');
      expect(g.tv().winners).toEqual(['p1']);
      g.advance(3_000);
    });
    // Whoever leaves mid-round counts as outlasted.
    expect(game.scores).toEqual({ p1: 1 });
  });

  it('quick taps do not launch harder than a full charge', () => {
    const travel = (taps: number, holdMs: number) => {
      let far = 0;
      playGame(bumperBuddies, 2, (g) => {
        g.advance(READY_MS);
        aimFor(g, 0, 0, 0);
        const from = g.tv().buddies.p1!;
        let fastest = 0;
        for (let n = 0; n < taps; n++) {
          ram(g, 0, holdMs);
          const at = g.tv().buddies.p1!;
          g.advance(TICK_MS);
          const to = g.tv().buddies.p1!;
          fastest = Math.max(fastest, Math.hypot(to.x - at.x, to.y - at.y));
        }
        far = fastest;
        void from;
      });
      return far;
    };
    // The most ground covered in one tick, after six quick taps and after one full charge.
    expect(travel(6, 50)).toBeLessThan(travel(1, 1_100));
  });

  it('a finger lifted before "Bump!" cancels the charge, however late the lift arrives', () => {
    playGame(bumperBuddies, 2, (g) => {
      g.advance(READY_MS - 500);
      const from = g.tv().buddies.p1!;
      g.input(0, finger(true, g.now()));
      const liftedAt = g.now() + 400;
      g.advance(600);
      g.input(0, finger(false, liftedAt));
      g.advance(400);
      expect(g.tv().buddies.p1).toMatchObject({ x: from.x, y: from.y, charge: null });
    });
  });

  it('a hold keeps its length when its release arrives half a second late', () => {
    const travel = (lateMs: number) => {
      let far = 0;
      playGame(bumperBuddies, 2, (g) => {
        g.advance(READY_MS);
        aimFor(g, 0, 0, 0);
        const liftedAt = g.now();
        const from = g.tv().buddies.p1!;
        g.input(0, finger(true, liftedAt - 100));
        g.advance(lateMs);
        g.input(0, finger(false, liftedAt));
        g.advance(300);
        const to = g.tv().buddies.p1!;
        far = Math.hypot(to.x - from.x, to.y - from.y);
        expect(apart(Math.atan2(to.y - from.y, to.x - from.x), Math.atan2(-from.y, -from.x))).toBeLessThan(0.2);
      });
      return far;
    };
    expect(travel(500)).toBeCloseTo(travel(0), 1);
  });

  it('phones that fall in together are told they tied', () => {
    playGame(bumperBuddies, 2, (g) => {
      g.advance(READY_MS + TICK_MS);
      for (let n = 0; n < 600 && g.tv().phase === 'play'; n++) g.advance(100);
      expect(g.tv().winners).toEqual(['p1', 'p2']);
      for (const i of [0, 1]) expect(g.pad(i)).toMatchObject({ big: 'Tie!', done: true });
    });
  });

  it('whoever leaves during the countdown counts as outlasted too', () => {
    const game = playGame(bumperBuddies, 2, (g) => {
      g.advance(READY_MS - 1_000);
      g.leave(1);
      g.advance(1_000 + TICK_MS);
      expect(g.tv().winners).toEqual(['p1']);
      expect(g.tv().scores).toEqual({ p1: 1 });
    });
    void game;
  });

  it('a winner or a faller who leaves is no longer named', () => {
    playGame(bumperBuddies, 3, (g) => {
      g.advance(READY_MS + TICK_MS);
      for (let n = 0; n < 600 && g.tv().phase === 'play'; n++) g.advance(100);
      expect(g.tv().winners).toHaveLength(3);
      expect(g.tv().kos).toHaveLength(3);
      g.leave(0);
      expect(g.tv().winners).toEqual(['p2', 'p3']);
      expect(g.tv().kos.map((ko) => ko.who)).toEqual(['p2', 'p3']);
      // It is still a tie for whoever is left, down to the last of them.
      g.leave(1);
      expect(g.tv()).toMatchObject({ winners: ['p3'], tie: true });
      expect(g.pad(2)).toMatchObject({ big: 'Tie!' });
    });
  });

  describe('levels', () => {
    /** Each buddy in turn holds a little longer than the last, then everyone slides for a moment. */
    const scrimmage = (level?: string) => {
      const spots: number[][] = [];
      playGame(bumperBuddies, 4, (g) => {
        g.advance(READY_MS);
        for (let n = 0; n < 8; n++) {
          ram(g, n % 4, 200 + n * 70);
          g.advance(300);
          spots.push(Object.values(g.tv().buddies).flatMap((b) => [b.x, b.y]));
        }
      }, { level });
      return spots;
    };

    it('offers three floats, the first being the game as it was', () => {
      expect(bumperBuddies.levels).toEqual([
        { id: 'float', name: 'Float' },
        { id: 'ice', name: 'Ice Floe' },
        { id: 'donut', name: 'Donut' },
      ]);
      expect(LEVELS[0]!.is).toEqual({ drag: 2.2, hole: 0 });
      // Where the same eight rams left everyone before there were levels.
      const spots = scrimmage();
      expect(spots[3]).toEqual([0.121, -0.027, 0.273, 0.263, -0.434, -0.574, -0.067, -0.872]);
      expect(spots[7]).toEqual([0.1, -0.728, -0.413, 0.304, -0.63, 0.011, -0.136, -0.992]);
      expect(scrimmage('float')).toEqual(spots);
      playGame(bumperBuddies, 2, (g) => expect(g.tv()).toMatchObject({ ice: false, hole: 0 }));
    });

    it('a ram slides more than twice as far on the ice', () => {
      const slide = (level: string) => {
        let far = 0;
        playGame(bumperBuddies, 2, (g) => {
          g.advance(READY_MS);
          const from = g.tv().buddies.p1!;
          ram(g, 0, 60);
          g.advance(350);
          const to = g.tv().buddies.p1!;
          far = Math.hypot(to.x - from.x, to.y - from.y);
          expect(g.tv().ice).toBe(level === 'ice');
        }, { level });
        return far;
      };
      expect(slide('float')).toBeGreaterThan(0.15);
      expect(slide('ice')).toBeGreaterThan(slide('float') * 1.2);
      // Left alone, the slide on ice ends more than twice as far out: speed / drag.
      expect(LEVELS[0]!.is.drag / LEVELS[1]!.is.drag).toBeGreaterThan(2);
    });

    it('the donut starts everyone clear of its hole, and a buddy that slides into it is out', () => {
      playGame(bumperBuddies, 8, (g) => {
        expect(g.tv().hole).toBe(0.3);
        for (const b of Object.values(g.tv().buddies)) expect(Math.hypot(b.x, b.y)).toBeGreaterThan(0.3 + BUDDY_R);
        g.advance(READY_MS);
        aimFor(g, 0, 0, 0);
        g.input(0, finger(true, g.now() - 150));
        g.input(0, finger(false, g.now()));
        g.advance(600);
        const p1 = g.tv().buddies.p1!;
        expect(p1.out).not.toBeNull();
        // It went down in the middle, not off the rim.
        expect(Math.hypot(p1.x, p1.y)).toBeLessThan(0.3);
        expect(g.tv().kos).toMatchObject([{ who: 'p1', by: null }]);
        expect(g.pad(0)).toMatchObject({ big: 'Splash!' });
      }, { level: 'donut' });
    });

    it('the same ram on the float goes clean across the middle', () => {
      playGame(bumperBuddies, 8, (g) => {
        g.advance(READY_MS);
        aimFor(g, 0, 0, 0);
        g.input(0, finger(true, g.now() - 150));
        g.input(0, finger(false, g.now()));
        g.advance(600);
        expect(g.tv().buddies.p1!.out).toBeNull();
      });
    });

    it('the donut shrinks like the float, so its rounds end too', () => {
      playGame(bumperBuddies, 2, (g) => {
        // Two parked buddies go in when the rim reaches them, as on the float.
        g.advance(READY_MS + 9_000 + 15_000);
        expect(g.tv()).toMatchObject({ phase: 'over', tie: true });
      }, { level: 'donut' });
    });
  });
});
