import { describe, expect, it } from 'vitest';
import type { SavedGame } from '@tapup/engine/runtime';
import { playGame } from '@tapup/engine/testing';
import { AIM_MAX, AWAY_MS, BOSS, BOSS_HIT, BOSS_HP, BOUNDS, LABEL_Y, LEVELS, PIVOT, PLAY_MS, POINTS, RADIUS, SECTORS, SHIP_SPEED, SWAP_MS, TALL, TURN_SPEED, WAVES, WAVE_MS, crewSizes, moveFoe, passedWithin, starCrew, stationOf, timeline, type SectorId, type Station } from './logic';

type Input = Parameters<typeof starCrew.onInput>[3];
type Game = Parameters<Parameters<typeof playGame<unknown, Input, ReturnType<typeof starCrew.tvView>, ReturnType<typeof starCrew.padView>>>[2]>[0];
type Way = 'x' | 'y' | 'rot' | 'fire';

const READY = 5_000;
const play = (players: number, script: (g: Game) => void, seed = 1, level?: SectorId) => playGame(starCrew, players, script, { seed, level });
/** The index of the player working `station` on the first ship right now. */
const at = (g: Game, station: Station) =>
  g.players.findIndex((player, i) => g.tv().ships[0]!.crew.includes(player.id) && g.pad(i).seat === station);
/** What the phone sends to move the ship by `v` along or around `way`. The top of the phone is up, where the sky's y and the cannon count down. */
const input = (way: Way, v: number, at: number): Input =>
  way === 'fire'
    ? { control: 'fire', value: true, at }
    : { control: { x: 'strafe', y: 'climb', rot: 'aim' }[way], value: way === 'x' ? v : 0 - v, at };
const send = (g: Game, station: Station, way: Way, v: number, late = 0) => g.input(at(g, station), input(way, v, g.now() - late));

describe('Star Crew', () => {
  it('gives every crew size one station each, and two ships from five players', () => {
    expect([2, 3, 4, 5, 6, 7, 8].map(crewSizes)).toEqual([[2], [3], [4], [3, 2], [3, 3], [4, 3], [4, 4]]);
    expect([0, 1, 2, 3].map((seat) => stationOf(4, seat, 0))).toEqual(['lift', 'strafe', 'aim', 'fire']);
    expect([0, 1, 2].map((seat) => stationOf(3, seat, 0))).toEqual(['lift', 'strafe', 'gun']);
    expect([0, 1].map((seat) => stationOf(2, seat, 0))).toEqual(['steer', 'gun']);
    play(8, (g) => {
      expect(g.tv().ships.map((ship) => ship.crew.length)).toEqual([4, 4]);
      expect(g.tv().ships[1]!.crew).toEqual(g.players.slice(4).map((p) => p.id));
    });
  });

  it('moves everybody one seat along each wave, so each player works every station', () => {
    play(4, (g) => {
      const seats = () => [g.pad(0), g.pad(3)].map(({ seat, use, buzz }) => ({ seat, use, buzz }));
      expect(seats()).toEqual([{ seat: 'lift', use: ['climb'], buzz: false }, { seat: 'fire', use: ['fire'], buzz: false }]);
      g.advance(READY + WAVE_MS + 100);
      expect(seats()).toEqual([{ seat: 'strafe', use: ['strafe'], buzz: true }, { seat: 'lift', use: ['climb'], buzz: true }]);
      g.advance(WAVE_MS + SWAP_MS);
      expect(seats()).toMatchObject([{ seat: 'aim' }, { seat: 'strafe' }]);
    });
    expect(timeline(WAVE_MS - 1)).toMatchObject({ wave: 0, phase: 'play' });
    expect(timeline(WAVE_MS)).toMatchObject({ wave: 1, phase: 'swap', until: WAVE_MS + SWAP_MS });
    expect(timeline(PLAY_MS)).toMatchObject({ phase: 'over' });
  });

  it('lets a player work only their own station', () => {
    play(4, (g) => {
      const y = g.tv().ships[0]!.y;
      g.advance(READY + 500);
      send(g, 'fire', 'y', -1);
      send(g, 'lift', 'x', 1);
      send(g, 'aim', 'fire', 1);
      g.advance(300);
      expect(g.tv().ships[0]).toMatchObject({ y, dx: 0, dy: 0 });
      expect(g.tv().bolts).toEqual([]);
      send(g, 'lift', 'y', -1);
      send(g, 'strafe', 'x', 1);
      send(g, 'aim', 'rot', 1);
      send(g, 'fire', 'fire', 1);
      g.advance(400);
      const ship = g.tv().ships[0]!;
      expect(ship).toMatchObject({ dx: 1, dy: -1, rot: 1 });
      expect(ship.y).toBeLessThan(y);
      expect(ship.a).toBeGreaterThan(0);
      expect(g.tv().bolts).toHaveLength(1);
    });
  });

  it('never moves the ship or the cannon by a jump, forward or back, however late a press or a release arrives', () => {
    for (const [station, way, of, speed] of [['strafe', 'x', 'x', SHIP_SPEED], ['aim', 'rot', 'a', TURN_SPEED]] as const) {
      for (const press of [0, 150, 1_000]) {
        for (const release of [0, 150, 1_000]) {
          play(4, (g) => {
            g.advance(READY + 500);
            const [i, pressed] = [at(g, station), g.now()];
            let was = g.tv().ships[0]![of];
            const watch = (until: number) => {
              while (g.now() < until) {
                g.advance(50);
                const is = g.tv().ships[0]![of];
                expect(is - was).toBeGreaterThanOrEqual(0);
                expect(is - was).toBeLessThan(speed * 0.1 + 0.011);
                was = is;
              }
            };
            watch(pressed + press);
            g.input(i, input(way, 1, pressed));
            watch(Math.max(g.now(), pressed + 300 + release));
            g.input(i, input(way, 0, pressed + 300));
            watch(g.now() + 1_000);
            expect(g.tv().ships[0]).toMatchObject({ dx: 0, rot: 0 });
          });
        }
      }
    }
  });

  it('drops a press that arrives after its own release, and lets go for a phone that drops out', () => {
    play(4, (g) => {
      g.advance(READY + 200);
      const lift = at(g, 'lift');
      g.input(lift, input('y', 0, g.now()));
      g.input(lift, input('y', 1, g.now() - 50));
      g.advance(300);
      expect(g.tv().ships[0]!.dy).toBe(0);
      send(g, 'lift', 'y', 1);
      g.advance(1_000);
      expect(g.tv().ships[0]!.dy).toBe(1);
      g.connection(lift, false);
      expect(g.tv().ships[0]!.dy).toBe(0);
      expect(g.tv().ships[0]!.y).toBeLessThanOrEqual(BOUNDS.y1);
    });
  });

  it('fires every tap the cannon has cooled for, wherever the taps fall between two steps of the sky', () => {
    for (const offset of [0, 10, 20, 30, 40]) {
      play(4, (g) => {
        g.advance(READY + 500 + offset);
        send(g, 'fire', 'fire', 1);
        g.advance(170);
        send(g, 'fire', 'fire', 1);
        expect(g.tv().bolts).toHaveLength(2);
        g.advance(100);
        send(g, 'fire', 'fire', 1);
        expect(g.tv().bolts).toHaveLength(2);
      });
    }
  });

  it('counts a hit when a bolt crosses a foe between two steps', () => {
    // 0.7 past the foe now, 0.7 short of it a step ago: neither end is within 0.6, the flight between them is.
    expect(passedWithin(0.7, 0, 1.4, 0, 0.6)).toBeCloseTo(0.93, 2);
    expect(passedWithin(0.7, 0.7, 1.4, 0, 0.6)).toBe(-1);
    expect(passedWithin(0.5, 0, 0, 0, 0.6)).toBe(0);
    expect(passedWithin(2, 0, 1, 0, 0.6)).toBe(-1);
    // Of two foes on the way, the one whose edge was reached first is further back, wherever their middles are.
    expect(passedWithin(0.5, 0, 1.4, 0, 0.6)).toBeGreaterThan(passedWithin(0.6, 0, 1.4, 0, 0.1));
  });

  it('keeps the cannon inside its arc', () => {
    play(2, (g) => {
      g.advance(READY + 200);
      for (let i = 0; i < 8; i++) {
        send(g, 'gun', 'rot', -1);
        g.advance(400);
      }
      expect(g.tv().ships[0]!.a).toBe(-AIM_MAX);
    });
  });

  /**
   * A crew that plays properly: flies level with the nearest target, points at it and keeps firing.
   * Returns what it pressed and when, so the same presses can be sent again over a slower link.
   */
  function crew(g: Game) {
    const pressed: Array<{ i: number; input: Input }> = [];
    const press = (station: Station, way: Way, v: number) => {
      const i = at(g, station);
      if (i < 0) return;
      pressed.push({ i, input: input(way, v, g.now()) });
      g.input(i, pressed.at(-1)!.input);
    };
    while (g.scores === null) {
      const ship = g.tv().ships[0]!;
      const target = g.tv().foes.filter((f) => f[1] !== 3 && f[2]! > ship.x + 1).sort((a, b) => a[2]! - b[2]!)[0];
      const rock = g.tv().foes.find((f) => f[1] === 3 && Math.abs(f[3]! - ship.y) < 1.6 && f[2]! > ship.x - 2 && f[2]! < ship.x + 5);
      const dy = rock ? (rock[3]! > ship.y ? -1 : 1) : target ? Math.sign(Math.round((target[3]! - (ship.y - 0.6)) * 2)) : 0;
      const aim = target ? Math.atan2(target[3]! - (ship.y - 0.62), target[2]! - ship.x) : 0;
      const gunner = at(g, 'aim') >= 0 ? 'aim' : 'gun';
      press(at(g, 'lift') >= 0 ? 'lift' : 'steer', 'y', dy);
      press(gunner, 'rot', Math.abs(aim - ship.a) < 0.06 ? 0 : Math.sign(aim - ship.a));
      press(gunner === 'aim' ? 'fire' : 'gun', 'fire', 1);
      g.advance(100);
    }
    return pressed;
  }

  it('tells the results which ship each player crewed, those who left included', () => {
    const one = play(3, (g) => {
      while (g.scores === null) g.advance(500);
    });
    expect(one.teams).toEqual({ p1: 0, p2: 0, p3: 0 });
    const two = play(6, (g) => {
      g.advance(5_000);
      g.leave(5);
      while (g.scores === null) g.advance(500);
    });
    expect(two.teams).toEqual({ p1: 0, p2: 0, p3: 0, p4: 1, p5: 1, p6: 1 });
  });

  it.each([2, 3, 4])('a crew of %i that works together scores, and everyone aboard gets the ship\'s score', (players) => {
    const game = play(players, (g) => void crew(g));
    const scores = Object.values(game.scores!);
    expect(scores).toHaveLength(players);
    expect(new Set(scores).size).toBe(1);
    expect(scores[0]).toBeGreaterThan(300);
  });

  it('does not pull a ship off the wall when a late release arrives', () => {
    play(4, (g) => {
      g.advance(READY + 200);
      send(g, 'lift', 'y', 1);
      g.advance(1_200);
      expect(g.tv().ships[0]!.y).toBe(BOUNDS.y1);
      send(g, 'lift', 'y', 0, 300);
      expect(g.tv().ships[0]!.y).toBe(BOUNDS.y1);
    });
  });

  it('the same presses score about the same when the internet delivers them late', () => {
    const lags = [100, 200, 300];
    const all = { onTime: 0, late: lags.map(() => 0) };
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      let pressed: ReturnType<typeof crew> = [];
      const onTime = Object.values(play(4, (g) => void (pressed = crew(g)), seed).scores!)[0]!;
      const late = (lag: number) => Object.values(play(4, (g) => {
        for (const { i, input } of pressed) {
          if (input.at + lag > g.now()) g.advance(input.at + lag - g.now());
          if (g.scores === null) g.input(i, input);
        }
        while (g.scores === null) g.advance(500);
      }, seed).scores!)[0]!;
      // Shorter than one step of the sky costs nothing at all.
      expect(late(40)).toBe(onTime);
      all.onTime += onTime;
      lags.forEach((lag, i) => (all.late[i]! += late(lag)));
    }
    // Longer, and this crew, which does not look at the TV, dodges where it no longer is: that costs some bumps.
    for (const score of all.late) expect(score).toBeGreaterThan(all.onTime * 0.7);
  });

  it('a ship nobody flies gets hit, loses points but never goes below zero, and the game still ends on time', () => {
    const game = play(2, (g) => {
      let hits = -1;
      while (g.scores === null) {
        g.advance(500);
        hits = Math.max(hits, g.tv().ships[0]?.hitAt ?? -1);
        expect(g.tv().ships[0]!.score).toBeGreaterThanOrEqual(0);
      }
      expect(hits).toBeGreaterThan(0);
      expect(g.now()).toBeLessThanOrEqual(1_000_000 + READY + PLAY_MS + 3_000);
    });
    expect(game.scores).toEqual({ p1: 0, p2: 0 });
  });

  it('closes the seats up when a player leaves, and drops a ship whose crew is gone', () => {
    const game = play(5, (g) => {
      g.advance(READY + 1_000);
      g.leave(0);
      expect(g.tv().ships.map((ship) => ship.crew.length)).toEqual([2, 2]);
      expect([g.pad(1).seat, g.pad(2).seat]).toEqual(['steer', 'gun']);
      g.leave(3);
      g.leave(4);
      expect(g.tv().ships).toHaveLength(1);
      g.leave(1);
      // One player left: they fly, and the cannon fires by itself.
      expect(g.pad(2).seat).toBe('steer');
      g.advance(2_000);
      expect(g.tv().bolts.length).toBeGreaterThan(0);
      g.advance(PLAY_MS);
    });
    expect(Object.keys(game.scores!)).toEqual(['p3']);
  });

  it('ends in peace when the last crew leaves in the middle of a wave', () => {
    // A quarter of the last wave is darts, which aim at a ship: some of these seeds send one during the outro.
    for (let seed = 1; seed <= 20; seed++) {
      const game = play(2, (g) => {
        g.advance(READY + 2 * (WAVE_MS + SWAP_MS) + 5_000);
        g.leave(0);
        g.leave(1);
        g.advance(3_000);
      }, seed);
      expect(game.scores).toEqual({});
    }
  });

  it('counts every tap and the whole of a hold that a stall on the wifi delivered a second late', () => {
    play(3, (g) => {
      g.advance(READY + 500);
      const saved = g.save()! as SavedGame<{ world: { map: { foes: unknown[]; nextSpawn: number; ships: Array<{ y: number }> } } }>;
      const sky = saved.state.world.map;
      sky.nextSpawn = Infinity;
      // It stands in the way of the cannon, and takes all four shots.
      sky.foes = [{ id: 99, k: 1, x: 8, y: sky.ships[0]!.y + PIVOT.y, vx: 0, vy: 0, hp: 4 }];
      playGame(starCrew, saved, (later) => {
        const [gun, tapped] = [at(g, 'gun'), later.now()];
        later.advance(1_000);
        for (const after of [0, 220, 440, 660]) later.input(gun, input('fire', 1, tapped + after));
        later.advance(200);
        expect(later.tv().foes).toEqual([]);
      }, { startAt: g.now() });
    });
    /** How far the ship flew on a hold of 300 ms, when the press and the release each arrive this late. */
    const flown = (press: number, release: number) => {
      let far = 0;
      play(4, (g) => {
        g.advance(READY + 500);
        const [strafe, from, pressed] = [at(g, 'strafe'), g.tv().ships[0]!.x, g.now()];
        g.advance(press);
        g.input(strafe, input('x', 1, pressed));
        g.advance(300 + release - press);
        g.input(strafe, input('x', 0, pressed + 300));
        g.advance(100);
        far = g.tv().ships[0]!.x - from;
      });
      return far;
    };
    expect(flown(0, 0)).toBeCloseTo(0.3 * SHIP_SPEED, 1);
    expect(flown(1_000, 1_000)).toBeCloseTo(0.3 * SHIP_SPEED, 1);
    expect(flown(150, 150)).toBeCloseTo(0.3 * SHIP_SPEED, 1);
    // Only the release is late: everyone has seen the ship fly on, so it stops where it is and is not pulled back.
    expect(flown(0, 1_000)).toBeCloseTo(1.3 * SHIP_SPEED, 1);
  });

  it('flies a stalled hold in full when the thumb lifts before anyone could have seen it begin', () => {
    play(4, (g) => {
      g.advance(READY + 500);
      const [strafe, from, pressed] = [at(g, 'strafe'), g.tv().ships[0]!.x, g.now()];
      g.advance(1_000);
      g.input(strafe, input('x', 1, pressed));
      g.advance(20);
      g.input(strafe, input('x', 0, g.now()));
      g.advance(1_500);
      expect(g.tv().ships[0]!.x - from).toBeCloseTo(1.02 * SHIP_SPEED, 0);
    });
  });

  describe('taps that a stall delivered with the aim they were made during', () => {
    /** Which way the bolts went that the TV saw, in seconds of turning the cannon, for what a gunner did. */
    const angles = (stall: number, moves: Array<[Way, number, number]>, before: Array<[Way, number]> = []) => {
      const seen = new Map<number, number>();
      play(3, (g) => {
        g.advance(READY + 500);
        const [gun, began] = [at(g, 'gun'), g.now()];
        for (const [way, v] of before) g.input(gun, input(way, v, began));
        g.advance(stall);
        for (const [way, v, after] of moves) g.input(gun, input(way, v, began + after));
        for (let i = 0; i < 16; i++) {
          for (const [id, , , vx, vy] of g.tv().bolts) seen.set(id!, Math.atan2(vy!, vx!));
          g.advance(50);
        }
      });
      return [...seen.values()].map((a) => Math.round((a / TURN_SPEED) * 10) / 10);
    };

    it('go the way the cannon had turned by then, whatever order they arrive in', () => {
      // The first was made before the cannon turned, and has long left the sky.
      expect(angles(1_000, [['fire', 1, -50], ['rot', 1, 0], ['fire', 1, 200], ['rot', 0, 400], ['fire', 1, 500]])).toEqual([0.2, 0.4]);
      expect(angles(1_000, [['rot', 1, 0], ['rot', 0, 400], ['fire', 1, 500], ['fire', 1, 200]])).toEqual([0.2, 0.4]);
    });

    it('go the way the TV showed when only the lift of the aim was stalled', () => {
      expect(angles(600, [['rot', 0, 250], ['fire', 1, 300]], [['rot', 1]])).toEqual([0.3]);
    });

    it('are fired before the wave ends', () => {
      play(3, (g) => {
        g.advance(READY + WAVE_MS - 500);
        const [gun, began] = [at(g, 'gun'), g.now()];
        g.advance(400);
        g.input(gun, input('rot', 1, began));
        g.input(gun, input('fire', 1, began + 200));
        g.advance(WAVE_MS / 2);
        expect(g.tv().ships[0]!.firedAt).toBe(WAVE_MS - 100);
      });
    });
  });

  it('flies two holds that a stall delivered at once one after the other, until a thumb moves again', () => {
    const flown = (then?: number) => {
      let far = 0;
      play(4, (g) => {
        g.advance(READY + 500);
        const [strafe, from, pressed] = [at(g, 'strafe'), g.tv().ships[0]!.x, g.now()];
        g.advance(1_000);
        for (const [v, after] of [[1, 0], [0, 300], [1, 500], [0, 800]] as const) g.input(strafe, input('x', v, pressed + after));
        // A phone keeps saying where its thumb is: that is no new move.
        g.advance(100);
        send(g, 'strafe', 'x', 0);
        if (then !== undefined) {
          g.advance(300);
          send(g, 'strafe', 'x', then);
        }
        g.advance(then === undefined ? 1_000 : 200);
        far = g.tv().ships[0]!.x - from;
      });
      return far;
    };
    expect(flown()).toBeCloseTo(0.6 * SHIP_SPEED, 1);
    expect(flown(-1)).toBeCloseTo((0.4 - 0.2) * SHIP_SPEED, 1);
  });

  it('charges a ship once for each rock it bumps into, however long it stays in it', () => {
    play(2, (g) => {
      g.advance(READY + 500);
      const saved = g.save()! as SavedGame<{ world: { map: { foes: unknown[]; nextSpawn: number; ships: Array<{ x: number; y: number; score: number }> } } }>;
      const sky = saved.state.world.map;
      const [ship] = sky.ships;
      ship!.score = 100;
      // One rock alone in the sky, so slow that the shield is long gone while it is still on the ship.
      sky.nextSpawn = Infinity;
      sky.foes = [{ id: 99, k: 3, x: ship!.x, y: ship!.y, vx: -0.1, vy: 0, hp: 1e9 }];
      playGame(starCrew, saved, (later) => {
        later.advance(6_000);
        expect(later.tv().foes).toHaveLength(1);
        expect(later.tv().ships[0]!.score).toBe(80);
      }, { startAt: g.now() });
    });
  });

  it('hands on the station of a phone that stays away, and gives it back', () => {
    play(3, (g) => {
      const seats = () => [0, 1, 2].map((i) => g.pad(i).seat);
      g.advance(READY + 500);
      g.connection(0, false);
      g.advance(AWAY_MS - 500);
      expect([g.pad(1).seat, g.pad(2).seat]).toEqual(['strafe', 'gun']);
      g.advance(600);
      expect(g.tv().ships[0]).toMatchObject({ crew: ['p2', 'p3'], away: ['p1'] });
      expect([g.pad(1).seat, g.pad(2).seat]).toEqual(['steer', 'gun']);
      g.input(1, input('y', 1, g.now()));
      g.advance(300);
      expect(g.tv().ships[0]!.dy).toBe(1);
      g.connection(0, true);
      g.advance(100);
      expect(seats()).toEqual(['lift', 'strafe', 'gun']);
      expect(g.tv().ships[0]).toMatchObject({ crew: ['p1', 'p2', 'p3'], away: [], dy: 0 });
      // With every phone away nobody can take over, and the seats stay as they are.
      for (const i of [0, 1, 2]) g.connection(i, false);
      g.advance(WAVE_MS + SWAP_MS);
      expect(g.tv().ships[0]).toMatchObject({ crew: ['p1', 'p2', 'p3'], away: [] });
    });
  });

  it('hands on the station of a phone that was away before lift-off as soon as it has been away long enough', () => {
    play(3, (g) => {
      g.connection(0, false);
      g.advance(READY + 100);
      expect(g.tv().ships[0]).toMatchObject({ crew: ['p2', 'p3'], away: ['p1'] });
    });
    play(3, (g) => {
      g.advance(READY - 1_000);
      g.connection(0, false);
      g.advance(AWAY_MS - 500);
      expect(g.tv().ships[0]!.away).toEqual([]);
      g.advance(600);
      expect(g.tv().ships[0]!.away).toEqual(['p1']);
    });
    // Already away as the game begins, which no connection event tells it.
    const begun: typeof starCrew = {
      ...starCrew,
      init: (ctx, players, level) => starCrew.init(ctx, players.map((p, i) => ({ ...p, connected: i > 0 })), level),
    };
    playGame(begun, 3, (g) => {
      g.advance(READY + 100);
      expect(g.tv().ships[0]).toMatchObject({ crew: ['p2', 'p3'], away: ['p1'] });
      g.connection(0, true);
      g.advance(100);
      expect(g.tv().ships[0]).toMatchObject({ crew: ['p1', 'p2', 'p3'], away: [] });
    });
  });

  it('keeps a hold when a player who was away leaves for good, since no station changes hands', () => {
    play(3, (g) => {
      g.advance(READY + 500);
      g.connection(0, false);
      g.advance(AWAY_MS + 100);
      send(g, 'steer', 'y', 1);
      g.advance(100);
      g.leave(0);
      g.advance(100);
      expect(g.tv().ships[0]!.dy).toBe(1);
      // The next one to leave had a station, so the one left takes over with nothing held.
      g.leave(2);
      g.advance(50);
      expect(g.tv().ships[0]!.dy).toBe(0);
    });
  });

  it('goes on with a flight saved before ships kept their turns, and lets go of what was held in it', () => {
    play(2, (g) => {
      g.advance(READY + 500);
      send(g, 'steer', 'x', 1);
      g.advance(200);
      const saved = g.save()! as SavedGame<{ world: { map: { ships: Array<{ turns?: unknown }> } } }>;
      delete saved.state.world.map.ships[0]!.turns;
      const [steer, from] = [at(g, 'steer'), g.tv().ships[0]!.x];
      playGame(starCrew, saved, (later) => {
        later.advance(200);
        expect(later.tv().ships[0]!.x).toBeGreaterThan(from);
        later.input(steer, input('x', 0, later.now()));
        expect(later.tv().ships[0]!.dx).toBe(0);
      }, { startAt: g.now() });
    });
  });

  it('lets a late shot hit nothing that the same shot in time would have missed', () => {
    play(2, (g) => {
      g.advance(READY + 2_000);
      const saved = g.save()! as SavedGame<{ world: { map: { foes: unknown[]; nextSpawn: number; ships: Array<{ x: number; y: number }> } } }>;
      const sky = saved.state.world.map;
      sky.nextSpawn = Infinity;
      const shots = (foe: { k?: number; x: number; vx: number }, late: number) => {
        sky.foes = [{ id: 99, k: 0, y: sky.ships[0]!.y + PIVOT.y, vy: 0, hp: 1, ...foe }];
        let score = 0;
        playGame(starCrew, structuredClone(saved), (later) => {
          later.input(at(g, 'gun'), input('fire', 1, later.now() - late));
          later.advance(200);
          score = later.tv().ships[0]!.score;
        }, { startAt: g.now() });
        return score;
      };
      // Come into the sky just now, long after the bolt had left it, or while the bolt was at its edge.
      expect(shots({ x: 17, vx: -2 }, 1_400)).toBe(0);
      expect(shots({ k: 1, x: 17, vx: -1 }, 850)).toBe(0);
      // In the bolt's way all along.
      expect(shots({ x: 10, vx: -2 }, 1_400)).toBeGreaterThan(0);
    });
  });

  it('keeps each ship itself when the other is gone, which goes up in smoke', () => {
    play(5, (g) => {
      g.advance(READY + 500);
      const [first, second] = g.tv().ships;
      for (const i of [0, 1, 2]) g.leave(i);
      g.advance(50);
      expect(g.tv().ships.map((ship) => ship.id)).toEqual([second!.id]);
      expect(g.tv().flashes.filter((f) => f.k === 'pop' && f.y === first!.y)).toHaveLength(3);
      g.input(at(g, 'gun'), input('fire', 1, g.now()));
      g.advance(50);
      expect(g.tv().bolts.map((bolt) => bolt[5])).toEqual([second!.id]);
    });
  });

  it('shows where the stars went when a wave ends', () => {
    let stars = 0;
    for (let seed = 1; seed <= 10; seed++) {
      play(2, (g) => {
        g.advance(READY + WAVE_MS - 50);
        const left = g.tv().foes.filter(([, k, x]) => k === 4 && x! < 15.9);
        g.advance(150);
        for (const [, , , y] of left) expect(g.tv().flashes.some((f) => f.k === 'spark' && f.y === y)).toBe(true);
        stars += left.length;
      }, seed);
    }
    expect(stars).toBeGreaterThan(0);
  });

  it('keeps the views small', () => {
    play(8, (g) => {
      let biggest = 0;
      while (g.scores === null) {
        g.advance(1_000);
        biggest = Math.max(biggest, JSON.stringify(g.tv()).length);
      }
      expect(biggest).toBeLessThan(4_000);
    });
  });

  describe('the sectors', () => {
    const SEEDS = [1, 2, 3, 4, 5, 6];
    const [TANK, DART, BOSS_KIND] = [1, 2, 5];
    /** Lift-off ms at which the last wave starts. */
    const LAST = (WAVES - 1) * (WAVE_MS + SWAP_MS);
    const liftOff = (g: Game) => g.now() - g.tv().startsAt;
    const bossOf = (g: Game) => g.tv().foes.find((f) => f[1] === BOSS_KIND);
    /** Nobody touches a phone: what came at the ship (each foe once, by kind), how often it was hit, and what a tank took. */
    const adrift = (sector: SectorId | undefined, seed: number, players = 2) => {
      const seen = new Map<number, number>();
      const hits = new Set<number>();
      let tank = 0;
      const game = play(players, (g) => {
        while (g.scores === null) {
          g.advance(100);
          for (const [id, kind, , , , , hp] of g.tv().foes) {
            seen.set(id!, kind!);
            if (kind === TANK) tank = Math.max(tank, hp!);
          }
          const hitAt = g.tv().ships[0]?.hitAt ?? -1;
          if (hitAt >= 0) hits.add(hitAt);
        }
      }, seed, sector);
      const count = (kind: number) => [...seen.values()].filter((k) => k === kind).length;
      return { game, foes: seen.size, tanks: count(TANK), darts: count(DART), bosses: count(BOSS_KIND), hits: hits.size, tank };
    };
    const total = <T,>(of: (seed: number) => T, pick: (one: T) => number) => SEEDS.reduce((sum, seed) => sum + pick(of(seed)), 0);

    it('are the Patrol, the Raider Belt and the Mothership, in that order', () => {
      expect(starCrew.levels).toEqual([
        { id: 'patrol', name: 'Patrol' },
        { id: 'raiders', name: 'Raider Belt' },
        { id: 'mothership', name: 'Mothership' },
      ]);
      expect(LEVELS.map((l) => l.is)).toEqual(Object.keys(SECTORS));
    });

    it('fly the Patrol when no sector, or one that is not known, was picked', () => {
      for (const seed of SEEDS) {
        const views = (sector?: SectorId) => {
          const all: unknown[] = [];
          const game = play(4, (g) => {
            while (g.scores === null) {
              g.advance(700);
              all.push({ ...g.tv(), sector: undefined }, g.pad(0));
            }
          }, seed, sector);
          return [all, game.scores];
        };
        const picked = views('patrol');
        expect(views(undefined)).toEqual(picked);
        expect(views('nowhere' as SectorId)).toEqual(picked);
      }
    });

    it('keep the Patrol as the game was: these crews scored this before there were sectors', () => {
      // Recorded on main: a crew of two that works together, and the two ships of a room of six where only the first is flown.
      const two = SEEDS.map((seed) => play(2, (g) => void crew(g), seed).scores!.p1);
      const six = SEEDS.map((seed) => {
        const { scores } = play(6, (g) => void crew(g), seed);
        return [scores!.p1, scores!.p4];
      });
      // Five of these were charged twice for one rock then, so they have moved: a rock charges a ship once.
      // All of them moved again when the foes were kept below the Wave label.
      expect(two).toEqual([905, 920, 965, 1010, 945, 645]);
      expect(six).toEqual([[810, 5], [860, 0], [1055, 25], [1255, 5], [1020, 0], [1225, 0]]);
    });

    it('send more at the ship in the Raider Belt, more of it tanks and darts, and its tanks take five bolts', () => {
      const [patrol, raiders] = (['patrol', 'raiders'] as const).map((sector) => (seed: number) => adrift(sector, seed));
      expect(total(raiders!, (s) => s.foes)).toBeGreaterThan(total(patrol!, (s) => s.foes) * 1.1);
      expect(total(raiders!, (s) => s.tanks)).toBeGreaterThan(total(patrol!, (s) => s.tanks) * 1.3);
      expect(total(raiders!, (s) => s.darts)).toBeGreaterThan(total(patrol!, (s) => s.darts) * 1.3);
      expect(total(raiders!, (s) => s.hits)).toBeGreaterThan(total(patrol!, (s) => s.hits));
      for (const seed of SEEDS) {
        expect(adrift('patrol', seed).tank).toBe(3);
        expect(adrift('raiders', seed).tank).toBe(5);
        expect(adrift('raiders', seed).bosses).toBe(0);
        expect(adrift('patrol', seed).bosses).toBe(0);
      }
    });

    it('bring one boss to the Mothership, into the last wave only, with thirty bolts to take for each ship', () => {
      for (const [players, ships] of [[2, 1], [4, 1], [6, 2]] as const) {
        expect(adrift('mothership', 1, players).bosses).toBe(1);
        play(players, (g) => {
          g.advance(READY + LAST + BOSS.afterMs - 100);
          expect(bossOf(g)).toBeUndefined();
          g.advance(200);
          expect(bossOf(g)![6]).toBe(BOSS_HP * ships);
        }, 1, 'mothership');
      }
    });

    it('fly the boss in to hold its place clear of the ships, drifting up and down, and fire a dart from its nose every so often', () => {
      play(2, (g) => {
        g.advance(READY + LAST + BOSS.afterMs + 100);
        const cameAt = liftOff(g);
        const darts = new Map<number, number>();
        let [top, bottom] = [Infinity, -Infinity];
        while (timeline(liftOff(g)).phase === 'play') {
          const boss = bossOf(g)!;
          const [, , x, y] = boss;
          if (liftOff(g) - cameAt > 3_500) {
            expect(x).toBe(BOSS.x);
            [top, bottom] = [Math.min(top, y!), Math.max(bottom, y!)];
          }
          // No ship can reach it: it is fought with the cannon.
          expect(x! - RADIUS[BOSS_KIND]!).toBeGreaterThan(BOUNDS.x1 + 1.25);
          for (const [id, kind, fx] of g.tv().foes) if (kind === DART && !darts.has(id!)) darts.set(id!, Math.abs(fx! - (BOSS.x - RADIUS[BOSS_KIND]!)) < 0.8 ? liftOff(g) : -1);
          g.advance(50);
        }
        expect(top).toBeGreaterThanOrEqual(BOSS.y0 - 0.1);
        expect(bottom).toBeLessThanOrEqual(BOSS.y1 + 0.1);
        expect(bottom - top).toBeGreaterThan(2.5);
        // The ones first seen at its nose are its own.
        const fired = [...darts.values()].filter((at) => at >= 0);
        expect(fired.length).toBeGreaterThanOrEqual(6);
        fired.slice(1).forEach((at, i) => expect(at - fired[i]!).toBe(BOSS.shotMs));
        // The wave ends and it is gone with the rest of the sky, for nothing.
        g.advance(200);
        expect(bossOf(g)).toBeUndefined();
        expect(g.tv().ships[0]!.score).toBe(0);
      }, 1, 'mothership');
    });

    it('pay for every bolt that lands on the boss, and for bringing it down', () => {
      play(2, (g) => {
        g.advance(READY + LAST + BOSS.afterMs + 4_000);
        // Level with it, and firing: the cannon points straight ahead.
        const flashes = new Map<number, number>();
        let down = false;
        while (timeline(liftOff(g)).phase === 'play' && !down) {
          const ship = g.tv().ships[0]!;
          send(g, 'steer', 'y', Math.sign(Math.round((bossOf(g)![3]! - (ship.y - 0.1)) * 3)));
          send(g, 'gun', 'fire', 1);
          g.advance(200);
          for (const f of g.tv().flashes) if (Math.abs(f.x - BOSS.x) < RADIUS[BOSS_KIND]! + 0.3) flashes.set(f.id, f.pts);
          down = !bossOf(g);
        }
        expect(down).toBe(true);
        const paid = [...flashes.values()];
        expect(paid.filter((pts) => pts === BOSS_HIT)).toHaveLength(BOSS_HP - 1);
        expect(paid.filter((pts) => pts === BOSS_HIT + POINTS[BOSS_KIND]!)).toHaveLength(1);
        expect(g.tv().ships[0]!.score).toBeGreaterThanOrEqual(BOSS_HP * BOSS_HIT + POINTS[BOSS_KIND]! - 100);
        // It goes up all over, and does not come back.
        expect(paid.filter((pts) => pts === 0).length).toBeGreaterThanOrEqual(4);
        g.advance(BOSS.shotMs * 2);
        expect(bossOf(g)).toBeUndefined();
      }, 1, 'mothership');
    });

    it('a crew that works together brings the boss down on most skies, and scores in every sector', () => {
      let down = 0;
      for (const seed of SEEDS) {
        expect(play(2, (g) => void crew(g), seed, 'raiders').scores!.p1).toBeGreaterThan(300);
        let seen = false;
        const game = play(2, (g) => {
          // The crew flies itself a step at a time; the sky is watched between its presses.
          const advance = g.advance;
          g.advance = (ms) => {
            advance(ms);
            seen ||= g.tv().flashes.some((f) => f.pts === BOSS_HIT + POINTS[BOSS_KIND]!);
          };
          crew(g);
        }, seed, 'mothership');
        expect(game.scores!.p1).toBeGreaterThan(300);
        if (seen) down++;
      }
      expect(down).toBeGreaterThanOrEqual(4);
    });

    it('the same presses score about the same against the boss when the internet delivers them late', () => {
      const [onTimes, lates] = [[] as number[], { 200: [] as number[], 300: [] as number[] }];
      for (const seed of SEEDS) {
        let pressed: ReturnType<typeof crew> = [];
        const onTime = play(4, (g) => void (pressed = crew(g)), seed, 'mothership').scores!.p1!;
        const late = (lag: number) => play(4, (g) => {
          for (const { i, input } of pressed) {
            if (input.at + lag > g.now()) g.advance(input.at + lag - g.now());
            if (g.scores === null) g.input(i, input);
          }
          while (g.scores === null) g.advance(500);
        }, seed, 'mothership').scores!.p1!;
        expect(late(40)).toBe(onTime);
        onTimes.push(onTime);
        for (const lag of [200, 300] as const) lates[lag].push(late(lag));
      }
      const sum = (scores: number[]) => scores.reduce((a, b) => a + b, 0);
      for (const scores of Object.values(lates)) expect(sum(scores)).toBeGreaterThan(sum(onTimes) * 0.7);
    });

    it.each(LEVELS.map(({ id }) => id))('fly nothing behind the Wave label in %s', (sector) => {
      let highest = Infinity;
      for (const seed of SEEDS) {
        play(4, (g) => {
          while (g.scores === null) {
            g.advance(100);
            for (const [, kind, x, y] of g.tv().foes) if (x! > BOUNDS.x1 + 1) highest = Math.min(highest, y! - TALL[kind!]!);
          }
        }, seed, sector);
      }
      // A foe turns back on the step after it is there.
      expect(highest).toBeGreaterThan(LABEL_Y - 0.06);
      expect(highest).toBeLessThan(LABEL_Y + 0.2);
    });

    it('moves the boss on the TV as the server does: in to its place, then between the ends of its beat', () => {
      const boss = { k: BOSS_KIND, x: BOSS.x + 0.1, y: BOSS.y1 - 0.01, vx: -BOSS.speed, vy: BOSS.drift };
      moveFoe(boss, 100);
      expect(boss).toMatchObject({ x: BOSS.x, vx: 0, vy: -BOSS.drift });
      // Anything else that low keeps going down.
      const bug = { k: 0, x: 8, y: BOSS.y1 - 0.01, vx: -2, vy: BOSS.drift };
      moveFoe(bug, 100);
      expect(bug.vy).toBe(BOSS.drift);
    });

    it('tell the phones the same thing in every sector, and keep the views small with the boss in the sky', () => {
      const pads = LEVELS.map(({ id }) => {
        const seen: unknown[] = [];
        let biggest = 0;
        play(8, (g) => {
          while (g.scores === null) {
            g.advance(1_000);
            seen.push(g.players.map((_, i) => g.pad(i)));
            biggest = Math.max(biggest, JSON.stringify(g.tv()).length);
          }
        }, 1, id);
        expect(biggest).toBeLessThan(4_000);
        return seen;
      });
      expect(pads[1]).toEqual(pads[0]);
      expect(pads[2]).toEqual(pads[0]);
    });
  });
});
