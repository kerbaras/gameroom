import { describe, expect, it } from 'vitest';
import { AWAY_MS } from '@tapup/engine';
import { playGame } from '@tapup/engine/testing';
import { JUMP_SPEED, LAPS, REWIND_MS, TICK_MS, licenseToCrash } from './logic';
import { CELL, Surface, TRACKS, WORLD_H, WORLD_W, cellAt, type Pt, type Track } from './track';

/** The circuit the game has always had: what is not said to be on another is on this one. */
const [LAGOON_LOOP] = TRACKS as [Track, ...Track[]];
const { crates: CRATES, surfaceAt } = LAGOON_LOOP;
const RAMP = LAGOON_LOOP.jump!.ramp;

type Game = Parameters<Parameters<typeof playGame<unknown, Parameters<typeof licenseToCrash.onInput>[3], ReturnType<typeof licenseToCrash.tvView>, ReturnType<typeof licenseToCrash.padView>>>[2]>[0];

/** The lane the traffic leaves free. */
const insideOf = ({ loop }: Track): Pt[] =>
  loop.map(([x, y], i) => {
    const [nx, ny] = loop[(i + 1) % loop.length]!;
    const a = Math.atan2(ny - y, nx - x);
    return [x - Math.sin(a) * 2.6, y + Math.cos(a) * 2.6];
  });
const INSIDE = insideOf(LAGOON_LOOP);

const car = (g: Game, i = 0) => g.tv().cars[i]!;
/** The seat a player holds right now. */
const seat = (g: Game, player: number) => g.pad(player)!.seat;

const steer = (g: Game, player: number, value: number, at = g.now()) => g.input(player, { control: 'steer', value, at });
/** Puts the driver's foot on the gas (1), the brake (-1) or neither. */
function pedal(g: Game, player: number, value: -1 | 0 | 1) {
  g.input(player, { control: 'gas', value: value === 1, at: g.now() });
  g.input(player, { control: 'brake', value: value === -1, at: g.now() });
}

/** Steers car `i` towards the point on `line` a little ahead of it, and keeps the throttle down, or brakes over `most`. */
function chase(g: Game, i: number, crew: number[], line: Pt[], ahead = 4, most = Infinity) {
  const c = car(g, i);
  let nearest = 0;
  line.forEach(([x, y], k) => {
    if (Math.hypot(x - c.x, y - c.y) < Math.hypot(line[nearest]![0] - c.x, line[nearest]![1] - c.y)) nearest = k;
  });
  const [tx, ty] = line[(nearest + ahead) % line.length]!;
  const off = Math.atan2(Math.sin(Math.atan2(ty - c.y, tx - c.x) - c.a), Math.cos(Math.atan2(ty - c.y, tx - c.x) - c.a));
  for (const p of crew) {
    if (seat(g, p) !== 'pedals') steer(g, p, Math.max(-1, Math.min(1, off * 2.5)));
    // Lifting off in the tight bends keeps the car on the tarmac.
    if (seat(g, p) === 'pedals') pedal(g, p, c.v > most ? -1 : Math.abs(off) > 0.5 && c.v > 20 ? 0 : 1);
  }
}

/** A crew that follows `line` round, braking over a speed: call it each tick. `at()` is how far round the line it has come. */
function follower(g: Game, i: number, crew: number[], line: Pt[]) {
  const far = (k: number) => Math.hypot(line[k % line.length]![0] - car(g, i).x, line[k % line.length]![1] - car(g, i).y);
  let at = line.reduce((best, _, k) => (far(k) < far(best) ? k : best), 0);
  return Object.assign(
    (most: number) => {
      // Only forwards from where it was: where the road crosses itself, the other road is as near.
      for (let k = at; k < at + 6; k++) if (far(k) < far(at)) at = k;
      chase(g, i, crew, [line[(at + 4) % line.length]!], 0, most);
    },
    { at: () => at },
  );
}

/** Drives until `done`, at most `ms`. */
function driveUntil(g: Game, ms: number, done: () => boolean, each: () => void) {
  for (let t = 0; t < ms && !done() && !g.scores; t += TICK_MS) {
    each();
    g.advance(TICK_MS);
  }
}

describe('License to Crash', () => {
  it('pairs neighbours into cars, and an odd player drives alone', () => {
    playGame(licenseToCrash, 5, (g) => {
      expect(g.tv().cars.map((c) => [c.wheel, c.pedals])).toEqual([['p1', 'p2'], ['p3', 'p4'], ['p5', null]]);
      expect([0, 1, 4].map((p) => seat(g, p))).toEqual(['wheel', 'pedals', 'solo']);
    });
  });

  it.each<[string, Pt]>([
    ['left', [-40, 20]],
    ['right', [WORLD_W + 40, 30]],
    ['top', [110, -40]],
    ['bottom', [40, WORLD_H + 40]],
  ])('a car driven at the %s of the screen stops with all of it in view', (side, target) => {
    playGame(licenseToCrash, 2, (g) => {
      for (let t = 0; t < 20_000; t += TICK_MS) {
        chase(g, 0, [0, 1], [target], 0);
        g.advance(TICK_MS);
      }
      const { x, y } = car(g);
      // A car is drawn 14 wide, and its crew's heads stand 5 above its place and its wheels 2 below.
      const room = { left: x - 7, right: WORLD_W - x - 7, top: y - 5, bottom: WORLD_H - y - 2 };
      expect(Math.min(...Object.values(room))).toBeGreaterThanOrEqual(0);
      expect(room[side as keyof typeof room]).toBeLessThan(2);
    });
  });

  it('a lone driver starts at the front, so their rolling car does not shunt a parked one', () => {
    playGame(licenseToCrash, 3, (g) => {
      const parked = car(g, 0).x;
      expect(car(g, 1).x).toBeGreaterThan(parked);
      g.advance(8_000);
      expect(car(g, 0).x).toBe(parked);
      expect(car(g, 1).x).not.toBe(parked);
    });
  });

  it('only the seat a player holds works, and nothing moves before the lights', () => {
    playGame(licenseToCrash, 2, (g) => {
      pedal(g, 1, 1);
      g.advance(3_900);
      expect(car(g).v).toBe(0);
      g.advance(1_000);
      const rolled = car(g).x;
      expect(car(g).v).toBeGreaterThan(5);
      // The one on the pedals cannot steer, and the one at the wheel has no brake.
      steer(g, 1, 1);
      pedal(g, 0, -1);
      g.advance(500);
      expect(car(g).a).toBe(0);
      expect(car(g).x).toBeGreaterThan(rolled);
      steer(g, 0, 1);
      g.advance(500);
      expect(car(g).a).toBeGreaterThan(0.3);
    });
  });

  it('a crew that follows the road finishes three laps, swapping seats each lap', () => {
    const seats: Array<string | undefined> = [];
    const game = playGame(licenseToCrash, 2, (g) => {
      g.advance(4_000);
      driveUntil(g, 125_000, () => false, () => {
        if (seats.at(-1) !== seat(g, 0)) seats.push(seat(g, 0));
        chase(g, 0, [0, 1], INSIDE);
      });
    });
    expect(seats).toEqual(['wheel', 'pedals', 'wheel']);
    expect(game.scores).toEqual({ p1: 100, p2: 100 });
  });

  it("a pedal let go before a swap but heard after it does not lift the next driver's foot", () => {
    playGame(licenseToCrash, 2, (g) => {
      g.advance(4_000);
      driveUntil(g, 60_000, () => seat(g, 0) === 'pedals', () => chase(g, 0, [0, 1], INSIDE));
      const lifted = g.now() - TICK_MS + 1;
      g.advance(50);
      g.input(0, { control: 'gas', value: true, at: g.now() });
      const full = car(g).v;
      g.input(1, { control: 'gas', value: false, at: lifted });
      g.advance(400);
      // Flat out, its speed wavers by half a unit from tick to tick; with the foot lifted it would have lost over three.
      expect(car(g).v).toBeGreaterThan(full - 1);
    });
  });

  it('a lap does not count on the grass beside the line', () => {
    playGame(licenseToCrash, 2, (g) => {
      g.advance(4_000);
      driveUntil(g, 60_000, () => car(g).x > 120, () => chase(g, 0, [0, 1], INSIDE));
      driveUntil(g, 60_000, () => car(g).x < 40 && car(g).y < 30, () => chase(g, 0, [0, 1], INSIDE));
      // Round the last bend, then straight along the grass below the top straight.
      const below: Pt[] = Array.from({ length: 40 }, (_, k): Pt => [20 + k * 2, 22]);
      driveUntil(g, 20_000, () => car(g).x > 80, () => chase(g, 0, [0, 1], car(g).x < 30 && car(g).y < 22 ? INSIDE : below, 2));
      expect(car(g).x).toBeGreaterThan(80);
      expect(Math.abs(car(g).y - 22)).toBeLessThan(2);
      expect(car(g).lap).toBe(0);
      expect(seat(g, 0)).toBe('wheel');
    });
  });

  it('a driver alone has the throttle held for them and can finish too', () => {
    let shouted = false;
    const game = playGame(licenseToCrash, 3, (g) => {
      g.advance(4_000);
      driveUntil(g, 125_000, () => car(g, 1).lap === 1, () => chase(g, 1, [2], INSIDE));
      // Nobody to swap with: a turn held across the line stays held.
      shouted = !!g.pad(2)!.buzz;
      driveUntil(g, 125_000, () => false, () => chase(g, 1, [2], INSIDE));
    });
    expect(shouted).toBe(false);
    expect(game.scores!.p3).toBe(100);
    // The parked car scores nothing for standing on the grid.
    expect(game.scores!.p1).toBe(0);
  });

  it('a fast car smashes the crates and a slow one is stopped by them', () => {
    const run = (fast: boolean) => {
      let broken = false;
      playGame(licenseToCrash, 2, (g) => {
        g.advance(4_000);
        // Round the first half of the lap, then down onto the dirt.
        driveUntil(g, 30_000, () => car(g).x > 120 && car(g).y > 74, () => chase(g, 0, [0, 1], INSIDE));
        const dirt: Pt[] = Array.from({ length: 40 }, (_, k) => [124 - k * 2, 80]);
        driveUntil(g, 12_000, () => car(g).x < CRATES[0]![0] - 6, () => {
          chase(g, 0, [0, 1], dirt, 3, fast ? Infinity : 12);
          broken ||= g.tv().crates.includes(false);
        });
      });
      return broken;
    };
    expect(run(true)).toBe(true);
    expect(run(false)).toBe(false);
  });

  it('the ramp clears the lagoon at speed and a crawl ends in the water', () => {
    const run = (fast: boolean) => {
      let flew = false;
      let wet = false;
      playGame(licenseToCrash, 2, (g) => {
        g.advance(4_000);
        driveUntil(g, 40_000, () => car(g).x < 30 && car(g).y > 70, () => chase(g, 0, [0, 1], INSIDE));
        const run: Pt[] = Array.from({ length: 30 }, (_, k) => [14, 74 - k * 2]);
        driveUntil(g, 9_000, () => car(g).y < 34 || wet, () => {
          chase(g, 0, [0, 1], run, 3, fast ? Infinity : JUMP_SPEED - 8);
          flew ||= car(g).air;
          wet ||= car(g).wet;
        });
        if (fast) expect(surfaceAt(car(g).x, car(g).y)).not.toBe(Surface.Pond);
        expect(RAMP.y0).toBeGreaterThan(car(g).y);
      });
      return { flew, wet };
    };
    expect(run(true)).toEqual({ flew: true, wet: false });
    expect(run(false)).toEqual({ flew: false, wet: true });
  });

  it('a turn that arrives late is replayed from when the thumb moved', () => {
    const drive = (lateBy: number) =>
      playGame(licenseToCrash, 2, (g) => {
        g.advance(4_000);
        pedal(g, 1, 1);
        g.advance(1_000);
        const pressed = g.now();
        g.advance(lateBy);
        steer(g, 0, 1, pressed);
        g.advance(600 - lateBy);
      }).tv().cars[0]!;
    const onTime = drive(0);
    const late = drive(250);
    expect(late.a).toBeCloseTo(onTime.a, 1);
    expect(Math.hypot(late.x - onTime.x, late.y - onTime.y)).toBeLessThan(0.5);
    // Older than the rewind window, it counts from the edge of the window.
    expect(drive(REWIND_MS + 150).a).toBeLessThan(onTime.a);
  });

  it('a crew mate leaving hands the car to whoever is left', () => {
    const game = playGame(licenseToCrash, 2, (g) => {
      g.advance(4_000);
      g.leave(0);
      expect(seat(g, 1)).toBe('solo');
      driveUntil(g, 125_000, () => false, () => chase(g, 0, [1], INSIDE));
    });
    expect(game.scores).toEqual({ p2: 100 });
    expect(LAPS).toBe(3);
  });

  it.each([
    ['pedals', 1, 0],
    ['wheel', 0, 1],
  ])('a mate drives alone while the phone on the %s stays away, and gives the seat back when it returns', (theirs, away, mate) => {
    playGame(licenseToCrash, 2, (g) => {
      g.advance(4_000);
      pedal(g, 1, 1);
      driveUntil(g, 1_000, () => false, () => chase(g, 0, [0], INSIDE));
      g.connection(away, false);
      // A phone that blinks out keeps its seat.
      g.advance(AWAY_MS - TICK_MS);
      expect([seat(g, 0), seat(g, 1)]).toEqual(['wheel', 'pedals']);
      g.advance(2 * TICK_MS);
      expect(seat(g, mate)).toBe('solo');
      // Both of them still ride in it on the TV.
      expect(car(g)).toMatchObject({ wheel: g.players[mate]!.id, pedals: g.players[away]!.id });
      const from = car(g);
      driveUntil(g, 8_000, () => false, () => chase(g, 0, [mate], INSIDE));
      expect(Math.hypot(car(g).x - from.x, car(g).y - from.y)).toBeGreaterThan(40);
      g.connection(away, true);
      g.advance(TICK_MS);
      expect([seat(g, away), seat(g, mate)]).toEqual([theirs, theirs === 'wheel' ? 'pedals' : 'wheel']);
      expect(car(g)).toMatchObject({ wheel: 'p1', pedals: 'p2' });
      // The pedals are a player's again: with no foot on them the car slows down.
      const fast = car(g).v;
      g.advance(1_000);
      expect(car(g).v).toBeLessThan(fast);
    });
  });

  it('a mate drives alone from the lights when the other phone was away before the game began', () => {
    playGame(licenseToCrash, 2, (g) => {
      g.advance(4_000 + TICK_MS);
      expect(seat(g, 0)).toBe('solo');
      g.advance(2_000);
      expect(car(g).v).toBeGreaterThan(20);
      g.connection(1, true);
      g.advance(TICK_MS);
      expect([seat(g, 0), seat(g, 1)]).toEqual(['wheel', 'pedals']);
    }, { offline: [1] });
  });

  it('leaves the seats alone when both phones of a car are away', () => {
    playGame(licenseToCrash, 2, (g) => {
      g.advance(4_000);
      g.connection(0, false);
      g.connection(1, false);
      g.advance(AWAY_MS + 1_000);
      expect(car(g)).toMatchObject({ wheel: 'p1', pedals: 'p2', v: 0 });
    });
  });

  it('offers three circuits with more traffic on each, and races the first when the level is not one it has', () => {
    expect(licenseToCrash.levels).toEqual([
      { id: 'loop', name: 'Lagoon Loop' },
      { id: 'eight', name: 'Figure Eight' },
      { id: 'dirt', name: 'Dirt Track' },
    ]);
    expect(TRACKS.map((track) => track.trafficCount)).toEqual([3, 4, 5]);
    for (const level of [undefined, 'ice']) expect(playGame(licenseToCrash, 2, () => {}, { level }).tv().track).toBe('loop');
    expect(playGame(licenseToCrash, 2, () => {}, { level: 'dirt' }).tv()).toMatchObject({ track: 'dirt', crates: [true, true, true, true, true, true] });
  });

  it('a race saved before there were circuits goes on round Lagoon Loop, to the finish', () => {
    let saved: ReturnType<Game['save']> = null;
    let at = 0;
    playGame(licenseToCrash, 2, (g) => {
      g.advance(4_000);
      driveUntil(g, 60_000, () => car(g).lap === 1, () => chase(g, 0, [0, 1], INSIDE));
      saved = structuredClone(g.save());
      at = g.now();
    });
    // As the build before stored it: no circuit on the race, no level on the game.
    const old = saved!.state as { level?: string; world: { map: { track?: string } } };
    delete old.level;
    delete old.world.map.track;
    const game = playGame(licenseToCrash, saved!, (g) => {
      g.advance(TICK_MS);
      expect(g.tv()).toMatchObject({ track: 'loop', crates: [true, true, true] });
      expect(car(g).lap).toBe(1);
      driveUntil(g, 125_000, () => false, () => chase(g, 0, [0, 1], INSIDE));
    }, { startAt: at });
    expect(game.tv().cars[0]).toMatchObject({ lap: LAPS, done: true });
    expect(game.scores).toEqual({ p1: 100, p2: 100 });
  });

  it.each(TRACKS)('on $name the grid is on the road with no traffic on it, and a crew that follows the road finishes three laps', (track) => {
    const game = playGame(licenseToCrash, 8, (g) => {
      for (const { x, y } of g.tv().cars) {
        expect(track.surfaceAt(x, y)).toBe(Surface.Road);
        for (let i = 0; i < track.trafficCount; i++) expect(Math.hypot(track.trafficAt(i, 0).x - x, track.trafficAt(i, 0).y - y)).toBeGreaterThan(20);
      }
      g.advance(4_000);
      driveUntil(g, 125_000, () => false, () => chase(g, 0, [0, 1], insideOf(track)));
    }, { level: track.id });
    expect(game.tv().cars[0]).toMatchObject({ lap: LAPS, done: true, place: 1 });
    expect(game.scores!.p1).toBeGreaterThanOrEqual(100);
  });

  it.each(TRACKS)('on $name every step along the road leaves less of it to the next checkpoint', ({ loop, checkpoints, toGo }) => {
    const nearest = (cp: Pt) => loop.reduce((best, [x, y], i) => (Math.hypot(x - cp[0], y - cp[1]) < Math.hypot(loop[best]![0] - cp[0], loop[best]![1] - cp[1]) ? i : best), 0);
    checkpoints.forEach((from, n) => {
      const next = (n + 1) % checkpoints.length;
      const end = nearest(checkpoints[next]!) + (nearest(checkpoints[next]!) < nearest(from) ? loop.length : 0);
      const left = (i: number) => toGo(...loop[i % loop.length]!, next);
      for (let i = nearest(from) + 1; i < end - 1; i++) expect(left(i + 1), `to checkpoint ${next} at ${loop[i % loop.length]}`).toBeLessThan(left(i));
    });
  });

  it.each([
    { track: TRACKS[0]!, most: 19.3 },
    { track: TRACKS[1]!, most: 12 },
    { track: TRACKS[2]!, most: 16 },
  ])('on $track.name the crew in front on the road is shown in front all the way round, also where the road turns away from the next checkpoint', ({ track, most }) => {
    playGame(licenseToCrash, 4, (g) => {
      const line = insideOf(track);
      const front = follower(g, 0, [0, 1], line);
      const behind = follower(g, 1, [2, 3], line);
      g.advance(4_000);
      driveUntil(g, 60_000, () => car(g).lap === 1, () => {
        front(20);
        behind(most);
        expect(front.at(), 'the crew in front stays in front').toBeGreaterThanOrEqual(behind.at());
        // Off the grid they are side by side.
        if (front.at() > behind.at()) expect(car(g).place, `at ${car(g).x}, ${car(g).y} with the other at ${car(g, 1).x}, ${car(g, 1).y}`).toBe(1);
      });
      expect(car(g).lap).toBe(1);
    }, { level: track.id });
  });

  it('on Dirt Track a car on the crate run is in front of one on the road round with further to drive, though that one is nearer the checkpoint', () => {
    const { toGo, checkpoints } = TRACKS[2]!;
    const [run, road, to] = [cellAt(5, 4), cellAt(4, 2), checkpoints[4]!];
    const near = ([x, y]: Pt) => Math.hypot(x - to[0], y - to[1]);
    expect(near(road)).toBeLessThan(near(run));
    expect(toGo(...run, 4)).toBeCloseTo(3 * CELL);
    expect(toGo(...road, 4)).toBeGreaterThan(3.5 * CELL);
  });

  it.each(TRACKS)('on $name a car still racing when the time is up scores the same for each lap it did', (track) => {
    const game = playGame(licenseToCrash, 2, (g) => {
      g.advance(4_000);
      driveUntil(g, 125_000, () => car(g).lap === 1, () => chase(g, 0, [0, 1], insideOf(track)));
      expect(car(g).lap).toBe(1);
      // They stop just over the line, and sit there until the time is up.
      const feet = [0, 1].find((p) => seat(g, p) === 'pedals')!;
      pedal(g, feet, -1);
      g.advance(600);
      pedal(g, feet, 0);
      g.advance(125_000);
    }, { level: track.id });
    expect(game.scores!.p1).toBe(16);
  });

  it('on Figure Eight a car that turns at the crossing instead of going round the far loop gets no lap for it', () => {
    const [, eight] = TRACKS as [Track, Track];
    playGame(licenseToCrash, 2, (g) => {
      const inside = insideOf(eight);
      g.advance(4_000);
      // Down from the top straight to the crossing, then west along the road back.
      driveUntil(g, 30_000, () => car(g).y > 34 && car(g).x > 100, () => chase(g, 0, [0, 1], inside));
      const back: Pt[] = Array.from({ length: 40 }, (_, k): Pt => [112 - k * 2, 45]);
      driveUntil(g, 20_000, () => car(g).x < 60, () => chase(g, 0, [0, 1], back, 3));
      expect(car(g).x).toBeLessThan(60);
      driveUntil(g, 60_000, () => car(g).x > 90 && car(g).y < 20, () => chase(g, 0, [0, 1], inside));
      expect(car(g).x).toBeGreaterThan(90);
      expect(car(g).lap).toBe(0);
    }, { level: 'eight' });
  });

  it('on Dirt Track the crate run has two rows: a car flat out goes through both, a slower one breaks the first and is stopped by the second', () => {
    const [, , dirt] = TRACKS as [Track, Track, Track];
    const run = (most: number) => {
      let broken = 0;
      let x = 0;
      playGame(licenseToCrash, 2, (g) => {
        g.advance(4_000);
        driveUntil(g, 30_000, () => car(g).x > 120 && car(g).y > 74, () => chase(g, 0, [0, 1], insideOf(dirt)));
        const line: Pt[] = Array.from({ length: 50 }, (_, k) => [124 - k * 2, 77]);
        driveUntil(g, 6_000, () => car(g).x < 50, () => {
          chase(g, 0, [0, 1], line, 3, most);
          broken = Math.max(broken, g.tv().crates.filter((whole) => !whole).length);
        });
        x = car(g).x;
      }, { level: 'dirt' });
      return { rows: [broken > 0, x < 50] };
    };
    expect(run(Infinity)).toEqual({ rows: [true, true] });
    expect(run(21)).toEqual({ rows: [true, false] });
  });
});
