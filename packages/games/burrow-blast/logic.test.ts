import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { DEAD_PX, readDrag } from './aim';
import {
  BLAST_RADIUS,
  BOOM_MS,
  COLUMNS,
  CRATER_RADIUS,
  DONE_MS,
  FLOOD_AFTER_ROUNDS,
  FLOOD_RISE,
  LAUNCH_MS,
  MAX_DAMAGE,
  MAX_HP,
  MAX_POWER,
  MIN_POWER,
  MOLE_LIFT,
  MOLE_RADIUS,
  STEP,
  TURN_MS,
  WIDTH,
  burrowBlast,
  carve,
  heightAt,
  makeTerrain,
  simulateShot,
  type Shot,
  type World,
} from './logic';

type Input = { angle: number; power: number; fire: boolean };
type TvView = ReturnType<typeof burrowBlast.tvView>;
type PadView = ReturnType<typeof burrowBlast.padView>;
type Game = Parameters<Parameters<typeof playGame<unknown, Input, TvView, PadView>>[2]>[0];

/** Whose turn it is, as a player index. */
const turn = (g: Game) => g.players.findIndex((p) => p.id === g.tv().turn);
const mole = (g: Game, player: number) => g.tv().moles.find((m) => m.id === g.players[player]!.id)!;

/** The world as the TV sees it, which is all a shot depends on. */
const worldOf = (view: TvView): World => ({
  terrain: view.terrain,
  water: view.water,
  wind: view.wind,
  targets: view.moles.filter((m) => m.out === null).map((m) => ({ id: m.id, x: m.x, y: m.y + MOLE_LIFT })),
});

/** Searches every aim for the shot that lands closest to `target`, as a patient player would. */
function aimAt(g: Game, shooter: number, target: number): Input {
  const view = g.tv();
  const world = worldOf(view);
  const at = mole(g, target);
  let best = { angle: 90, power: 50, miss: Infinity };
  for (let angle = 0; angle <= 180; angle += 1) {
    for (let power = 10; power <= 100; power += 1) {
      const { end } = simulateShot(world, g.players[shooter]!.id, angle, power);
      if (end.kind !== 'boom') continue;
      const miss = Math.hypot(end.x - at.x, end.y - (at.y + MOLE_LIFT));
      if (miss < best.miss) best = { angle, power, miss };
    }
  }
  return { angle: best.angle, power: best.power, fire: true };
}

/** Fires and waits for the blast. */
function fire(g: Game, player: number, input: Input): void {
  g.input(player, input);
  expect(g.tv().phase).toBe('flight');
  g.advance(g.tv().deadline - g.now());
  expect(g.tv().phase).toBe('boom');
}

const flat = (h: number) => Array.from({ length: COLUMNS }, () => h);
const duel: World = {
  terrain: flat(50),
  water: 10,
  wind: 0,
  targets: [
    { id: 'a', x: 60, y: 50 + MOLE_LIFT },
    { id: 'b', x: 260, y: 50 + MOLE_LIFT },
  ],
};
const landing = (shot: Shot) => shot.end.x;

describe('Burrow Blast physics', () => {
  it('flies further with more power and lands where the angle points', () => {
    const soft = simulateShot(duel, 'a', 45, 40);
    const hard = simulateShot(duel, 'a', 45, 70);
    expect(soft.end.kind).toBe('boom');
    expect(landing(hard)).toBeGreaterThan(landing(soft) + 40);
    expect(landing(simulateShot(duel, 'a', 135, 40))).toBeLessThan(60);
    // Straight up comes straight back down on the shooter.
    expect(landing(simulateShot(duel, 'a', 90, 60))).toBeCloseTo(60, 0);
  });

  it('is pushed by the wind', () => {
    const still = landing(simulateShot(duel, 'a', 60, 60));
    expect(landing(simulateShot({ ...duel, wind: 1 }, 'a', 60, 60))).toBeGreaterThan(still + 15);
    expect(landing(simulateShot({ ...duel, wind: -1 }, 'a', 60, 60))).toBeLessThan(still - 15);
  });

  it('blows up on a mole it reaches, splashes in water and is lost off the side', () => {
    // A mole standing in the turnip's way stops it before it reaches the ground.
    const alone = { ...duel, targets: [duel.targets[0]!] };
    const free = simulateShot(alone, 'a', 45, 60);
    const mid = Math.floor(free.path.length / 4) * 2;
    const inTheWay = { id: 'b', x: free.path[mid]!, y: free.path[mid + 1]! };
    const direct = simulateShot({ ...alone, targets: [...alone.targets, inTheWay] }, 'a', 45, 60);
    expect(direct.end.kind).toBe('boom');
    expect(direct.ms).toBeLessThan(free.ms);
    expect(Math.hypot(direct.end.x - inTheWay.x, direct.end.y - inTheWay.y)).toBeLessThan(MOLE_RADIUS);

    const pond = flat(50);
    for (let i = 60; i < 110; i++) pond[i] = 4;
    const splash = simulateShot({ ...duel, terrain: pond }, 'a', 45, 55);
    expect(splash.end.kind).toBe('splash');
    expect(splash.end.y).toBeLessThanOrEqual(10);

    expect(simulateShot(duel, 'a', 150, 100).end.kind).toBe('gone');
  });

  it('records the flight as one point per 50 ms, ending at the impact', () => {
    const shot = simulateShot(duel, 'a', 45, 60);
    expect(shot.path.length % 2).toBe(0);
    expect(shot.path.length / 2).toBeGreaterThanOrEqual(Math.floor(shot.ms / 50) + 1);
    expect(shot.path.length / 2).toBeLessThanOrEqual(Math.floor(shot.ms / 50) + 2);
    expect(shot.path.slice(-2)).toEqual([shot.end.x, shot.end.y]);
    expect(JSON.stringify(simulateShot(duel, 'a', 45, 60))).toBe(JSON.stringify(shot));
  });

  it('carves a round crater and drops what was above it', () => {
    const ground = flat(50);
    carve(ground, 100, 50, 10);
    expect(ground[50]).toBe(40);
    expect(ground[45]).toBe(50);
    expect(ground[55]).toBe(50);
    expect(ground[53]!).toBeGreaterThan(40);
    expect(ground[53]!).toBeLessThan(50);
    expect(heightAt(ground, 100)).toBe(40);

    // A hole dug inside a hill lowers the hill by the hole's height instead of leaving an overhang.
    const hill = flat(80);
    carve(hill, 100, 40, 10);
    expect(hill[50]).toBe(60);
    carve(hill, 100, 2, 10);
    expect(Math.min(...hill)).toBeGreaterThanOrEqual(0);
  });

  it('makes hills that stay inside the world and differ by seed', () => {
    let seed = 0;
    const rng = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const a = makeTerrain(rng);
    const b = makeTerrain(rng);
    expect(a).toHaveLength(COLUMNS);
    expect(Math.min(...a, ...b)).toBeGreaterThan(15);
    expect(Math.max(...a, ...b)).toBeLessThan(110);
    expect(a).not.toEqual(b);
  });
});

describe('Burrow Blast', () => {
  it('spreads 2 to 8 moles over dry land with full health and one of them aiming', () => {
    for (const players of [2, 3, 5, 8]) {
      for (const seed of [1, 2, 3]) {
        playGame(
          burrowBlast,
          players,
          (g) => {
            const view = g.tv();
            expect(view.moles).toHaveLength(players);
            expect(view.moles.every((m) => m.hp === MAX_HP && m.out === null && m.y > view.water + 5)).toBe(true);
            const xs = view.moles.map((m) => m.x).sort((a, b) => a - b);
            expect(xs[0]!).toBeGreaterThan(8);
            expect(xs.at(-1)!).toBeLessThan(WIDTH - 8);
            for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeGreaterThan(14);
            expect(view.phase).toBe('aim');
            expect(view.deadline).toBe(g.now() + TURN_MS);
            expect(g.players.filter((_, i) => g.pad(i).myTurn)).toHaveLength(1);
            expect(JSON.stringify(view).length).toBeLessThan(4_000);
          },
          { seed },
        );
      }
    }
  });

  it('shows the aiming mole’s barrel on the TV but keeps waiting players’ aims to their own phones', () => {
    playGame(burrowBlast, 3, (g) => {
      const me = turn(g);
      const other = (me + 1) % 3;
      g.input(me, { angle: 33, power: 44, fire: false });
      expect(g.tv().aim).toEqual({ angle: 33, power: 44 });
      expect(g.tv().phase).toBe('aim');

      const before = JSON.stringify(g.tv());
      g.input(other, { angle: 100, power: 90, fire: false });
      expect(JSON.stringify(g.tv())).toBe(before);
      expect(g.pad(other)).toMatchObject({ angle: 100, power: 90, myTurn: false });

      // Firing out of turn only saves the aim.
      g.input(other, { angle: 101, power: 91, fire: true });
      expect(g.tv().phase).toBe('aim');
      expect(g.tv().turn).toBe(g.players[me]!.id);
    });
  });

  it('drops input outside the dial', () => {
    playGame(burrowBlast, 2, (g) => {
      const me = turn(g);
      for (const bad of [{ angle: 181, power: 50, fire: true }, { angle: 45, power: 101, fire: true }, { angle: 45.5, power: 50, fire: true }, { angle: 45, power: 5, fire: true }, { angle: 45 }]) {
        g.rawInput(me, bad);
      }
      expect(g.tv().phase).toBe('aim');
    });
  });

  it('flies the shot, then hurts the target, digs a crater and passes the turn', () => {
    playGame(burrowBlast, 2, (g) => {
      const me = turn(g);
      const foe = 1 - me;
      // The fake host keeps the view by reference, so copy it before the ground changes.
      const before = structuredClone(g.tv());
      const input = aimAt(g, me, foe);
      const expected = simulateShot(worldOf(before), g.players[me]!.id, input.angle, input.power);

      g.input(me, input);
      const flight = g.tv();
      expect(flight.phase).toBe('flight');
      expect(flight.shot).toEqual({ path: expected.path, ms: expected.ms, t0: g.now() + LAUNCH_MS });
      expect(flight.deadline).toBe(g.now() + LAUNCH_MS + expected.ms);
      // Nothing changes until the turnip lands, and a second tap cannot fire again.
      expect(flight.terrain).toEqual(before.terrain);
      g.input(me, { ...input, fire: true });
      g.advance(LAUNCH_MS + expected.ms - 1);
      expect(mole(g, foe).hp).toBe(MAX_HP);

      g.advance(1);
      const boom = g.tv();
      expect(boom.phase).toBe('boom');
      expect(boom.shot).toBeNull();
      expect(boom.blast).toMatchObject({ kind: 'boom', x: expected.end.x, y: expected.end.y });
      const damage = MAX_HP - mole(g, foe).hp;
      expect(damage).toBeGreaterThan(MAX_DAMAGE * 0.7);
      expect(boom.blast!.hits).toEqual([{ id: g.players[foe]!.id, damage }]);
      expect(heightAt(boom.terrain, expected.end.x)).toBeLessThan(heightAt(before.terrain, expected.end.x) - CRATER_RADIUS / 3);
      // The mole rides the ground down into the crater.
      expect(mole(g, foe).y).toBeLessThan(before.moles.find((m) => m.id === g.players[foe]!.id)!.y);

      g.advance(BOOM_MS);
      expect(g.tv()).toMatchObject({ phase: 'aim', blast: null, turn: g.players[foe]!.id });
      expect(g.pad(foe).myTurn).toBe(true);
    });
  });

  it('hurts less the further the blast is, and nothing beyond its radius', () => {
    playGame(burrowBlast, 2, (g) => {
      const me = turn(g);
      const foe = 1 - me;
      const world = worldOf(g.tv());
      const at = mole(g, foe);
      // Any shot that lands near the edge of the blast.
      let graze: Input | null = null;
      for (let power = 10; power <= 100 && !graze; power++) {
        for (let angle = 20; angle <= 160 && !graze; angle++) {
          const { end } = simulateShot(world, g.players[me]!.id, angle, power);
          const d = Math.hypot(end.x - at.x, end.y - (at.y + MOLE_LIFT));
          if (end.kind === 'boom' && d > BLAST_RADIUS * 0.7 && d < BLAST_RADIUS * 0.9) graze = { angle, power, fire: true };
        }
      }
      fire(g, me, graze!);
      const lost = MAX_HP - mole(g, foe).hp;
      expect(lost).toBeGreaterThan(0);
      expect(lost).toBeLessThan(MAX_DAMAGE * 0.35);
    });
  });

  it('skips a player who does not fire in time', () => {
    playGame(burrowBlast, 3, (g) => {
      const first = turn(g);
      g.advance(TURN_MS - 1);
      expect(turn(g)).toBe(first);
      g.advance(1);
      expect(turn(g)).not.toBe(first);
      expect(g.tv()).toMatchObject({ phase: 'aim', deadline: g.now() + TURN_MS });
    });
  });

  it('knocks moles out and ends with the last one standing on top of the table', () => {
    const game = playGame(
      burrowBlast,
      3,
      (g) => {
        const hunter = turn(g);
        let shots = 0;
        while (g.tv().phase !== 'done') {
          const me = turn(g);
          if (me !== hunter) {
            // Everyone else wastes their turn.
            g.advance(TURN_MS);
            continue;
          }
          const prey = [0, 1, 2].find((i) => i !== hunter && mole(g, i).out === null)!;
          fire(g, me, aimAt(g, me, prey));
          g.advance(BOOM_MS);
          expect(++shots).toBeLessThan(12);
        }
        const view = g.tv();
        expect(view.winner).toBe(g.players[hunter]!.id);
        expect(view.turn).toBeNull();
        expect(view.moles.filter((m) => m.out === null).map((m) => m.id)).toEqual([g.players[hunter]!.id]);
        expect(g.pad(hunter).won).toBe(true);
        const loser = (hunter + 1) % 3;
        expect(g.pad(loser)).toMatchObject({ won: false, winnerName: g.players[hunter]!.name });
        expect(g.pad(loser).out).not.toBeNull();
        // A knocked-out player's input is ignored.
        g.input(loser, { angle: 10, power: 10, fire: true });
        expect(g.scores).toBeNull();
        g.advance(DONE_MS);
      },
      { seed: 7 },
    );
    const [first, ...rest] = Object.entries(game.scores!).sort((a, b) => b[1] - a[1]);
    // 200 health taken from the two others, plus the 200 bonus for surviving.
    expect(first![1]).toBe(MAX_HP * 2 + MAX_HP * 2);
    expect(rest.map(([, score]) => score)).toEqual([0, 0]);
  });

  it('does not credit damage a mole does to itself', () => {
    const game = playGame(burrowBlast, 2, (g) => {
      const clumsy = turn(g);
      while (g.tv().phase !== 'done') {
        if (turn(g) === clumsy) {
          fire(g, clumsy, { angle: 90, power: 30, fire: true });
          g.advance(BOOM_MS);
        } else g.advance(TURN_MS);
      }
      expect(g.tv().winner).toBe(g.players[1 - clumsy]!.id);
      g.advance(DONE_MS);
      expect(g.scores![g.players[clumsy]!.id]).toBe(0);
      expect(g.scores![g.players[1 - clumsy]!.id]).toBe(MAX_HP);
    });
    expect(game.scores).not.toBeNull();
  });

  it.each([2, 3, 5, 8])('always leaves one winner when the flood ends an idle match of %i', (count) => {
    const game = playGame(burrowBlast, count, (g) => {
      for (let turns = 0; g.tv().phase !== 'done'; turns++) {
        g.advance(TURN_MS);
        expect(turns).toBeLessThan(200);
      }
      const view = g.tv();
      const standing = view.moles.filter((m) => m.out === null);
      expect(standing).toHaveLength(1);
      expect(view.winner).toBe(standing[0]!.id);
      g.advance(DONE_MS);
    });
    const top = Math.max(...Object.values(game.scores!));
    expect(Object.values(game.scores!).filter((score) => score === top)).toHaveLength(1);
  });

  it('floods the map after four rounds so a match of idle players still ends', () => {
    const game = playGame(burrowBlast, 4, (g) => {
      const start = g.tv().water;
      for (let i = 0; i < FLOOD_AFTER_ROUNDS * 4 - 1; i++) g.advance(TURN_MS);
      expect(g.tv()).toMatchObject({ water: start, flood: false });
      g.advance(TURN_MS);
      expect(g.tv()).toMatchObject({ water: start + FLOOD_RISE, flood: true });

      let turns = 0;
      while (g.tv().phase !== 'done') {
        g.advance(TURN_MS);
        expect(++turns).toBeLessThan(40);
      }
      const view = g.tv();
      const lowest = view.moles.filter((m) => m.out === 'drowned');
      expect(lowest.length).toBeGreaterThanOrEqual(3);
      expect(lowest.every((m) => m.y <= view.water)).toBe(true);
      g.advance(DONE_MS);
    });
    // Nobody dealt damage: only the survivor, if there is one, scores.
    expect(Object.values(game.scores!).filter((s) => s > 0).length).toBeLessThanOrEqual(1);
  });

  it('passes the turn when the aiming player leaves and ends when one mole is left', () => {
    const game = playGame(burrowBlast, 3, (g) => {
      const first = turn(g);
      const seats = new Map(g.tv().moles.map((m) => [m.id, m.seat]));
      g.leave(first);
      expect(g.tv().phase).toBe('aim');
      for (const m of g.tv().moles) expect(m.seat).toBe(seats.get(m.id));
      expect(turn(g)).not.toBe(first);
      expect(g.tv().moles.map((m) => m.id)).not.toContain(g.players[first]!.id);

      const second = turn(g);
      const last = [0, 1, 2].find((i) => i !== first && i !== second)!;
      g.leave(second);
      expect(g.tv()).toMatchObject({ phase: 'done', winner: g.players[last]!.id });
      g.advance(DONE_MS);
    });
    expect(Object.keys(game.scores!)).toHaveLength(1);
  });

  it('lets a shot land after its shooter left', () => {
    playGame(burrowBlast, 3, (g) => {
      const me = turn(g);
      const foe = (me + 1) % 3;
      g.input(me, aimAt(g, me, foe));
      g.leave(me);
      expect(g.tv().phase).toBe('flight');
      g.advance(g.tv().deadline - g.now());
      expect(mole(g, foe).hp).toBeLessThan(MAX_HP);
      g.advance(BOOM_MS);
      expect(g.tv().phase).toBe('aim');
      expect(turn(g)).not.toBe(me);
    });
  });

  describe('the drag on the phone', () => {
    it('points the way the finger went, with its length as the power', () => {
      expect(readDrag(0, 100, 200)).toEqual({ angle: 90, power: 50 });
      expect(readDrag(100, 100, 200)!.angle).toBe(45);
      expect(readDrag(-100, 0, 200)).toEqual({ angle: 180, power: 50 });
    });

    it('stays inside what the game accepts', () => {
      expect(readDrag(0, 900, 200)!.power).toBe(MAX_POWER);
      expect(readDrag(0, DEAD_PX, 2000)!.power).toBe(MIN_POWER);
      // A drag below the horizon throws flat, not into the ground.
      expect(readDrag(80, -60, 200)!.angle).toBe(0);
      expect(readDrag(-80, -60, 200)!.angle).toBe(180);
    });

    it('is no aim until the finger has travelled, so a tap throws nothing', () => {
      expect(readDrag(0, 0, 200)).toBeNull();
      expect(readDrag(DEAD_PX - 8, 5, 200)).toBeNull();
    });
  });
});
