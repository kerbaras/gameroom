import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { AIM_MAX, BOUNDS, PLAY_MS, SHIP_SPEED, SWAP_MS, WAVE_MS, crewSizes, passedWithin, starCrew, stationOf, timeline, type Station } from './logic';

type Input = Parameters<typeof starCrew.onInput>[3];
type Game = Parameters<Parameters<typeof playGame<unknown, Input, ReturnType<typeof starCrew.tvView>, ReturnType<typeof starCrew.padView>>>[2]>[0];
type Way = 'x' | 'y' | 'rot' | 'fire';

const READY = 5_000;
const play = (players: number, script: (g: Game) => void, seed = 1) => playGame(starCrew, players, script, { seed });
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

  it('stops the ship where the thumb lifted, however late the lift arrives', () => {
    const stopAt = (lag: number) => {
      let x = 0;
      play(4, (g) => {
        g.advance(READY + 200);
        send(g, 'strafe', 'x', 1);
        g.advance(600 + lag);
        send(g, 'strafe', 'x', 0, lag);
        g.advance(500);
        x = g.tv().ships[0]!.x;
      });
      return x;
    };
    expect(stopAt(0)).toBeCloseTo(3.2 + SHIP_SPEED * 0.6, 1);
    expect(stopAt(250)).toBeCloseTo(stopAt(0), 1);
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
      // Longer, and the ship is briefly somewhere it should not be before the server hears: that costs some bumps.
      for (const lag of [100, 200, 300]) expect(late(lag)).toBeGreaterThan(onTime * 0.7);
    }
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
});
