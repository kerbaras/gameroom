import { describe, expect, it } from 'vitest';
import { AWAY_MS, type ControlInput, type PhoneView } from '@tapup/engine';
import { playGame } from '@tapup/engine/testing';
import { APART, CANYON, HILLS, ISLANDS } from './lands';
import {
  BLAST_RADIUS,
  BOOM_MS,
  COLUMNS,
  CRATER_RADIUS,
  DONE_MS,
  FLOOD_AFTER_ROUNDS,
  FLOOD_RISE,
  HEAD_LIFT,
  LAUNCH_MS,
  LEVELS,
  MAX_DAMAGE,
  MAX_HP,
  MOLE_LIFT,
  MOLE_RADIUS,
  OUTLAST,
  STEP,
  THROW_LIFT,
  TURN_MS,
  WIDTH,
  burrowBlast,
  carve,
  heightAt,
  makeTerrain,
  simulateShot,
  verdict,
  type Shot,
  type World,
} from './logic';

type Input = { angle: number; power: number; fire: boolean };
type TvView = ReturnType<typeof burrowBlast.tvView>;
type Game = Parameters<Parameters<typeof playGame<unknown, ControlInput, TvView, PhoneView>>[2]>[0];

const send = (g: Game, player: number, value: Input) => g.input(player, { control: 'aim', value, at: g.now(), turn: g.pad(player).turn });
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
  send(g, player, input);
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

  it('hits a mole anywhere on its body, head included', () => {
    // A flat shot at head height: 13 above the feet of a mole 200 away, where the old low circle let it through.
    const head = { ...duel, targets: [duel.targets[0]!, { id: 'b', x: 160, y: 50 + MOLE_LIFT }] };
    let crossed = 0;
    for (let power = 60; power <= 100; power++) {
      for (let angle = 5; angle <= 40; angle++) {
        const free = simulateShot({ ...head, targets: [head.targets[0]!] }, 'a', angle, power);
        const through = free.path.some((x, i) => i % 2 === 0 && Math.abs(x - 160) < 2 && free.path[i + 1]! > 60 && free.path[i + 1]! < 68);
        if (!through) continue;
        crossed++;
        const shot = simulateShot(head, 'a', angle, power);
        expect(shot.end.kind, `${angle}/${power}`).toBe('boom');
        expect(Math.abs(shot.end.x - 160), `${angle}/${power}`).toBeLessThan(MOLE_RADIUS + 3);
      }
    }
    expect(crossed).toBeGreaterThan(5);
  });

  it('leaves the barrel at the height the TV aims from, clear of a bank beside the thrower', () => {
    // A bank that starts past the thrower's ledge and is as high as its hand: a shot over it used to blow up at once.
    const bank = flat(50);
    for (let i = 34; i <= 40; i++) bank[i] = 56;
    const shot = simulateShot({ ...duel, terrain: bank }, 'a', 20, 100);
    expect(shot.ms).toBeGreaterThan(500);
    expect(shot.end.x).toBeGreaterThan(150);
    expect(shot.path[1]).toBeGreaterThan(50 + THROW_LIFT);
  });

  it('is lost, not a splash or a blast, when it comes down outside the picture', () => {
    const edge = { ...duel, targets: [duel.targets[0]!, { id: 'b', x: 316, y: 50 + MOLE_LIFT }] };
    let justOutside = 0;
    for (let power = 20; power <= 100; power += 2) {
      for (let angle = 0; angle <= 80; angle += 2) {
        const { end } = simulateShot(edge, 'b', angle, power);
        if (end.x <= WIDTH) continue;
        expect(end.kind, `${angle}/${power}`).toBe('gone');
        // The ones that came down in the sea just past the edge used to be a splash off the screen.
        if (end.x < WIDTH + 20 && end.y <= duel.water + 3) justOutside++;
      }
    }
    expect(justOutside).toBeGreaterThan(0);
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
            expect(g.players.filter((_, i) => !g.pad(i).done)).toHaveLength(1);
            expect(JSON.stringify(view).length).toBeLessThan(4_000);
          },
          { seed },
        );
      }
    }
  });

  it('shows the aiming mole’s barrel on the TV, and takes no aim or shot from anyone else', () => {
    playGame(burrowBlast, 3, (g) => {
      const me = turn(g);
      const other = (me + 1) % 3;
      send(g, me, { angle: 33, power: 44, fire: false });
      expect(g.tv()).toMatchObject({ phase: 'aim', aim: { angle: 33, power: 44 } });

      const before = JSON.stringify(g.tv());
      send(g, other, { angle: 101, power: 91, fire: true });
      expect(JSON.stringify(g.tv())).toBe(before);
      expect(g.pad(other)).toMatchObject({ note: 'Watch the TV', use: [] });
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

      send(g, me, input);
      const flight = g.tv();
      expect(flight.phase).toBe('flight');
      expect(flight.shot).toEqual({ path: expected.path, ms: expected.ms, t0: g.now() + LAUNCH_MS });
      expect(flight.deadline).toBe(g.now() + LAUNCH_MS + expected.ms);
      // Nothing changes until the turnip lands, and a second tap cannot fire again.
      expect(flight.terrain).toEqual(before.terrain);
      send(g, me, { ...input, fire: true });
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
      expect(g.pad(foe)).toMatchObject({ use: ['aim'], done: false });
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

  it('hurts a mole whose head the blast reaches, as far as the blast is drawn', () => {
    let tried = 0;
    for (let seed = 1; seed <= 20; seed++) {
      playGame(burrowBlast, 2, (g) => {
        const me = turn(g);
        const foe = 1 - me;
        const at = mole(g, foe);
        const world = worldOf(g.tv());
        // The blast nearest the head that the old rule, measured to the feet alone, left harmless.
        let best: Input | null = null;
        let near = BLAST_RADIUS - 2;
        for (let angle = 0; angle <= 180; angle += 2) {
          for (let power = 10; power <= 100; power += 2) {
            const { end } = simulateShot(world, g.players[me]!.id, angle, power);
            if (end.kind !== 'boom' || Math.hypot(end.x - at.x, end.y - (at.y + MOLE_LIFT)) < BLAST_RADIUS) continue;
            const toHead = Math.hypot(end.x - at.x, end.y - (at.y + HEAD_LIFT));
            if (toHead < near) [near, best] = [toHead, { angle, power, fire: true }];
          }
        }
        if (!best) return;
        tried++;
        fire(g, me, best);
        expect(mole(g, foe).hp, `seed ${seed}`).toBeLessThan(MAX_HP);
      }, { seed });
    }
    expect(tried).toBeGreaterThan(3);
  });

  it('only calls a hit direct when the turnip landed on somebody else', () => {
    const hit = (id: string, damage: number) => ({ id, damage });
    expect(verdict({ hits: [] }, 'a')).toBe('dirt');
    expect(verdict({ hits: [hit('a', MAX_DAMAGE)] }, 'a')).toBe('own');
    expect(verdict({ hits: [hit('b', 1)] }, 'a')).toBe('caught');
    expect(verdict({ hits: [hit('a', 50), hit('b', 10)] }, 'a')).toBe('caught');
    expect(verdict({ hits: [hit('b', MAX_DAMAGE)] }, 'a')).toBe('direct');

    // In a game: a turnip dropped on a foe is direct, one dropped on the thrower is their own.
    playGame(burrowBlast, 2, (g) => {
      const me = turn(g);
      fire(g, me, aimAt(g, me, 1 - me));
      expect(verdict(g.tv().blast!, g.tv().turn)).toBe('direct');
    });
    playGame(burrowBlast, 2, (g) => {
      const me = turn(g);
      fire(g, me, { angle: 90, power: 10, fire: true });
      expect(g.tv().blast!.hits.map((h) => h.id)).toEqual([g.players[me]!.id]);
      expect(verdict(g.tv().blast!, g.tv().turn)).toBe('own');
    });
  });

  it('ranks the moles that went out by how long they lasted', () => {
    const game = playGame(burrowBlast, 4, (g) => {
      // Nobody fires: the flood takes them one at a time.
      for (let i = 0; i < 80 && !g.scores; i++) g.advance(TURN_MS);
      const order = g.tv();
      expect(order.phase).toBeDefined();
    });
    const scores = Object.values(game.scores!).sort((a, b) => a - b);
    // Nobody dealt damage, yet no two share a place unless the same rise of the water took them.
    expect(scores[0]).toBe(0);
    expect(scores[3]).toBe(MAX_HP * 3 + OUTLAST * 3);
    expect(scores[2]).toBeGreaterThan(scores[0]!);
    expect(scores[2]).toBeLessThanOrEqual(OUTLAST * 2);
  });

  it('goes on with a game saved before moles kept the order they went out in', () => {
    playGame(burrowBlast, 3, (g) => {
      for (let i = 0; i < 80 && g.tv().moles.every((m) => !m.out); i++) g.advance(TURN_MS);
      expect(g.scores).toBeNull();
      const saved = JSON.parse(JSON.stringify(g.save()), (key, value) => (key === 'outlasted' ? undefined : value));
      const old = playGame(burrowBlast, saved, (o) => {
        for (let i = 0; i < 80 && !o.scores; i++) o.advance(TURN_MS);
      });
      const scores = Object.values(old.scores!).sort((a, b) => a - b);
      expect(scores).toEqual([0, OUTLAST, MAX_HP * 2 + OUTLAST * 2]);
    });
  });

  it('never stands two moles close enough for their characters to overlap', () => {
    for (const { id } of LEVELS) {
      for (let seed = 1; seed <= 60; seed++) {
        playGame(burrowBlast, 8, (g) => {
          const xs = g.tv().moles.map((m) => m.x).sort((a, b) => a - b);
          for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!, `${id} seed ${seed}`).toBeGreaterThanOrEqual(APART);
        }, { seed, level: id });
      }
    }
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
        expect(g.pad(hunter)).toMatchObject({ note: 'Watch the TV' });
        const loser = (hunter + 1) % 3;
        expect(g.pad(loser)).toMatchObject({ note: 'Watch the TV', use: [] });
        // A knocked-out player's input is ignored.
        send(g, loser, { angle: 10, power: 10, fire: true });
        expect(g.scores).toBeNull();
        g.advance(DONE_MS);
      },
      { seed: 7 },
    );
    const [first, ...rest] = Object.entries(game.scores!).sort((a, b) => b[1] - a[1]);
    // 200 health taken from the two others, plus the 200 bonus for surviving.
    expect(first![1]).toBe(MAX_HP * 2 + MAX_HP * 2 + OUTLAST * 2);
    // The second one out lasted longer than the first.
    expect(rest.map(([, score]) => score)).toEqual([OUTLAST, 0]);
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
      expect(g.scores![g.players[1 - clumsy]!.id]).toBe(MAX_HP + OUTLAST);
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
    // Nobody dealt damage: the survivor, if there is one, is the only one with more than the points for lasting.
    expect(Object.values(game.scores!).filter((s) => s > OUTLAST * 3).length).toBeLessThanOrEqual(1);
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

  it('keeps the win of the last mole standing when their own shot was still coming down on them', () => {
    const game = playGame(burrowBlast, 2, (g) => {
      const me = turn(g);
      const foe = 1 - me;
      fire(g, me, aimAt(g, me, me));
      g.advance(BOOM_MS + TURN_MS);
      expect(turn(g)).toBe(me);
      expect(mole(g, me).hp).toBeLessThan(MAX_HP * 0.65);

      send(g, me, aimAt(g, me, me));
      g.leave(foe);
      g.advance(g.tv().deadline - g.now());
      expect(g.tv()).toMatchObject({ phase: 'done', blast: null, winner: g.players[me]!.id });
      expect(mole(g, me).out).toBeNull();
      g.advance(DONE_MS);
    });
    expect(Object.values(game.scores!)).toEqual([MAX_HP + OUTLAST]);
  });

  it('ranks a mole who left with the damage they dealt', () => {
    const game = playGame(burrowBlast, 3, (g) => {
      const me = turn(g);
      const foe = (me + 1) % 3;
      send(g, me, aimAt(g, me, foe));
      g.advance(g.tv().deadline - g.now());
      const dealt = MAX_HP - mole(g, foe).hp;
      expect(dealt).toBeGreaterThan(0);
      g.leave(me);
      g.leave(foe);
      g.advance(BOOM_MS + DONE_MS);
      // The second to leave lasted longer than the first.
      expect(g.left).toEqual({ [g.players[me]!.id]: dealt, [g.players[foe]!.id]: OUTLAST });
    });
    expect(game.scores).not.toBeNull();
  });

  it('lets a shot land after its shooter left', () => {
    playGame(burrowBlast, 3, (g) => {
      const me = turn(g);
      const foe = (me + 1) % 3;
      send(g, me, aimAt(g, me, foe));
      g.leave(me);
      expect(g.tv().phase).toBe('flight');
      g.advance(g.tv().deadline - g.now());
      expect(mole(g, foe).hp).toBeLessThan(MAX_HP);
      g.advance(BOOM_MS);
      expect(g.tv().phase).toBe('aim');
      expect(turn(g)).not.toBe(me);
    });
  });
});

describe('Burrow Blast levels', () => {
  const COUNTS = [2, 3, 4, 5, 6, 7, 8];
  /** Plays the start of a match of `count` on a level, for a few seeds. */
  const deals = (level: string, count: number, look: (view: TvView) => void) => {
    for (let seed = 1; seed <= 12; seed++) playGame(burrowBlast, count, (g) => look(g.tv()), { level, seed });
  };

  it('has the hills of today first, then the islands and the canyon', () => {
    expect(LEVELS.map(({ name }) => name)).toEqual(['Hills', 'Islands', 'Canyon']);
    playGame(burrowBlast, 2, (g) => expect(g.tv()).toMatchObject({ look: 'hills', water: 10 }));
    expect(HILLS.gust).toBe(1);
  });

  it('starts every mole on dry land of its own, on every level', () => {
    for (const { id } of LEVELS) {
      for (const count of COUNTS) {
        deals(id, count, ({ moles, water, terrain }) => {
          expect(terrain).toHaveLength(COLUMNS);
          // On the new levels the water also has a few turns to rise before it takes anyone.
          for (const m of moles) expect(m.y, id).toBeGreaterThan(water + (id === 'hills' ? 0 : 4 * FLOOD_RISE));
          expect(new Set(moles.map((m) => m.x)).size).toBe(count);
        });
      }
    }
  });

  it('puts the sea between the islands: one for each mole, or for two in a full room', () => {
    for (const count of COUNTS) {
      deals('islands', count, ({ terrain, water, moles }) => {
        const dry = terrain.map((h) => h > water);
        const shores = dry.flatMap((is, i) => (is && !dry[i - 1] ? [i * STEP] : []));
        expect(shores).toHaveLength(count <= 4 ? Math.max(3, count) : Math.ceil(count / 2));
        const homes = moles.map((m) => shores.filter((x) => x <= m.x).length);
        for (const island of new Set(homes)) expect(homes.filter((home) => home === island).length).toBeLessThanOrEqual(count <= 4 ? 1 : 2);
      });
    }
  });

  it('cuts a gorge with a pillar in it through the canyon, with water on both sides of the pillar', () => {
    deals('canyon', 4, ({ terrain, water }) => {
      const at = (x: number) => heightAt(terrain, x);
      expect(at(138)).toBeLessThan(water);
      expect(at(182)).toBeLessThan(water);
      expect(at(160)).toBeGreaterThan(75);
      expect(at(20)).toBeGreaterThan(at(120) + 30);
      expect(at(300)).toBeGreaterThan(at(200) + 30);
    });
  });

  it('blows harder on the islands, and hardest in the canyon', () => {
    const strongest = Object.fromEntries(
      LEVELS.map(({ id }) => {
        let most = 0;
        for (let seed = 1; seed <= 40; seed++) playGame(burrowBlast, 4, (g) => void (most = Math.max(most, Math.abs(g.tv().wind))), { level: id, seed });
        return [id, most];
      }),
    );
    expect(strongest.hills).toBeLessThanOrEqual(1);
    expect(strongest.islands).toBeGreaterThan(1.2);
    expect(strongest.islands).toBeLessThanOrEqual(1.5);
    expect(strongest.canyon).toBeGreaterThan(1.7);
    expect(strongest.canyon).toBeLessThanOrEqual(2);
  });

  it('leaves every mole somebody it can hit, in the strongest wind either way', () => {
    for (const { is: land } of [{ is: ISLANDS }, { is: CANYON }]) {
      for (const count of [2, 3, 5, 8]) {
        deals(land.look, count, (view) => {
          if (view.wind === 0) return;
          const world = { ...worldOf(view), wind: Math.sign(view.wind) * land.gust };
          for (const me of world.targets) {
            let reached = false;
            for (let angle = 20; angle <= 160 && !reached; angle += 5) {
              for (let power = 25; power <= 100 && !reached; power += 5) {
                const { end } = simulateShot(world, me.id, angle, power);
                reached = end.kind === 'boom' && world.targets.some((m) => m.id !== me.id && Math.hypot(m.x - end.x, m.y - end.y) < BLAST_RADIUS);
              }
            }
            expect(reached, `${land.look}, ${count} moles, wind ${world.wind}`).toBe(true);
          }
        });
      }
    }
  });

  it('ends on every level, even when nobody ever fires', () => {
    for (const { id } of LEVELS) {
      const game = playGame(burrowBlast, 5, (g) => {
        for (let i = 0; i < 80 && !g.scores; i++) g.advance(TURN_MS);
      }, { level: id });
      expect(Object.keys(game.scores ?? {}), id).toHaveLength(5);
    }
  });
});

describe('Burrow Blast with a phone that is gone', () => {
  it('moves the turn on from a mole whose phone is gone, and back to it once it has returned', () => {
    playGame(burrowBlast, 3, (g) => {
      const gone = turn(g);
      g.connection(gone, false);
      g.advance(AWAY_MS);
      const next = turn(g);
      expect(next).not.toBe(gone);
      expect(g.tv().phase).toBe('aim');
      // The turn after goes around the phone that is gone.
      g.advance(TURN_MS);
      expect([gone, next]).not.toContain(turn(g));
      g.connection(gone, true);
      g.advance(TURN_MS);
      expect(turn(g)).toBe(gone);
      expect(g.pad(gone).aim).toBeDefined();
    });
  });
});
