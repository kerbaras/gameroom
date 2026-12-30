import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { AIM_MAX, BOUNDS, PLAY_MS, SHIP_SPEED, SWAP_MS, WAVE_MS, crewSizes, passedWithin, starCrew, stationOf, timeline, type Flash, type Station } from './logic';

interface TvShip { x: number; y: number; a: number; dx: number; dy: number; rot: number; score: number; hitAt: number; crew: string[] }
interface TvView { t: number; ships: TvShip[]; foes: number[][]; bolts: number[][]; flashes: Flash[] }
interface PadView { seats: Station[]; ship: number; ships: number; score: number; hits: number }
type Input = { c: 'x' | 'y' | 'rot' | 'fire'; v: number; at: number };
type Game = Parameters<Parameters<typeof playGame<unknown, Input, TvView, PadView>>[2]>[0];

const READY = 5_000;
const play = (players: number, script: (g: Game) => void, seed = 1) =>
  playGame(starCrew, players, (g) => script(g as unknown as Game), { seed });
/** The index of the player working `station` on the first ship right now. */
const at = (g: Game, station: Station) => {
  const { wave } = timeline(g.now() - 1_000_000 - READY);
  return g.players.findIndex((_, i) => g.pad(i).ship === 0 && g.pad(i).seats[wave] === station);
};
const send = (g: Game, station: Station, c: Input['c'], v: number, late = 0) => g.input(at(g, station), { c, v, at: g.now() - late });

describe('Star Crew', () => {
  it('gives every crew size one station each, and two ships from five players', () => {
    expect([2, 3, 4, 5, 6, 7, 8].map(crewSizes)).toEqual([[2], [3], [4], [3, 2], [3, 3], [4, 3], [4, 4]]);
    expect([0, 1, 2, 3].map((seat) => stationOf(4, seat, 0))).toEqual(['lift', 'strafe', 'aim', 'fire']);
    expect([0, 1, 2].map((seat) => stationOf(3, seat, 0))).toEqual(['lift', 'strafe', 'gun']);
    expect([0, 1].map((seat) => stationOf(2, seat, 0))).toEqual(['steer', 'gun']);
    play(8, (g) => {
      expect(g.tv().ships.map((ship) => ship.crew.length)).toEqual([4, 4]);
      expect(g.players.map((_, i) => g.pad(i).ship)).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    });
  });

  it('moves everybody one seat along each wave, so each player works every station', () => {
    play(4, (g) => {
      for (const i of [0, 1, 2, 3]) expect(new Set(g.pad(i).seats).size).toBe(3);
      expect(g.pad(0).seats).toEqual(['lift', 'strafe', 'aim']);
      expect(g.pad(3).seats).toEqual(['fire', 'lift', 'strafe']);
    });
    expect(timeline(WAVE_MS - 1)).toMatchObject({ wave: 0, phase: 'play' });
    expect(timeline(WAVE_MS)).toMatchObject({ wave: 1, phase: 'swap', until: WAVE_MS + SWAP_MS });
    expect(timeline(PLAY_MS)).toMatchObject({ phase: 'over' });
  });

  it('lets a player work only their own station, and only once the ship has lifted off', () => {
    play(4, (g) => {
      const y = g.tv().ships[0]!.y;
      send(g, 'lift', 'y', -1);
      g.advance(READY + 500);
      expect(g.tv().ships[0]!.y).toBe(y);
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

  it('drops a press that arrives after its own release, and a hold the phone stopped confirming', () => {
    play(4, (g) => {
      g.advance(READY + 200);
      const lift = at(g, 'lift');
      g.input(lift, { c: 'y', v: 0, at: g.now() });
      g.input(lift, { c: 'y', v: 1, at: g.now() - 50 });
      g.advance(300);
      expect(g.tv().ships[0]!.dy).toBe(0);
      send(g, 'lift', 'y', 1);
      g.advance(1_000);
      expect(g.tv().ships[0]!.dy).toBe(1);
      g.advance(1_000);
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
    const press = (station: Station, c: Input['c'], v: number) => {
      const i = at(g, station);
      if (i < 0) return;
      pressed.push({ i, input: { c, v, at: g.now() } });
      g.input(i, { c, v, at: g.now() });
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
      // Shorter than one step of the sky costs nothing at all.
      expect(late(40)).toBe(onTime);
      // Longer, and the ship is briefly somewhere it should not be before the server hears: that costs some bumps.
      for (const lag of [100, 200, 300]) expect(late(lag)).toBeGreaterThan(onTime * 0.7);
    }
  });

  it('a ship nobody flies gets hit, loses points but never goes below zero, and the game still ends on time', () => {
    const game = play(2, (g) => {
      let hits = 0;
      while (g.scores === null) {
        g.advance(500);
        hits = Math.max(hits, g.pad(0).hits);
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
      expect([g.pad(1).seats[0], g.pad(2).seats[0]]).toEqual(['steer', 'gun']);
      g.leave(3);
      g.leave(4);
      expect(g.tv().ships).toHaveLength(1);
      g.leave(1);
      // One player left: they fly, and the cannon fires by itself.
      expect(g.pad(2).seats).toEqual(['steer', 'steer', 'steer']);
      g.advance(2_000);
      expect(g.tv().bolts.length).toBeGreaterThan(0);
      g.advance(PLAY_MS);
    });
    expect(Object.keys(game.scores!)).toEqual(['p3']);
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
