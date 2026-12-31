import { describe, expect, it } from 'vitest';
import { playGame, type Played } from '@tapup/engine/testing';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { FALL_MS, FALL_PX, FIELD, GRACE_MS, GROUND_PX, LANES, LEVELS, NIGHTS, ROW_PX, SPEED, STALE_MS, TOP_PX, drawnX, dropX, dropY, starScoop, touches, type Drop, type NightId } from './logic';

type Game = Played<ControlInput, ReturnType<typeof starScoop.tvView>, PhoneView>;

const READY_MS = 4_000;
const STAR = 0;
const ROCK = 2;
/** Half a ship, to its wing tips: how close to an edge its middle gets. */
const HULL = 50;
/** How long before its middle reaches the line a star first touches the pilot of a ship under it: 58 px of pilot and 18 of star. */
const TOUCH_MS = ((58 + 18) * FALL_MS) / FALL_PX;

const ship = (g: Game, player: number) => g.tv().ships[g.players[player]!.id]!;
const score = (g: Game, player: number) => ship(g, player).score;
const steer = (g: Game, player: number, value: -1 | 0 | 1, at = g.now()) => g.input(player, { control: 'steer', value, at });
/** Holds a side until the ship is at `x`, to the step. */
function fly(g: Game, player: number, x: number): void {
  const by = x - ship(g, player).x;
  const ms = Math.round((Math.abs(by) / SPEED) * 100) * 10;
  if (!ms) return;
  steer(g, player, by < 0 ? -1 : 1);
  g.advance(ms);
  steer(g, player, 0);
}
/** The first drop of `kind` still at least `ms` from the line, alone in its wave or not, with its index and when it reaches the line. */
function next(g: Game, kind: number, ms = 1_500): { i: number; drop: Drop; at: number } {
  const { startsAt, drops } = g.tv();
  const i = drops.findIndex((d) => d[1] === kind && startsAt + d[2] >= g.now() + ms);
  return { i, drop: drops[i]!, at: startsAt + drops[i]![2] };
}
/** Somewhere to park where nothing of the wave landing with `drop` falls. */
const clearOf = (g: Game, drop: Drop) => {
  const wave = g.tv().drops.filter((d) => Math.abs(d[2] - drop[2]) < 1_200).map((d) => d[0]);
  return (Array.from({ length: LANES }, (_, lane) => lane).find((lane) => wave.every((taken) => Math.abs(taken - lane) > 1))! + 0.5) * 100;
};

describe('star scoop', () => {
  it('lays out a sky that is always reachable and shown ahead of time', () => {
    playGame(starScoop, 2, (g) => {
      const { drops } = g.tv();
      expect(drops.length).toBeGreaterThan(60);
      expect(JSON.stringify(g.tv()).length).toBeLessThan(4_000);
      const stars = drops.filter((d) => d[1] !== ROCK);
      stars.forEach((star, i) => {
        if (i > 0) expect(Math.abs(star[0] - stars[i - 1]![0])).toBeLessThanOrEqual(3);
      });
      // No wave puts two things in one lane, and none fills every lane.
      for (const at of new Set(drops.map((d) => d[2]))) {
        const wave = drops.filter((d) => d[2] === at);
        expect(new Set(wave.map((d) => d[0])).size).toBe(wave.length);
        expect(wave.length).toBeLessThan(LANES);
      }
      expect(drops[0]![2]).toBeLessThan(FALL_MS);
    });
  });

  it('flies for as long as a side is held, and stops when it is let go', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      const from = ship(g, 0).x;
      expect(from).toBe(FIELD / 2);
      steer(g, 0, 1);
      g.advance(100);
      expect(ship(g, 0).x).toBeCloseTo(from + SPEED * 0.1, 0);
      g.advance(150);
      expect(ship(g, 0).x).toBeCloseTo(from + SPEED * 0.25, 0);
      steer(g, 0, 0);
      g.advance(300);
      expect(ship(g, 0).x).toBeCloseTo(from + SPEED * 0.25, 0);
    });
  });

  it('stops at the edges, however long a side is held', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      steer(g, 0, -1);
      g.advance(1_400);
      expect(ship(g, 0).x).toBe(HULL);
      steer(g, 0, 1);
      g.advance(1_400);
      expect(ship(g, 0).x).toBe(FIELD - HULL);
    });
  });

  it('stops a ship whose phone has gone quiet', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      fly(g, 0, HULL);
      steer(g, 0, 1);
      g.advance(STALE_MS + 500);
      const x = ship(g, 0).x;
      expect(x).toBeLessThan(FIELD - HULL);
      g.advance(300);
      expect(ship(g, 0).x).toBe(x);
    });
  });

  it('catches a star the moment the ship touches it, not when it lands', () => {
    playGame(starScoop, 2, (g) => {
      g.advance(READY_MS);
      const star = next(g, STAR, 2_500);
      fly(g, 0, dropX(star.drop));
      fly(g, 1, clearOf(g, star.drop));
      g.advance(star.at - TOUCH_MS - 50 - g.now());
      const before = score(g, 0);
      const other = score(g, 1);
      expect(g.tv().caught[star.i]).toBeUndefined();
      // Still well above the line, the star reaches the pilot's head.
      g.advance(100);
      expect(score(g, 0)).toBe(before + 1);
      expect(g.tv().caught[star.i]).toBeCloseTo(star.at - TOUCH_MS - g.tv().startsAt, -2);
      expect(ship(g, 0).last).toMatchObject({ kind: 'star', points: 1 });
      expect(score(g, 1)).toBe(other);
      // It is gone: nobody catches it again as it would have landed.
      fly(g, 1, dropX(star.drop));
      expect(ship(g, 1).last?.at).not.toBe(ship(g, 0).last!.at);
      expect(g.tv().caught[star.i]).toBe(ship(g, 0).last!.at);
    });
  });

  it('does not catch a star that has fallen past, even from its own column', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      const star = next(g, STAR, 2_500);
      fly(g, 0, clearOf(g, star.drop));
      // Its top is under the hull 150 ms after its middle crosses the line; the ground is further down.
      g.advance(star.at + 150 - g.now());
      const before = score(g, 0);
      fly(g, 0, dropX(star.drop));
      expect(ship(g, 0).x).toBeCloseTo(dropX(star.drop), -1);
      expect(g.tv().caught[star.i]).toBeUndefined();
      expect(score(g, 0)).toBe(before);
    });
  });

  it('catches a star from the side, by flying into it', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      const star = next(g, STAR, 2_500);
      // Level with the hull, 80 ms before the line: 10 px above it.
      const park = dropX(star.drop) + (dropX(star.drop) > FIELD / 2 ? -100 : 100);
      fly(g, 0, park);
      g.advance(star.at - 80 - g.now());
      expect(g.tv().caught[star.i]).toBeUndefined();
      steer(g, 0, park < dropX(star.drop) ? 1 : -1);
      g.advance(40);
      // 100 px apart less the ship's 50 and the star's 18 is 32 px to fly: about 70 ms.
      expect(g.tv().caught[star.i]).toBeUndefined();
      g.advance(60);
      expect(g.tv().caught[star.i]).toBeDefined();
    });
  });

  it('a ship pressed the same way again after a late release flies on, never back', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      const way = ship(g, 0).x < FIELD / 2 ? 1 : -1;
      steer(g, 0, way);
      g.advance(400);
      // The thumb lifted 150 ms before the server heard it, and went down again 80 ms later.
      steer(g, 0, 0, g.now() - 150);
      const stopped = ship(g, 0).x;
      g.advance(30);
      steer(g, 0, way, g.now() - 100);
      for (let was = stopped, i = 0; i < 3; i++, was = ship(g, 0).x) {
        g.advance(50);
        expect((ship(g, 0).x - was) * way).toBeGreaterThan(0);
      }
    });
  });

  it('a rock costs two points, the score never goes below zero, and the TV is told what it took', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      const rock = next(g, ROCK, 2_000);
      fly(g, 0, dropX(rock.drop));
      g.advance(rock.at - 1_000 - g.now());
      // Whatever it scooped on the way there, a rock takes no more than it has.
      const had = score(g, 0);
      expect(had).toBeLessThan(2);
      g.advance(1_000);
      expect(score(g, 0)).toBe(0);
      expect(ship(g, 0).last).toMatchObject({ kind: 'rock', points: -had });
      expect(g.tv().caught[rock.i]).toBeDefined();
      expect(g.pad(0)).toMatchObject({ note: undefined });
    });
  });

  it('buzzes the phone once for a rock', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      const rock = next(g, ROCK, 2_000);
      fly(g, 0, dropX(rock.drop));
      const hitAt = g.tv().startsAt + rock.drop[2] - ((58 + 22) * FALL_MS) / FALL_PX;
      g.advance(hitAt + 60 - g.now());
      expect(g.pad(0)).toMatchObject({ note: 'Crash!', buzz: true });
      g.advance(400);
      expect(g.pad(0).buzz).toBeFalsy();
    });
  });

  it('gives a star to every ship touching it at once, the second flying a row above the first', () => {
    playGame(starScoop, 2, (g) => {
      g.advance(READY_MS);
      const star = next(g, STAR, 3_000);
      fly(g, 0, dropX(star.drop));
      fly(g, 1, dropX(star.drop));
      g.advance(300);
      expect(ship(g, 0).lift).toBe(0);
      expect(ship(g, 1).lift).toBe(ROW_PX);
      g.advance(star.at - g.now());
      // The ship above meets it first and takes it.
      expect(score(g, 1)).toBe(1);
      expect(score(g, 0)).toBe(0);
      // Apart again, it comes back down to the line.
      fly(g, 1, clearOf(g, star.drop));
      g.advance(300);
      expect(ship(g, 1).lift).toBe(0);
    });
    // Two boxes that meet a drop in the same step both have it.
    const drop: Drop = [3, STAR, 1_000];
    expect(touches(330, 0, drop, 1_000 - TOUCH_MS + 10)).toBe(true);
    expect(touches(370, 0, drop, 1_000 - TOUCH_MS + 10)).toBe(true);
    // Beside the pilot there is only air above the hull.
    expect(touches(310, 0, drop, 1_000 - TOUCH_MS + 10)).toBe(false);
  });

  it('stops a ship where it is, never backing it up, when the release arrives late', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      const from = ship(g, 0).x;
      steer(g, 0, 1);
      g.advance(400);
      // The thumb lifted after 200 ms; the internet took another 200 to say so. The TV has shown the ship fly on.
      steer(g, 0, 0, g.now() - 200);
      for (let ms = 0; ms <= 300; ms += 10) {
        expect(ship(g, 0).x).toBeCloseTo(from + SPEED * 0.4, 0);
        g.advance(10);
      }
    });
  });

  it('leaves a ship at the edge it was held against when the release arrives late', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      steer(g, 0, -1);
      g.advance(1_400);
      expect(ship(g, 0).x).toBe(HULL);
      steer(g, 0, 0, g.now() - 200);
      expect(ship(g, 0).x).toBe(HULL);
    });
  });

  it('catches a star that clips a wing tip', () => {
    const drop: Drop = [3, STAR, 1_000];
    // 64 px aside: the star's 18 reach 4 px into the wing tip, level with it.
    expect(touches(350 - 64, 0, drop, 900)).toBe(true);
    expect(touches(350 - 70, 0, drop, 900)).toBe(false);
    // Over the wing tip there is air: a star still above the tip's top is not touched from there.
    expect(touches(350 - 64, 0, drop, 1_000 - (45 * FALL_MS) / FALL_PX)).toBe(false);
    expect(touches(350 - 58, 0, drop, 1_000 - (45 * FALL_MS) / FALL_PX)).toBe(true);
  });

  it('lets a ship fly over a rock whose round edge is clear of the hull', () => {
    const rock: Drop = [3, ROCK, 1_000];
    const down = (px: number) => 1_000 + (px * FALL_MS) / FALL_PX;
    // 10 px under the line its box still reaches 5 px into the hull, as far out as 72 px aside: under the wing tip it is clear.
    expect(touches(350, 0, rock, down(10))).toBe(true);
    expect(touches(350 + 70, 0, rock, down(10))).toBe(true);
    expect(touches(350 + 76, 0, rock, down(10))).toBe(false);
    // 20 px under it the box is clear of the hull, though the picture's round top is not yet off the screen.
    expect(touches(350, 0, rock, down(20))).toBe(false);
  });

  it('keeps what a ship touched touched, though its release arrives late', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      const rock = next(g, ROCK, 2_500);
      // Parked beside the rock's lane, far enough that 60 ms of flight stops short of it and 260 ms does not.
      const side = dropX(rock.drop) > FIELD / 2 ? -1 : 1;
      fly(g, 0, dropX(rock.drop) + side * 140);
      g.advance(rock.at - 300 - g.now());
      steer(g, 0, -side as -1 | 1);
      g.advance(260);
      // The thumb lifted after 60 ms, but the ship flew on into the rock before the server heard, and the TV showed it.
      const touched = g.tv().caught[rock.i];
      const had = score(g, 0);
      expect(touched).toBeDefined();
      steer(g, 0, 0, g.now() - 200);
      const x = ship(g, 0).x;
      g.advance(200);
      expect(g.tv().caught[rock.i]).toBe(touched);
      expect(score(g, 0)).toBe(had);
      expect(ship(g, 0).x).toBe(x);
    });
  });

  it('keeps a touched drop gone until after it would have landed and its effect has played', () => {
    playGame(starScoop, 2, (g) => {
      g.advance(READY_MS);
      const star = next(g, STAR, 3_000);
      // Two ships over each other: the upper one touches the star earliest, well over a second before it would land.
      fly(g, 0, dropX(star.drop));
      fly(g, 1, dropX(star.drop));
      g.advance(star.at - TOUCH_MS - g.now());
      const touched = g.tv().caught[star.i];
      expect(touched).toBeDefined();
      const gone = star.at + (GROUND_PX * FALL_MS) / FALL_PX + 700;
      while (g.now() < gone) {
        g.advance(50);
        expect(g.tv().caught[star.i]).toBe(touched);
      }
      // Then it is forgotten, so the view stays small.
      g.advance(2_000);
      expect(g.tv().caught[star.i]).toBeUndefined();
    });
  });

  it('flies a ship whose press arrived late to where the thumb has steered it, without a jump', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS + 1_000);
      const from = ship(g, 0).x;
      steer(g, 0, -1, g.now() - 150);
      // It is where the TV has shown it, and makes the 72 px up at 1.6 times the speed it is steered at.
      expect(ship(g, 0).x).toBe(from);
      let was = from;
      for (let ms = 0; ms < 400; ms += 50) {
        g.advance(50);
        expect(was - ship(g, 0).x).toBeLessThanOrEqual((1.6 * SPEED) / 20 + 0.01);
        was = ship(g, 0).x;
      }
      expect(was).toBeCloseTo(from - SPEED * 0.55, 0);
    });
  });

  it('gives a star only to a ship that gets to it, however far back its press is dated', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      const star = next(g, STAR, 2_500);
      const side = dropX(star.drop) > FIELD / 2 ? -1 : 1;
      fly(g, 0, dropX(star.drop) + side * 110);
      // The star is level with the hull, 48 px of flight away, and 50 ms from passing under it.
      g.advance(star.at - 50 - g.now());
      const had = score(g, 0);
      steer(g, 0, -side as -1 | 1, g.now() - 150);
      // The press does not put the ship on the star: nothing is touched that the TV did not show touched.
      expect(g.tv().caught[star.i]).toBeUndefined();
      expect(score(g, 0)).toBe(had);
      // It flies there, and the star, still level with the hull, is touched when the ship reaches it.
      g.advance(100);
      expect(g.tv().caught[star.i]).toBeGreaterThan(star.at - g.tv().startsAt - 50);
      expect(score(g, 0)).toBe(had + 1);
    });
  });

  it('does not let a phone date a steer further back than the grace window', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      steer(g, 0, 1);
      g.advance(1_400);
      steer(g, 0, 0);
      g.advance(5_100);
      const from = ship(g, 0).x;
      steer(g, 0, -1, g.now() - 5_000);
      // Once it has made the distance up it is no further on than the window allows.
      g.advance(600);
      expect(ship(g, 0).x).toBeCloseTo(from - (SPEED * (GRACE_MS + 600)) / 1000, 0);
    });
  });

  it('packs eight ships at one wall into rows that stay under the scores and the clock', () => {
    playGame(starScoop, 8, (g) => {
      g.advance(READY_MS);
      for (const wall of [-1, 1] as const) {
        for (let i = 0; i < 8; i++) steer(g, i, wall);
        g.advance(1_400);
        for (let i = 0; i < 8; i++) steer(g, i, wall);
        g.advance(1_400);
        const lifts = g.players.map((_, i) => ship(g, i).lift).sort((a, b) => a - b);
        expect(lifts[0]).toBe(0);
        expect(lifts[7]).toBeLessThanOrEqual(TOP_PX);
        lifts.forEach((lift, i) => i && expect(lift - lifts[i - 1]!).toBeGreaterThanOrEqual(TOP_PX / 7 - 0.5));
      }
    });
  });

  it('keeps ships where they are until the round starts', () => {
    playGame(starScoop, 1, (g) => {
      steer(g, 0, 1);
      g.advance(READY_MS - 100);
      expect(ship(g, 0).x).toBe(FIELD / 2);
    });
  });

  it('draws a ship no further on in one frame than a quick frame allows, however late the frame or the steer', () => {
    // A frame on time: the ship flew 8 px and is drawn there.
    expect(drawnX(300, 308, 16.7)).toBe(308);
    // A steer that arrived late moved the ship 100 px: its picture closes at 1.6 times its speed, 12.8 px in this frame.
    expect(drawnX(300, 400, 16.7)).toBeCloseTo(300 + 1.6 * SPEED * 0.0167, 5);
    expect(drawnX(300, 200, 16.7)).toBeCloseTo(300 - 1.6 * SPEED * 0.0167, 5);
    // A frame 125 ms late, in which the ship flew 60 px: it is drawn 38.4 px on, never the whole way at once.
    expect(drawnX(300, 360, 125)).toBeCloseTo(338.4, 5);
    for (const ms of [50, 80, 125, 400]) expect(Math.abs(drawnX(300, 300 + SPEED * (ms / 1000), ms) - 300)).toBeLessThan(40);
    // It makes the rest up over the frames that follow, and is on the ship again within five of them.
    let x = 338.4;
    let ship = 360;
    for (let frame = 0; frame < 5; frame++) x = drawnX(x, (ship += SPEED * 0.0167), 16.7);
    expect(x).toBeCloseTo(ship, 5);
    // The latest steer there can be moves a ship 168 px, and that is closed smoothly too.
    expect(drawnX(300, 300 + (SPEED * GRACE_MS) / 1000, 16.7)).toBeLessThan(313);
    // A TV that cannot keep up at all still draws the ship within 200 px of where it is.
    expect(drawnX(300, 560, 16.7)).toBe(360);
  });

  it('drops input that fails the schema', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      g.rawInput(0, { control: 'left', value: true, at: g.now() });
      g.rawInput(0, { control: 'steer', value: 3, at: g.now() });
      g.rawInput(0, { control: 'steer', value: 1, at: Infinity });
      g.rawInput(0, 'steer');
      g.advance(200);
      expect(ship(g, 0).x).toBe(FIELD / 2);
    });
  });

  it("ends on its own with each ship's score, without a player who left", () => {
    const game = playGame(starScoop, 3, (g) => {
      g.advance(READY_MS);
      const star = next(g, STAR, 2_500);
      fly(g, 0, dropX(star.drop));
      g.leave(2);
      expect(Object.keys(g.tv().ships)).toEqual(['p1', 'p2']);
      g.advance(star.at - g.now());
      expect(score(g, 0)).toBeGreaterThan(0);
      g.advance(60_000);
    });
    expect(game.scores).not.toBeNull();
    expect(Object.keys(game.scores!)).toEqual(['p1', 'p2']);
  });

  it('starts ships spread across the field', () => {
    playGame(starScoop, 8, (g) => {
      const xs = Object.values(g.tv().ships).map((ship) => ship.x);
      expect(Math.min(...xs)).toBe(HULL);
      expect(Math.max(...xs)).toBe(FIELD - HULL);
      expect(new Set(xs).size).toBe(8);
    });
  });
});

/** Per seed: how many drops, how many rocks, a checksum of the sky, and the chaser's and the idle ship's scores, on main before there were nights. */
const CLEAR_BEFORE = [
  [114, 54, 47724, 22, 0],
  [112, 52, 84573, 27, 0],
  [109, 49, 803532, 15, 0],
  [105, 45, 260168, 19, 0],
  [113, 53, 173413, 34, 0],
  [118, 58, 834235, 9, 3],
];

describe('the nights', () => {
  const SEEDS = [1, 2, 3, 4, 5, 6];
  const HARDER: NightId[] = ['meteors', 'rockfall'];
  /** Flies player one at the next star it can see land, looking only every 150 ms, the way a thumb does; player two never steers. */
  const chase = (night: NightId | undefined, seed: number) =>
    playGame(
      starScoop,
      2,
      (g) => {
        const { drops, startsAt } = g.tv();
        g.advance(READY_MS);
        for (let i = 0; i < 2_000 && !g.scores; i++) {
          const star = drops.find((d) => d[1] !== ROCK && d[2] > g.now() - startsAt - 150);
          const x = ship(g, 0).x;
          const to = star ? dropX(star) : x;
          steer(g, 0, Math.abs(to - x) < 30 ? 0 : to < x ? -1 : 1);
          g.advance(150);
        }
      },
      { seed, level: night },
    );
  const skyOf = (night: NightId, seed: number) => chase(night, seed).tv().drops;
  const waves = (drops: Drop[]) => [...new Set(drops.map((d) => d[2]))].map((at) => drops.filter((d) => d[2] === at));
  /** The length, the rocks and a checksum of a sky, and what the chaser and the idle ship scored under it. */
  const print = (g: ReturnType<typeof chase>) => {
    const { drops } = g.tv();
    const sum = drops.reduce((a, d, i) => (a + (i + 1) * (d[0] * 7 + d[1] * 3 + d[2])) % 1000003, 0);
    return [drops.length, drops.filter((d) => d[1] === ROCK).length, sum, g.scores!.p1, g.scores!.p2];
  };

  it('are the Clear Night, the Meteor Night and the Rock Showers, in that order', () => {
    expect(starScoop.levels).toEqual([
      { id: 'clear', name: 'Clear Night' },
      { id: 'meteors', name: 'Meteor Night' },
      { id: 'rockfall', name: 'Rock Showers' },
    ]);
    expect(LEVELS.map((l) => l.is)).toEqual(Object.keys(NIGHTS));
  });

  it('fly the Clear Night when no night, or one that is not known, was picked', () => {
    for (const seed of SEEDS) {
      const picked = chase('clear', seed);
      for (const other of [undefined, 'nowhere' as NightId]) {
        const g = chase(other, seed);
        expect(g.scores).toEqual(picked.scores);
        expect(g.tv()).toEqual(picked.tv());
      }
    }
  });

  it('keep the Clear Night as the game was: these skies fell, and were scooped, before there were nights', () => {
    expect(SEEDS.map((seed) => print(chase(undefined, seed)))).toEqual(CLEAR_BEFORE);
    expect(NIGHTS.clear.fallMs).toBe(FALL_MS);
  });

  it('drop more rock for every star, faster, the harder the night', () => {
    const rocks = (night: NightId) => SEEDS.reduce((sum, seed) => sum + skyOf(night, seed).filter((d) => d[1] === ROCK).length, 0);
    const stars = (night: NightId) => SEEDS.reduce((sum, seed) => sum + skyOf(night, seed).filter((d) => d[1] !== ROCK).length, 0);
    expect(new Set(['clear', ...HARDER].map((night) => stars(night as NightId))).size).toBe(1);
    expect(rocks('meteors')).toBeGreaterThan(rocks('clear') * 1.5);
    expect(rocks('rockfall')).toBeGreaterThan(rocks('meteors') * 1.2);
    expect(NIGHTS.meteors.fallMs).toBeLessThan(NIGHTS.clear.fallMs);
    expect(NIGHTS.rockfall.fallMs).toBeLessThan(NIGHTS.meteors.fallMs);
  });

  it('keep every sky reachable: a star in each wave within reach of the last, and never a full row', () => {
    for (const night of HARDER) {
      for (const seed of SEEDS) {
        const drops = skyOf(night, seed);
        const stars = drops.filter((d) => d[1] !== ROCK);
        stars.forEach((star, i) => {
          if (i > 0) expect(Math.abs(star[0] - stars[i - 1]![0])).toBeLessThanOrEqual(3);
        });
        for (const wave of waves(drops)) {
          expect(wave.filter((d) => d[1] !== ROCK)).toHaveLength(1);
          expect(new Set(wave.map((d) => d[0])).size).toBe(wave.length);
          expect(wave.length).toBeLessThan(LANES);
        }
        expect(drops[0]![2]).toBeLessThan(NIGHTS[night].fallMs);
      }
    }
  });

  it('send a shower every sixth wave of the Rock Showers only: a wall of rock with the star in a gap two lanes wide', () => {
    for (const seed of SEEDS) {
      for (const night of ['clear', 'meteors'] as const) expect(Math.max(...waves(skyOf(night, seed)).map((w) => w.length))).toBeLessThanOrEqual(4);
      const all = waves(skyOf('rockfall', seed));
      let last = Math.floor(LANES / 2);
      all.forEach((wave, i) => {
        const star = wave.find((d) => d[1] !== ROCK)![0];
        if ((i + 1) % 6 === 0) {
          expect(wave).toHaveLength(LANES - 1);
          const [gap] = Array.from({ length: LANES }, (_, lane) => lane).filter((lane) => wave.every((d) => d[0] !== lane));
          expect(Math.abs(gap! - star)).toBe(1);
          // The gap opens towards where the ships were, unless they were already under the star.
          if (last !== star) expect(Math.sign(gap! - star)).toBe(Math.sign(last - star));
        } else expect(wave.length).toBeLessThanOrEqual(4);
        last = star;
      });
    }
  });

  it('touch a ship where the faster drop is, not where a clear night would have it', () => {
    const drop: Drop = [3, ROCK, 1_000];
    const { fallMs } = NIGHTS.rockfall;
    expect(dropY(drop, 1_000 - fallMs, fallMs)).toBe(-FALL_PX);
    expect(dropY(drop, 1_000, fallMs)).toBe(0);
    // 600 ms out a clear night's rock is down on the pilot's head; the Rock Showers' is still well above it, and falls the rest faster.
    expect(touches(350, 0, drop, 400)).toBe(true);
    expect(touches(350, 0, drop, 400, fallMs)).toBe(false);
    playGame(
      starScoop,
      1,
      (g) => {
        const rock = next(g, ROCK);
        fly(g, 0, dropX(rock.drop));
        g.advance(rock.at - g.now());
        const { last } = ship(g, 0);
        expect(last?.kind).toBe('rock');
        // It reached the pilot's head when a drop falling this fast gets there.
        expect(Math.abs(last!.at - (rock.drop[2] - ((58 + 22) * fallMs) / FALL_PX))).toBeLessThanOrEqual(20);
      },
      { level: 'rockfall' },
    );
  });

  it('are harder: a thumb that chases the stars scores less under them, and still scores', () => {
    const total = (night: NightId) => SEEDS.reduce((sum, seed) => sum + chase(night, seed).scores!.p1!, 0);
    const clear = total('clear');
    for (const night of HARDER) {
      expect(total(night)).toBeLessThan(clear * 0.8);
      expect(total(night)).toBeGreaterThan(SEEDS.length * 4);
    }
  });

  it('tell the phone the same thing on every night', () => {
    const pads = LEVELS.map(({ id }) => {
      let pad: unknown;
      playGame(starScoop, 1, (g) => void (g.advance(READY_MS + 100), (pad = { ...g.pad(0), startsAt: 0, finishAt: 0 })), { level: id });
      return pad;
    });
    expect(pads[1]).toEqual(pads[0]);
    expect(pads[2]).toEqual(pads[0]);
  });
});
