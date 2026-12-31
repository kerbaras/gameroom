import { describe, expect, it } from 'vitest';
import { LATE_MS, type ControlInput, type PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { GOAL, GRACE_MS, LEVELS, SETBACK, SPEED, goGoFreeze, placings, type Light } from './logic';

type Tv = ReturnType<typeof goGoFreeze.tvView>;
type Race = Played<ControlInput, Tv, PhoneView>;

const READY = 4_000;
/** How long the first green, amber and red of seed 1 lasted before there were levels. */
const CLASSIC_SEED_1 = [1_800, 850, 2_550];
/** The screens hear of a change with the next view. */
const VIEW = 50;
const press = (g: Race, player: number, at = g.now()) => g.input(player, { control: 'run', value: true, at });
const lift = (g: Race, player: number, at = g.now()) => g.input(player, { control: 'run', value: false, at });

const runner = (g: Race, player: number) => g.tv().runners[g.players[player]!.id]!;

/** Steps the clock until the light shows `light`, to the nearest 10 ms. */
function until(g: Race, light: Light): void {
  for (let i = 0; g.tv().light !== light; i++) {
    if (i > 2_000) throw new Error(`the light never turned ${light}`);
    g.advance(10);
  }
}

/** Runs player 0 honestly (let go on amber) until it is `metres` short of the flag or closer, standing on green. */
function runTo(g: Race, player: number, metres: number): void {
  for (;;) {
    until(g, 'green');
    press(g, player);
    while (g.tv().light === 'green') {
      const left = GOAL - metres - runner(g, player).pos - (SPEED * (g.now() - runner(g, player).since!)) / 1000;
      if (left <= 0) return lift(g, player);
      g.advance(10);
    }
    lift(g, player);
  }
}

describe('Go Go Freeze', () => {
  it('starts on red, and a thumb that is down early runs on the first green', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      expect(g.tv().light).toBe('red');
      press(g, 0);
      press(g, 1);
      lift(g, 1, g.now() + 1);
      g.advance(READY + VIEW);
      expect(g.tv().light).toBe('green');
      expect(runner(g, 0)).toMatchObject({ pos: 0, since: g.tv().startsAt, busts: 0 });
      expect(runner(g, 1)).toMatchObject({ pos: 0, since: null, busts: 0 });
    });
  });

  it('moves a runner while its thumb is down on green', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      g.advance(READY + VIEW);
      press(g, 0);
      g.advance(1_000);
      lift(g, 0);
      expect(runner(g, 0).pos).toBe(SPEED);
      expect(runner(g, 1).pos).toBe(0);
    });
  });

  it('brings home a runner who lifts just after the flag, before the next step', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      runTo(g, 0, 1);
      const need = ((GOAL - runner(g, 0).pos) / SPEED) * 1000;
      const intoStep = () => (g.now() + need - g.tv().startsAt) % 10;
      while (intoStep() < 2 || intoStep() > 5) g.advance(1);
      press(g, 0);
      g.advance(Math.ceil(need) + 1);
      expect(g.tv().finished).toEqual([]);
      lift(g, 0);
      expect(g.tv().finished).toEqual([g.players[0]!.id]);
    });
  });

  it('credits a late release up to when the thumb was lifted, not up to red', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      until(g, 'green');
      press(g, 0);
      until(g, 'amber');
      const { since } = runner(g, 0);
      const redAt = g.tv().nextAt;
      const liftedAt = redAt - 200;
      g.advance(redAt + 100 - g.now());
      expect(g.tv().light).toBe('red');
      lift(g, 0, liftedAt);
      expect(runner(g, 0)).toMatchObject({ busts: 0, since: null });
      expect(runner(g, 0).pos).toBeCloseTo((SPEED * (liftedAt - since!)) / 1000, 2);
    });
  });

  it('warns with amber, telling screens when red lands', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      g.advance(READY + VIEW);
      expect(g.tv().nextAt).toBe(0);
      until(g, 'amber');
      const redAt = g.tv().nextAt;
      expect(redAt).toBeGreaterThan(g.now());
      g.advance(redAt - g.now() + VIEW);
      expect(g.tv()).toMatchObject({ light: 'red', redAt });
    });
  });

  it('sends back a runner who presses on red', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      runTo(g, 0, GOAL - 24);
      const before = runner(g, 0).pos;
      until(g, 'red');
      g.advance(GRACE_MS + 50);
      press(g, 0);
      expect(runner(g, 0)).toMatchObject({ pos: before - SETBACK, out: true, busts: 1, since: null });
      // Out until the next green, and not punished twice.
      lift(g, 0);
      press(g, 0);
      expect(runner(g, 0).busts).toBe(1);
      until(g, 'green');
      expect(runner(g, 0).out).toBe(false);
      press(g, 0);
      expect(runner(g, 0).since).toBe(g.now());
    });
  });

  it('never sends a runner behind the start', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      g.advance(READY + VIEW);
      until(g, 'red');
      g.advance(GRACE_MS + 50);
      press(g, 0);
      expect(runner(g, 0)).toMatchObject({ pos: 0, busts: 1 });
    });
  });

  it('sends back a runner still holding after red, keeping only the ground made before red', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      runTo(g, 0, GOAL - 30);
      const before = runner(g, 0).pos;
      g.advance(10);
      until(g, 'green');
      press(g, 0);
      const since = g.now();
      until(g, 'red');
      const ran = (SPEED * (g.tv().redAt - since)) / 1000;
      g.advance(GRACE_MS + LATE_MS + VIEW);
      expect(runner(g, 0).busts).toBe(1);
      expect(runner(g, 0).pos).toBeCloseTo(before + ran - SETBACK, 1);
    });
  });

  it('tells a caught runner to lift only while its thumb is still down', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      const note = (player: number) => {
        g.advance(VIEW);
        return g.pad(player).note;
      };
      until(g, 'green');
      press(g, 0);
      press(g, 1);
      until(g, 'red');
      // Ann lets go too late; Bob never lets go.
      g.advance(GRACE_MS + 50);
      lift(g, 0);
      expect(runner(g, 0)).toMatchObject({ out: true, busts: 1 });
      expect(note(0)).toBe('Wait for green');
      g.advance(LATE_MS);
      expect(runner(g, 1)).toMatchObject({ out: true, busts: 1 });
      expect(note(1)).toBe('Lift your thumb');
      lift(g, 1);
      expect(note(1)).toBe('Wait for green');
      // Nothing tells Ann to lift while she runs the next green.
      until(g, 'green');
      press(g, 0);
      expect(note(0)).toBe('Watch the light on the TV');
    });
  });

  it('forgives a thumb that lifts just after red', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      g.advance(READY + VIEW);
      press(g, 0);
      const since = g.now();
      until(g, 'red');
      const redAt = g.tv().redAt;
      g.advance(redAt + GRACE_MS - 20 - g.now());
      lift(g, 0);
      g.advance(2_000);
      expect(runner(g, 0).busts).toBe(0);
      // Ground stops counting at red, so lifting late gains nothing.
      expect(runner(g, 0).pos).toBeCloseTo((SPEED * (redAt - since)) / 1000, 1);
    });
  });

  it('counts a release sent on time that arrives late over a slow link', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      g.advance(READY + VIEW);
      press(g, 0);
      until(g, 'red');
      const liftedAt = g.now() + 100;
      g.advance(100 + 500);
      lift(g, 0, liftedAt);
      g.advance(2_000);
      expect(runner(g, 0).busts).toBe(0);
    });
  });

  it('does not let a phone claim its thumb moved long ago or in the future', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      g.advance(READY + VIEW);
      g.advance(1_000);
      press(g, 0, g.now() - 60_000);
      expect(runner(g, 0).since).toBe(g.now() - LATE_MS);
      lift(g, 0, g.now() + 60_000);
      expect(runner(g, 0).pos).toBe((SPEED * LATE_MS) / 1000);

      until(g, 'red');
      g.advance(GRACE_MS + LATE_MS + 100);
      const busts = runner(g, 1).busts;
      press(g, 1, g.tv().redAt - 1_000);
      expect(runner(g, 1).busts).toBe(busts + 1);
    });
  });

  it('judges a press by the light it was made under, not the light it arrives under', () => {
    playGame(goGoFreeze, 3, (g: Race) => {
      runTo(g, 0, GOAL - 30);
      runTo(g, 1, GOAL - 30);
      const [ann, bob] = [runner(g, 0).pos, runner(g, 1).pos];
      until(g, 'green');
      until(g, 'red');
      const redAt = g.tv().redAt;
      const pressedAt = redAt - 300;
      // Ann pressed on amber; it arrives on red. She ran until red and let go in time.
      g.advance(100);
      press(g, 0, pressedAt);
      lift(g, 0);
      expect(runner(g, 0)).toMatchObject({ busts: 0 });
      expect(runner(g, 0).pos).toBeCloseTo(ann + (SPEED * (redAt - pressedAt)) / 1000, 1);
      // Bob pressed at the end of red; it arrives just after green. He starts with the green, not before it.
      until(g, 'green');
      g.advance(100);
      press(g, 1, g.now() - 500);
      expect(runner(g, 1)).toMatchObject({ pos: bob, busts: 0 });
      expect(runner(g, 1).since).toBeGreaterThan(g.now() - 120);
    });
  });

  it('gives the flag to a runner whose late press crossed it before red', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      runTo(g, 0, 2);
      until(g, 'red');
      g.advance(100);
      press(g, 0, g.tv().redAt - 400);
      expect(runner(g, 0)).toMatchObject({ pos: GOAL, since: null, busts: 0 });
      expect(g.tv().finished).toEqual(['p1']);
    });
  });

  it('counts the stretch being run when time runs out', () => {
    // The light is random, so look for a race whose clock stops while it is green or amber.
    for (let seed = 1; seed < 200; seed++) {
      let held = false;
      const game = playGame(
        goGoFreeze,
        2,
        (g: Race) => {
          g.advance(READY + VIEW);
          press(g, 0);
          g.advance(500);
          lift(g, 0);
          // Bob has banked nothing, but passes Ann's 4 m before the clock stops.
          g.advance(g.tv().endsAt - g.now() - 1_000);
          const before = g.tv().light;
          press(g, 1);
          g.advance(990);
          held = before !== 'red' && g.tv().light !== 'red';
          g.advance(10);
          expect(g.tv().over).toBe(true);
          g.advance(2_500);
        },
        { seed },
      );
      if (!held) continue;
      expect(game.scores).toEqual({ p2: 2, p1: 1 });
      return;
    }
    throw new Error('no race ended on green');
  });

  it('starts a press made a moment before green on green', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      g.advance(READY - 100);
      press(g, 0);
      expect(runner(g, 0).since).toBe(g.tv().startsAt);
      g.advance(100 + 1_000);
      lift(g, 0);
      expect(runner(g, 0)).toMatchObject({ pos: SPEED, busts: 0 });
    });
  });

  it('rejects input that is not a press or release', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      g.advance(READY + VIEW);
      g.rawInput(0, { control: 'run', value: 'yes', at: g.now() });
      g.rawInput(0, { control: 'run', value: true });
      g.rawInput(0, { control: 'run', value: true, at: Number.NaN });
      expect(runner(g, 0).since).toBeNull();
    });
  });

  it('takes the first runner home as the winner and gives the rest a last call', () => {
    const game = playGame(goGoFreeze, ['Ann', 'Bob', 'Cy'], (g: Race) => {
      runTo(g, 0, 1);
      runTo(g, 1, 40);
      until(g, 'green');
      press(g, 0);
      g.advance(200);
      expect(g.tv().finished).toEqual(['p1']);
      expect(runner(g, 0)).toMatchObject({ pos: GOAL, since: null });
      expect(g.scores).toBeNull();
      expect(g.tv().endsAt).toBeLessThanOrEqual(g.now() + 12_000);
      // A finished runner cannot be caught.
      until(g, 'red');
      g.advance(GRACE_MS + 50);
      press(g, 0);
      expect(runner(g, 0).busts).toBe(0);
      g.advance(12_000);
    });
    expect(game.scores).toEqual({ p1: 3, p2: 2, p3: 1 });
  });

  it('ends shortly after everyone is home', () => {
    const game = playGame(goGoFreeze, 2, (g: Race) => {
      runTo(g, 0, 1);
      runTo(g, 1, 1);
      until(g, 'green');
      press(g, 0);
      g.advance(150);
      expect(g.tv().finished).toEqual(['p1']);
      press(g, 1);
      g.advance(150);
      expect(g.tv().finished).toEqual(['p1', 'p2']);
      expect(g.scores).toBeNull();
      g.advance(2_500);
    });
    expect(game.scores).toEqual({ p1: 2, p2: 1 });
  });

  it('calls the race on distance when time runs out, sharing tied places', () => {
    const game = playGame(goGoFreeze, 3, (g: Race) => {
      g.advance(READY + VIEW);
      press(g, 1);
      g.advance(500);
      lift(g, 1);
      g.advance(100_000 + 2_500);
    });
    expect(game.scores).toEqual({ p2: 3, p1: 2, p3: 2 });
  });

  it('carries on without a runner who leaves, and ends once the rest are home', () => {
    const game = playGame(goGoFreeze, 3, (g: Race) => {
      runTo(g, 0, 0);
      g.advance(10);
      until(g, 'green');
      press(g, 1);
      g.leave(1);
      expect(Object.keys(g.tv().runners)).toEqual(['p1', 'p3']);
      g.leave(2);
      expect(g.tv().over).toBe(true);
      g.advance(2_500);
    });
    expect(game.scores).toEqual({ p1: 1 });
  });

  it('never ranks a runner who left short of the flag above the ones who ran on', () => {
    const game = playGame(goGoFreeze, 3, (g: Race) => {
      runTo(g, 0, GOAL / 2);
      g.leave(0);
      runTo(g, 1, 0);
      g.advance(100_000);
    });
    expect(game.left).toEqual({ p1: 0 });
    expect(game.scores).toEqual({ p2: 2, p3: 1 });
  });

  it('ranks finishers by arrival and the rest by distance', () => {
    expect(placings({ a: 100, b: 100, c: 40, d: 40, e: 0 }, ['b', 'a'])).toEqual({ b: 1, a: 2, c: 3, d: 3, e: 5 });
  });
  it('runs a thumb that landed just after red and stayed down on the next green', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      g.advance(READY + VIEW);
      until(g, 'red');
      press(g, 0);
      until(g, 'green');
      g.advance(1_000);
      expect(runner(g, 0)).toMatchObject({ busts: 0, out: false });
      expect(runner(g, 0).since).not.toBeNull();
      lift(g, 0);
      expect(runner(g, 0).pos).toBeGreaterThan(SPEED * 0.9);
    });
  });

  it('starts a caught runner who presses a moment before green on green, like anyone else', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      g.advance(READY + VIEW);
      until(g, 'red');
      g.advance(GRACE_MS + 100);
      press(g, 0);
      lift(g, 0, g.now() + 1);
      expect(runner(g, 0)).toMatchObject({ out: true, busts: 1 });
      const green = g.tv().nextAt;
      g.advance(green - 90 - g.now());
      press(g, 0);
      g.advance(1_000);
      expect(runner(g, 0)).toMatchObject({ out: false, since: green, busts: 1 });
    });
  });

  it('tells a caught runner who presses again on red to lift, as that thumb will not run on green', () => {
    playGame(goGoFreeze, 2, (g: Race) => {
      g.advance(READY + VIEW);
      until(g, 'red');
      g.advance(GRACE_MS + 100);
      press(g, 0);
      lift(g, 0, g.now() + 1);
      g.advance(VIEW);
      expect(g.pad(0).note).toBe('Wait for green');
      press(g, 0);
      g.advance(VIEW);
      expect(g.pad(0).note).toBe('Lift your thumb');
      until(g, 'green');
      g.advance(500);
      expect(runner(g, 0)).toMatchObject({ pos: 0, since: null, busts: 1 });
      expect(g.pad(0).note).toBe('Lift your thumb');
    });
  });

  it('gives no points, so names no winner, when everyone ends on the start line', () => {
    const game = playGame(goGoFreeze, 2, (g: Race) => g.advance(READY + 100_000 + 2_500));
    expect(game.scores).toEqual({ p1: 0, p2: 0 });
  });


  describe('levels', () => {
    /** Every light of a race, as the TV is told it: each one's name and how long it stayed lit. */
    function lightsOf(level: string | undefined, seed: number) {
      const lights: Array<{ light: Light; ms: number; bluff: boolean }> = [];
      let goal = 0;
      playGame(
        goGoFreeze,
        2,
        (g) => {
          g.advance(READY + 10);
          goal = g.tv().goal;
          for (let was = '', since = g.now(); g.scores === null; g.advance(10)) {
            const { light, bluff } = g.tv();
            if (light === was) lights.at(-1)!.bluff ||= bluff;
            else {
              if (lights.length) lights.at(-1)!.ms = g.now() - since;
              lights.push({ light, ms: 0, bluff });
              [was, since] = [light, g.now()];
            }
          }
          lights.pop();
          // Red until the first view of the race.
          if (lights[0]?.light === 'red') lights.shift();
        },
        { seed, level },
      );
      return { lights, goal };
    }
    const mean = (ms: number[]) => ms.reduce((sum, n) => sum + n, 0) / ms.length;
    const lit = (lights: ReturnType<typeof lightsOf>['lights'], light: Light) => lights.filter((l) => l.light === light).map((l) => l.ms);

    it('offers Classic, Quick Lights and Fake Out, and a race that names none is on Classic', () => {
      expect(goGoFreeze.levels).toEqual([
        { id: 'classic', name: 'Classic' },
        { id: 'quick-lights', name: 'Quick Lights' },
        { id: 'fake-out', name: 'Fake Out' },
      ]);
      for (const level of [undefined, 'nowhere']) expect(lightsOf(level, 7)).toEqual(lightsOf('classic', 7));
    });

    it('Classic is the race it always was: 100 m, green then amber then red, the lights as long as ever', () => {
      for (const seed of [1, 7, 42]) {
        const { lights, goal } = lightsOf('classic', seed);
        expect(goal).toBe(100);
        lights.forEach(({ light, ms, bluff }, i) => {
          expect(light).toBe((['green', 'amber', 'red'] as const)[i % 3]);
          const [min, max] = { green: [1_800, 4_200], amber: [600, 1_100], red: [2_200, 3_800] }[light] as [number, number];
          expect(ms).toBeGreaterThanOrEqual(min);
          expect(ms).toBeLessThanOrEqual(max);
          expect(bluff).toBe(false);
        });
      }
      // The first lights of a seed, as they were before there were levels.
      expect(lightsOf('classic', 1).lights.slice(0, 3).map((l) => l.ms)).toEqual(CLASSIC_SEED_1);
    });

    it('Quick Lights has about half the green and less warning, and never bluffs', () => {
      for (const seed of [1, 7, 42]) {
        const [classic, quick] = [lightsOf('classic', seed).lights, lightsOf('quick-lights', seed).lights];
        expect(mean(lit(quick, 'green'))).toBeLessThan(mean(lit(classic, 'green')) * 0.65);
        expect(Math.max(...lit(quick, 'green'))).toBeLessThanOrEqual(2_200);
        expect(Math.max(...lit(quick, 'amber'))).toBeLessThanOrEqual(800);
        expect(quick.some((l) => l.bluff)).toBe(false);
        expect(lightsOf('quick-lights', seed).goal).toBe(GOAL);
      }
    });

    it('Fake Out is 130 m, and some of its ambers go back to green, never two in a row', () => {
      let [bluffs, ambers] = [0, 0];
      for (const seed of [1, 7, 42, 99]) {
        const { lights, goal } = lightsOf('fake-out', seed);
        expect(goal).toBe(130);
        lights.forEach(({ light, bluff }, i) => {
          if (light !== 'amber' || i + 1 >= lights.length) return;
          ambers++;
          // A bluff is said so only to turn the screens the right way, and is followed by green; a real one by red.
          expect(lights[i + 1]!.light).toBe(bluff ? 'green' : 'red');
          if (!bluff) return;
          bluffs++;
          expect(lights[i + 3]?.light ?? 'red').toBe('red');
        });
      }
      expect(bluffs / ambers).toBeGreaterThan(0.2);
      expect(bluffs / ambers).toBeLessThan(0.5);
    });

    it('holding through a bluff keeps running and is not caught; holding through a real amber is', () => {
      playGame(
        goGoFreeze,
        2,
        (g) => {
          g.advance(READY);
          press(g, 0);
          let [bluffed, caught] = [false, false];
          for (let was: Light = 'green', busts = 0; !(bluffed && caught) && g.scores === null; g.advance(10)) {
            const { light, bluffedAt } = g.tv();
            const me = runner(g, 0);
            if (was === 'amber' && light === 'green') {
              // Through the bluff without a pause: still running from before it, and further on.
              expect(bluffedAt).toBeGreaterThan(0);
              if (me.since !== null && !bluffed) {
                expect(me).toMatchObject({ out: false, busts });
                bluffed = true;
              }
            }
            caught ||= me.out;
            if (light === 'green' && me.since === null && !me.out) press(g, 0);
            if (me.out) lift(g, 0);
            [was, busts] = [light, me.busts];
          }
          expect([bluffed, caught]).toEqual([true, true]);
        },
        { seed: 7, level: 'fake-out' },
      );
    });

    it('a press made during a bluff that arrives on the green after it has run since it was made', () => {
      playGame(
        goGoFreeze,
        2,
        (g) => {
          g.advance(READY);
          // To the first bluff, then just into the green after it.
          for (let was: Light = 'green'; !(was === 'amber' && g.tv().light === 'green'); g.advance(10)) was = g.tv().light;
          const pressedAt = g.now() - 150;
          press(g, 0, pressedAt);
          expect(runner(g, 0).since).toBe(pressedAt);
          lift(g, 0);
          expect(runner(g, 0).pos).toBeCloseTo((SPEED * (g.now() - pressedAt)) / 1000, 1);
        },
        { seed: 7, level: 'fake-out' },
      );
    });

    it('a runner who stops for every amber gets home on every level, and the phone fills to that level\u2019s flag', () => {
      for (const { id, is } of LEVELS) {
        const game = playGame(
          goGoFreeze,
          2,
          (g) => {
            g.advance(READY);
            for (let was = ''; g.scores === null; g.advance(50)) {
              const { light } = g.tv();
              if (light !== was && light === 'green') press(g, 0);
              if (light !== was && light === 'amber') lift(g, 0);
              was = light;
              if (g.scores === null && runner(g, 0).pos < is.goal) expect((g.pad(0) as { fill: number }).fill).toBeCloseTo(runner(g, 0).pos / is.goal, 5);
            }
          },
          { seed: 3, level: id },
        );
        expect(game.scores!.p1).toBe(2);
      }
    });
  });
});
