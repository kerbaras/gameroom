import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { playGame } from './testing';
import { Controller } from './Controller';
import { blow, fling, game, hold, mash, MAX_BATCH, peek, shake, steer, swipe, tap, walk, type PhoneView } from '.';
import { LATE_MS } from './game';
import { AWAY_MS } from './away';
import type { Control } from './controls';

/** Runners on a random track: holding runs, a tap jumps. */
const runners = (round: { count?: number; kept?: () => number } = {}) =>
  game({ id: 'runners', name: 'Runners', blurb: '', players: [1, 8] })
    .world({
      map: (rng) => ({ length: Math.floor(rng() * 1e6) }),
      spawn: (index) => ({ lane: index, x: 0, jumps: 0, running: false }),
      physics: {
        stepMs: 20,
        step({ bodies }) {
          for (const body of Object.values(bodies)) if (body.running) body.x++;
        },
      },
    })
    .round({ readyMs: 1_000, playMs: 5_000, outroMs: 500, score: (body) => body.x, ...round })
    .control('run', hold('Hold to run', 'Running'), (body, held) => {
      body.running = held;
    });

const twoControls = runners()
  .control('jump', tap('Jump'), (body) => {
    body.jumps++;
  })
  .build({ tv: (world, clock) => ({ ...world, ...clock }), phone: (body) => ({ big: String(body.x) }) });

const run = (value: boolean, at: number) => ({ control: 'run', value, at });

describe('the engine', () => {
  it('waits for the countdown, then steps the physics by the clock and ends with the scores', () => {
    const played = playGame(twoControls, 2, (g) => {
      g.input(0, run(true, 1));
      g.advance(1_000);
      expect(g.tv()).toMatchObject({ t: 0, bodies: { p1: { x: 0, running: true } } });
      g.advance(1_000);
      expect(g.tv()).toMatchObject({ t: 1_000, bodies: { p1: { x: 50 }, p2: { x: 0 } } });
      g.advance(4_499);
      expect(g.scores).toBeNull();
      g.advance(1);
    });
    expect(played.scores).toEqual({ p1: 275, p2: 0 });
  });

  it('ignores a press that arrives after its newer release, also from a phone whose clock runs ahead', () => {
    playGame(twoControls, 1, (g) => {
      const ahead = g.now() + 300;
      g.input(0, run(false, ahead + 2));
      g.advance(10);
      g.input(0, run(true, ahead + 1));
      expect(g.pad(0).held).toEqual([]);
      expect(g.tv().bodies.p1!.running).toBe(false);
      g.input(0, run(true, ahead + 3));
      expect(g.pad(0).held).toEqual(['run']);
    });
  });

  it('hears a tab that takes over the seat of one whose clock ran ahead', () => {
    playGame(twoControls, 1, (g) => {
      g.input(0, run(true, g.now() + 300));
      g.connection(0, true);
      g.advance(10);
      g.input(0, run(false, g.now()));
      expect(g.pad(0).held).toEqual([]);
    });
  });

  it('gives the same map for the same seed and another for another', () => {
    const mapOf = (seed: number) => {
      let length = 0;
      playGame(twoControls, 1, (g) => (length = g.tv().map.length), { seed });
      return length;
    };
    expect(mapOf(3)).toBe(mapOf(3));
    expect(mapOf(3)).not.toBe(mapOf(4));
  });

  describe('a steered race to 1 000', () => {
    const steered = game({ id: 'steered', name: 'Steered', blurb: '', players: [1, 8] })
      .world({
        spawn: () => ({ x: 0, by: 0, heard: -1 }),
        physics: { stepMs: 20, step: ({ bodies }) => Object.values(bodies).forEach((body) => (body.x += 20 * body.by)) },
      })
      .round({ readyMs: 1_000, playMs: 60_000, outroMs: 500, score: (body) => body.x, over: ({ bodies }) => Object.values(bodies).some((b) => b.x >= 1_000) })
      .control('lean', steer('x', 'Tilt', 'Hold a side'), (body, by, _world, { t }) => Object.assign(body, { by, heard: t }))
      .build({ tv: (world, clock) => ({ ...world, ...clock }), phone: (body, { bodies }, { t }) => ({ note: `${body.x} of ${Object.keys(bodies).length} at ${t}` }) });
    const lean = (value: unknown, at: number) => ({ control: 'lean', value: value as number, at });

    it('keeps the newest lean, refuses one off the scale and centres a phone that is lost', () => {
      playGame(steered, 2, (g) => {
        g.input(0, lean(1, 2));
        g.input(0, lean(-1, 1));
        for (const bad of [1.1, true, 'left']) g.rawInput(0, lean(bad, 3));
        expect(g.tv().bodies.p1).toEqual({ x: 0, by: 1, heard: -1_000 });
        expect(g.pad(0).held).toEqual(['lean']);
        g.advance(1_200);
        expect(g.pad(0).note).toBe('200 of 2 at 200');
        g.connection(0, false);
        expect(g.tv().bodies.p1).toMatchObject({ x: 200, by: 0, heard: 200 });
      });
    });

    it('ends as soon as the world says it is over, and after the outro', () => {
      const played = playGame(steered, 2, (g) => {
        g.input(0, lean(1, 1));
        g.advance(2_000);
        expect(g.tv().finishAt).toBe(g.now());
        g.advance(499);
        expect(g.scores).toBeNull();
        g.advance(1);
      });
      expect(played.scores).toEqual({ p1: 1_500, p2: 0 });
    });

    it('says which half steers until the start on a phone that cannot feel a lean, then draws it alone', () => {
      const view: PhoneView = { startsAt: 1_000, finishAt: 9_000, held: [], made: {}, more: false };
      const phone = (now: number) => renderToStaticMarkup(createElement(Controller, { controls: steered.controls, view, send: () => {}, now: () => now }));
      expect(phone(0)).toContain('<span>Hold a side</span>');
      expect(phone(2_000)).not.toContain('<span>Hold a side</span>');
      for (const now of [0, 2_000]) expect(phone(now)).toContain('controller__stick--x');
    });
  });

  it('drops a press that arrives after its release, and counts every tap', () => {
    playGame(twoControls, 1, (g) => {
      g.input(0, run(false, 20));
      g.input(0, run(true, 10));
      expect(g.pad(0).held).toEqual([]);
      g.input(0, { control: 'jump', value: true, at: 5 });
      g.input(0, { control: 'jump', value: true, at: 4 });
      expect(g.tv().bodies.p1!.jumps).toBe(2);
    });
  });

  it('lets go for a phone that dropped and goes on without a player who left', () => {
    playGame(twoControls, 2, (g) => {
      g.input(0, run(true, 1));
      g.connection(0, false);
      expect(g.tv().bodies.p1!.running).toBe(false);
      g.leave(0);
      g.input(0, run(true, 2));
      expect(Object.keys(g.tv().bodies)).toEqual(['p2']);
    });
  });

  it('ranks a player who left with the score they had', () => {
    const { scores, left } = playGame(twoControls, 2, (g) => {
      g.input(0, run(true, 1));
      g.advance(2_000);
      g.leave(0);
      g.advance(4_500);
    });
    expect(scores).toEqual({ p2: 0 });
    expect(left).toEqual({ p1: 50 });
  });

  it('ranks a player who left with what the game says a round they left is worth', () => {
    const race = runners({ count: 2, kept: () => 0 }).build({ tv: (world) => world, phone: () => ({}) });
    const { scores, left } = playGame(race, 3, (g) => {
      g.input(0, run(true, 1));
      g.input(1, run(true, 1));
      g.advance(2_000);
      g.leave(0);
      g.advance(4_500 + 2_000);
      g.leave(1);
      g.advance(4_500);
    });
    // The first runner left the round they were ahead in; the second keeps the round they finished.
    expect(left).toEqual({ p1: 0, p2: 275 });
    expect(scores).toEqual({ p3: 0 });
  });

  it('accepts only what the declared controls can send', () => {
    playGame(twoControls, 1, (g) => {
      g.rawInput(0, { control: 'jump', value: false, at: 1 });
      g.rawInput(0, { control: 'jump', value: 'left', at: 1 });
      g.rawInput(0, { control: 'fly', value: true, at: 1 });
      g.rawInput(0, { control: 'run', value: true });
      expect(g.tv().bodies.p1).toMatchObject({ jumps: 0, running: false });
    });
  });

  it('refuses a third control, a name used twice and a game without controls', () => {
    const jumps = runners().control('jump', tap('Jump'), () => {});
    const views = { tv: () => null };
    const three = jumps.control('dodge', swipe('Dodge'), () => {});
    expect(() => three.build(views)).toThrow('at most 2 controls');
    expect(() => three.seats({ all: ['run', 'jump', 'dodge'] }).build(views)).toThrow('at most 2 controls');
    expect(() => three.seats({ feet: ['run', 'fly'] }).build(views)).toThrow('no control named "fly"');
    expect(() => runners().control('run', tap('Run'), () => {})).toThrow('two controls are named "run"');
    const bare = game({ id: 'bare', name: '', blurb: '', players: [1, 8] })
      .world({ map: () => null, spawn: () => null, physics: { stepMs: 20, step: () => {} } })
      .round({ readyMs: 0, playMs: 1, outroMs: 0, score: () => 0 });
    expect(() => bare.build({ tv: () => null, phone: () => ({ big: '' }) })).toThrow('needs a control');
  });
});

describe('a game of rounds', () => {
  const dates: number[] = [];
  const rounds = game({ id: 'rounds', name: 'Rounds', blurb: '', players: [2, 8] })
    .world({
      map: (rng) => ({ start: rng(), done: false }),
      spawn: (index, _count, map) => ({ x: map.start + index, presses: 0 }),
      physics: { stepMs: 10, viewMs: 50, step: () => {} },
    })
    .round({ count: 2, readyMs: 1_000, playMs: 5_000, outroMs: 500, score: (body) => body.presses, over: ({ map }) => map.done })
    .control('press', hold('Press', 'Pressed', { fullMs: 800, mostMs: 2_000 }), (body, down, { map }, { t, madeAt }) => {
      dates.push(t - madeAt);
      if (down) body.presses++;
      if (body.presses === 3) map.done = true;
    })
    .build({ tv: ({ map, bodies }, { t, round }, scores) => ({ start: map.start, bodies, t, round, scores }) });
  const press = (value: boolean, at: number) => ({ control: 'press', value, at });

  it('plays each round in a new world and adds the scores up', () => {
    const played = playGame(rounds, 2, (g) => {
      const { start } = g.tv();
      g.advance(1_050);
      expect(g.tv().t).toBe(50);
      for (let i = 0; i < 3; i++) g.input(0, press(true, g.now() + i - 10));
      g.advance(50);
      expect(g.pad(0)).toMatchObject({ finishAt: g.now(), more: true });
      g.advance(500);
      expect(g.tv()).toMatchObject({ round: 2, t: 0, scores: { p1: 3, p2: 0 }, bodies: { p1: { presses: 0 } } });
      expect(g.tv().start).not.toBe(start);
      expect(g.pad(0)).toMatchObject({ startsAt: g.now() + 1_000, held: [], more: false });
      g.advance(1_000);
      g.input(1, press(true, g.now()));
      g.advance(5_500);
    });
    expect(played.scores).toEqual({ p1: 3, p2: 1 });
  });

  it('ends after the round in which too few players are left', () => {
    const played = playGame(rounds, 2, (g) => {
      g.leave(1);
      expect(g.pad(0).more).toBe(false);
      g.advance(6_500);
    });
    expect(played.scores).toEqual({ p1: 0 });
  });

  it('dates an input to when the phone made it, never far back or in the future', () => {
    playGame(rounds, 2, (g) => {
      g.advance(2_000);
      dates.length = 0;
      g.input(0, press(true, g.now() - 5_000));
      g.input(0, press(false, g.now() - 200));
      g.input(0, press(true, g.now() + 60_000));
      expect(dates).toEqual([LATE_MS, 200, 0]);
      // A clock that ran ahead once does not deafen the server to what the phone says after it reloads.
      g.connection(0, false);
      g.connection(0, true);
      g.advance(100);
      g.input(0, press(true, g.now()));
      expect(g.pad(0).held).toEqual(['press']);
    });
  });
});

describe('a game of seats', () => {
  const kart = game({ id: 'kart', name: 'Kart', blurb: '', players: [2, 2] })
    .world({ spawn: (index) => ({ seat: index ? 'feet' : 'hands', did: [] as string[] }) })
    .round({ readyMs: 0, playMs: 5_000, outroMs: 0, score: (body) => body.did.length })
    .control('wheel', walk('x', 'Steer'), (body) => body.did.push('wheel'))
    .control('gas', tap('Gas'), (body) => body.did.push('gas'))
    .control('brake', tap('Brake'), (body) => body.did.push('brake'))
    .seats({ hands: ['wheel'], feet: ['gas', 'brake'] })
    .build({ tv: ({ bodies }) => bodies, phone: ({ seat }) => ({ seat }) });

  it("puts only a seat's controls on the phone, and hears only those", () => {
    playGame(kart, 2, (g) => {
      expect(g.pad(0).use).toEqual(['wheel']);
      expect(g.pad(1).use).toEqual(['gas', 'brake']);
      g.advance(10);
      g.input(0, { control: 'gas', value: true, at: g.now() });
      g.input(1, { control: 'gas', value: true, at: g.now() });
      expect(g.tv()).toMatchObject({ p1: { did: [] }, p2: { did: ['gas'] } });
    });
  });

  it('lets go of what a player held in the seat they leave', () => {
    const relay = game({ id: 'relay', name: 'Relay', blurb: '', players: [1, 1] })
      .world({
        spawn: () => ({ seat: 'one', run: false, duck: false }),
        physics: {
          stepMs: 100,
          step({ bodies }, t) {
            for (const body of Object.values(bodies)) body.seat = t < 1_000 ? 'one' : 'two';
          },
        },
      })
      .round({ readyMs: 0, playMs: 5_000, outroMs: 0, score: () => 0 })
      .control('run', hold('Run', 'Running'), (body, down) => (body.run = down))
      .control('duck', hold('Duck', 'Ducking'), (body, down) => (body.duck = down))
      .seats({ one: ['run', 'duck'], two: ['duck'] })
      .build({ tv: ({ bodies }) => bodies.p1, phone: ({ seat }) => ({ seat }) });
    playGame(relay, 1, (g) => {
      g.input(0, { control: 'run', value: true, at: g.now() });
      g.input(0, { control: 'duck', value: true, at: g.now() });
      g.advance(900);
      expect(g.pad(0).held).toEqual(['run', 'duck']);
      g.advance(400);
      expect(g.tv()).toMatchObject({ seat: 'two', run: false, duck: true });
      expect(g.pad(0).held).toEqual(['duck']);
    });
  });

  it('counts what was done in a seat just left, up to the move, and nothing more', () => {
    const did: Array<[boolean, number]> = [];
    const relay = game({ id: 'relay', name: 'Relay', blurb: '', players: [1, 1] })
      .world({
        spawn: () => ({ seat: 'one' }),
        physics: {
          stepMs: 100,
          step({ bodies }, t) {
            for (const body of Object.values(bodies)) body.seat = t < 1_000 ? 'one' : 'two';
          },
        },
      })
      .round({ readyMs: 0, playMs: 5_000, outroMs: 0, score: () => 0 })
      .control('run', hold('Run', 'Running'), (_, down, _world, { madeAt }) => void did.push([down, madeAt]))
      .control('duck', hold('Duck', 'Ducking'), () => {})
      .seats({ one: ['run'], two: ['duck'] })
      .build({ tv: ({ bodies }) => bodies.p1, phone: ({ seat }) => ({ seat }) });
    playGame(relay, 1, (g) => {
      const from = g.now();
      g.advance(1_300);
      expect(g.pad(0).seat).toBe('two');
      g.input(0, { control: 'run', value: true, at: from + 900 });
      expect(did[0]).toEqual([true, 900]);
      expect(did[1]![0]).toBe(false);
      expect(did[1]![1]).toBeLessThanOrEqual(1_200);
      expect(g.pad(0).held).toEqual([]);
      g.input(0, { control: 'run', value: true, at: from + 1_250 });
      expect(did).toHaveLength(2);
    });
  });
});

describe('a game with a round to spare', () => {
  const match = game({ id: 'match', name: 'Match', blurb: '', players: [2, 8] })
    .world({ spawn: (index, _count, _map, before?: { side: number; wins: number }) => ({ side: before?.side ?? index, wins: 0 }) })
    .round({
      count: 3,
      readyMs: (round) => round * 1_000,
      playMs: 5_000,
      outroMs: 0,
      lateMs: 3_000,
      score: (body) => body.wins,
      decided: (_world, scores) => Math.max(...Object.values(scores)) > 1,
    })
    .control('win', tap('Win'), (body, _, _world, { t, madeAt }) => {
      body.wins = 1;
      dates.push(t - madeAt);
    })
    .build({ tv: ({ bodies }, { round }) => ({ round, bodies }) });
  const dates: number[] = [];
  const win = (at: number) => ({ control: 'win', value: true as const, at });

  it('hands each player on to the next round and skips the rounds that cannot change who wins', () => {
    const played = playGame(match, 3, (g) => {
      g.leave(0);
      g.advance(5_000);
      g.input(1, win(g.now() - 2_500));
      g.input(1, win(g.now() - 9_000));
      expect(dates).toEqual([2_500, 3_000]);
      g.advance(1_000);
      expect(g.tv()).toMatchObject({ round: 2, bodies: { p2: { side: 1, wins: 0 }, p3: { side: 2 } } });
      expect(g.pad(1)).toMatchObject({ startsAt: g.now() + 2_000 });
      g.input(1, win(g.now()));
      g.advance(7_000);
    });
    expect(played.scores).toEqual({ p2: 2, p3: 0 });
  });
});

it('plays for as long as the map of the round says', () => {
  const songs = game({ id: 'songs', name: 'Songs', blurb: '', players: [1, 2] })
    .world({ map: (_rng, _players, round) => ({ lengthMs: round * 1_000 }), spawn: () => ({}) })
    .round({ count: 2, readyMs: 0, playMs: ({ lengthMs }) => lengthMs, outroMs: 0, score: () => 0 })
    .control('play', tap('Tap'), () => {})
    .build({ tv: (_world, { startsAt, finishAt }) => finishAt - startsAt });
  playGame(songs, 1, (g) => {
    expect(g.tv()).toBe(1_000);
    g.advance(1_000);
    expect(g.tv()).toBe(2_000);
    g.advance(2_000);
    expect(g.scores).toEqual({ p1: 0 });
  });
});

describe('a game with a picture for one phone', () => {
  /** One walker, the next player each round, goes on by themselves while their phone is there. Only their phone shows where they are. */
  const walkers = game({ id: 'walkers', name: 'Walkers', blurb: '', players: [2, 4] })
    .world<{ walker: number; lostAt?: number }, { walks: boolean; going: boolean; x: number; name: string }>({
      map: (_rng, players, _round, before) => ({ walker: before ? (before.map.walker + 1) % players : 0 }),
      spawn: (index, _count, { walker }, _before, { name }) => ({ walks: index === walker, going: false, x: 0, name }),
      away(body, { map }, { t }) {
        body.going = false;
        map.lostAt = t;
      },
      back(body, { map }) {
        body.going = map.lostAt !== undefined;
      },
      physics: {
        stepMs: 20,
        step({ bodies }) {
          for (const body of Object.values(bodies)) if (body.going) body.x++;
        },
      },
    })
    .round({ count: 2, readyMs: 0, playMs: 1_000, outroMs: 0, score: ({ x }) => x })
    .control('go', tap('Tap to go'), (body) => {
      body.going = true;
    })
    .build({
      tv: ({ bodies }) => Object.values(bodies).map(({ name }) => name),
      scene: ({ walks, x }) => (walks ? { x } : undefined),
    });

  it('sends the picture to that phone alone, and makes the next round from the last', () => {
    playGame(walkers, 2, (g) => {
      expect(walkers.scene).toBe(true);
      expect(twoControls.scene).toBe(false);
      expect(g.tv()).toEqual(g.players.map(({ name }) => name));
      expect([g.pad(0).scene, g.pad(1).scene]).toEqual([{ x: 0 }, undefined]);
      g.advance(1_000);
      expect([g.pad(0).scene, g.pad(1).scene]).toEqual([undefined, { x: 0 }]);
    });
  });

  it('stops what goes on without a hold when its phone is lost, and goes on when it is back', () => {
    playGame(walkers, 2, (g) => {
      g.input(0, { control: 'go', value: true, at: g.now() });
      g.advance(200);
      g.connection(0, false);
      g.advance(400);
      expect(g.pad(0).scene).toEqual({ x: 10 });
      g.connection(0, true);
      g.advance(200);
      expect(g.pad(0).scene).toEqual({ x: 20 });
    });
  });
});

describe('a game of effort', () => {
  const pumps = game({ id: 'pumps', name: 'Pumps', blurb: '', players: [1, 8] })
    .world({ spawn: () => ({ air: 0, taps: 0 }) })
    .round({ readyMs: 1_000, playMs: 5_000, outroMs: 500, score: (body) => body.air })
    .control('pump', shake('Shake', { swipe: 'Swipe', perSecond: 10 }), (body, air) => {
      body.air += air;
    })
    .control('tap', mash('Tap'), (body, taps) => {
      body.taps += taps;
    })
    .build({ tv: ({ bodies }) => bodies });
  const pump = (value: number) => ({ control: 'pump', value, at: 0 });

  it('needs no map or physics, and counts from the start until the results', () => {
    const played = playGame(pumps, 1, (g) => {
      g.input(0, pump(5));
      g.advance(1_000);
      g.input(0, pump(5));
      g.input(0, { control: 'tap', value: 3, at: 0 });
      expect(g.tv()).toEqual({ p1: { air: 5, taps: 3 } });
      expect(g.pad(0)).toMatchObject({ made: { pump: 5, tap: 3 } });
      g.advance(5_400);
      g.input(0, pump(7)); // on its way since before the finish
      g.advance(100);
    });
    expect(played.scores).toEqual({ p1: 12 });
  });

  it('tells a phone how many of its throws arrived, the ones the game turned down too', () => {
    const lane = game({ id: 'lane', name: 'Lane', blurb: '', players: [1, 8] })
      .world({ spawn: () => ({ balls: 0 }) })
      .round({ readyMs: 1_000, playMs: 5_000, outroMs: 500, score: (body) => body.balls })
      .control('bowl', fling('Swing', 'Flick'), (body) => {
        if (!body.balls) body.balls++;
      })
      .build({ tv: ({ bodies }) => bodies });
    playGame(lane, 1, (g) => {
      g.advance(1_000);
      const bowl = () => g.input(0, { control: 'bowl', value: { power: 0.5, aim: 0 }, at: g.now() });
      expect(g.pad(0).made).toEqual({});
      bowl();
      expect(g.pad(0).made).toEqual({ bowl: 1 });
      bowl();
      expect(g.tv()).toEqual({ p1: { balls: 1 } });
      expect(g.pad(0).made).toEqual({ bowl: 2 });
    });
  });

  it('counts no more than the hardest shake could make, and takes only whole batches', () => {
    playGame(pumps, 1, (g) => {
      g.advance(3_000);
      for (let i = 0; i < 5; i++) g.input(0, pump(MAX_BATCH.shake));
      expect(g.tv().p1!.air).toBe(20 + MAX_BATCH.shake);
      for (const bad of [0, 0.5, MAX_BATCH.shake + 1]) g.rawInput(0, pump(bad));
      g.rawInput(0, { control: 'tap', value: MAX_BATCH.mash + 1, at: 0 });
      expect(g.tv().p1).toEqual({ air: 20 + MAX_BATCH.shake, taps: 0 });
    });
  });
});

describe('the phone', () => {
  const draw = (controls: object, now: number, more: Partial<PhoneView> = {}) => {
    const view: PhoneView = { startsAt: 1_000, finishAt: 5_000, held: [], made: { c: 50 }, more: false, big: '7', ...more };
    return renderToStaticMarkup(createElement(Controller, { controls: controls as never, view, send: () => {}, now: () => now }));
  };
  const labels = (html: string) => [...html.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]);

  it('has one touch area for each declared control', () => {
    expect(labels(draw({ a: hold('Hold', 'Held') }, 2_000))).toEqual(['Hold']);
    expect(labels(draw({ a: tap('Jump'), b: tap('Duck') }, 2_000))).toEqual(['Jump', 'Duck']);
  });

  it('gives a swipe and a tap the whole phone between them', () => {
    const html = draw({ a: tap('Jump'), b: swipe('Dodge') }, 2_000);
    expect(labels(html)).toEqual(['Dodge. Jump']);
  });

  it('shows a lone control by its cue alone, and says in words which is which of two', () => {
    const lone = [{ a: hold('Hold', 'Held') }, { a: tap('Jump') }, { a: swipe('Dodge') }, { a: tap('Jump'), b: swipe('Dodge') }, { a: walk('x', 'Walk') }];
    for (const controls of lone) expect(draw(controls, 2_000)).not.toMatch(/<span>[^<]/);
    expect(draw({ a: tap('Jump'), b: tap('Duck') }, 2_000)).toMatch(/>Jump<.*>Duck</);
    expect(draw({ a: peek('Hold to peek') }, 2_000)).toContain('<span>Hold to peek</span>');
    // Ways that mean different things are told apart in words.
    expect(draw({ a: swipe('Up to bid, right to lock', ['up', 'right']) }, 2_000)).toContain('<span>Up to bid, right to lock</span>');
    expect(draw({ a: tap('Jump'), b: swipe('Dodge'), c: tap('Fire') }, 2_000, { use: ['a', 'b'] })).not.toMatch(/<span>[^<]/);
  });

  it('shows what the game gives while play is on, and neither a countdown before it nor a result after it', () => {
    const controls = { a: tap('Jump') };
    const said = { note: 'Hurry!' };
    expect(draw(controls, 2_000, said)).toMatch(/>7<.*>Hurry!</);
    expect(draw(controls, 2_000)).not.toContain('aria-disabled');
    expect(draw(controls, 5_000)).toContain('aria-disabled="true"');
    for (const at of [0, 5_000]) for (const more of [false, true]) expect(draw(controls, at, { ...said, more })).not.toMatch(/controller-big|>[^<]/);
  });

  it("has only the touch areas of the player's seat", () => {
    expect(labels(draw({ a: tap('Jump'), b: tap('Duck'), c: tap('Fire') }, 2_000, { use: ['c'] }))).toEqual(['Fire']);
  });

  it('draws the picture this phone was given, and the touch areas over it', () => {
    const Scene = ({ scene }: { scene: { x: number } }) => createElement('i', null, `at ${scene.x}`);
    const shown = (scene?: unknown) => {
      const view: PhoneView = { startsAt: 0, finishAt: 1_000, held: [], made: {}, more: false, scene };
      return renderToStaticMarkup(createElement(Controller, { controls: twoControls.controls, view, send: () => {}, now: () => 500, Scene }));
    };
    expect(shown({ x: 3 })).toContain('at 3');
    expect(shown({ x: 3 })).toContain('controller--scene');
    expect(shown()).not.toContain('controller--scene');
  });

  it('draws a cue for each way there is to swipe', () => {
    const cues = (control: Control) => [...draw({ a: control }, 2_000).matchAll(/data-sprite="(\w+)"/g)].map(([, name]) => name);
    expect(cues(swipe('Swipe'))).toEqual(['swipeRight']);
    expect(cues(swipe('Swipe', ['left', 'up', 'right']))).toEqual(['swipeLeft', 'swipeUp', 'swipeRight']);
  });

  it('closes a ring on the cue with every beat, from the count-in on', () => {
    const controls = { a: tap('Tap on the beat') };
    expect(draw(controls, 0, { beatMs: 400 })).toContain('data-into="0.500"');
    expect(draw(controls, 0, { beatMs: 400 })).not.toContain('controller-big');
    expect(draw(controls, 1_500, { beatMs: 400 })).toContain('data-into="0.250"');
    expect(draw(controls, 1_500)).not.toContain('controller-ring');
  });

  it('walks by thumb even on a phone that can feel a lean', () => {
    expect(labels(draw({ a: walk('x', 'Hold a side to walk') }, 0))).toEqual(['Hold a side to walk']);
  });

  it('keeps a mash or a shake off until the start, and never shows its total: at most a bar that fills and starts over', () => {
    const c = (shows?: { full: number }) => ({ c: shake('Shake', { swipe: 'Swipe', perSecond: 10, shows }) });
    expect(draw(c(), 0)).toContain('aria-disabled="true"');
    expect(draw(c(), 2_000, { big: undefined })).not.toMatch(/>[^<]/);
    expect(draw(c({ full: 40 }), 2_000)).toContain('data-filled="1" data-percent="25"');
    expect(draw({ c: mash('Tap fast') }, 0)).toContain('aria-disabled="true"');
    expect(draw({ c: mash('Tap fast') }, 2_000)).not.toContain('>Tap fast<');
  });

  it('asks for the microphone during the countdown, and says to tap until it can hear', () => {
    const c = { c: blow('Blow', { tap: 'Tap to pump', full: 60, perTap: 5, perSecond: 80 }) };
    expect(draw(c, 0)).not.toContain('aria-disabled');
    expect(labels(draw(c, 2_000))).toEqual(['Tap to pump']);
    expect(draw(c, 2_000, { big: undefined })).not.toMatch(/>[^<]/);
  });

  it('switches off for a player who is done before the others, and shows how full the game says the bar is', () => {
    const c = { c: tap('Jump') };
    expect(draw(c, 2_000, { fill: 0.25 })).toContain('width:25%');
    const done = draw(c, 2_000, { big: '1st', note: 'Home!', done: true });
    expect(done).toContain('aria-disabled="true"');
    expect(done).toContain('>Home!</p>');
  });
});

describe('a world with a phone that is gone', () => {
  const watched = runners().build({ tv: (world) => ({ away: world.away }), phone: (_, world) => ({ big: world.away.join() }) });

  it('tells the world once the phone has been gone for a moment, until it is back', () => {
    playGame(watched, 3, (g) => {
      g.connection(1, false);
      g.advance(AWAY_MS - 1);
      expect(g.tv().away).toEqual([]);
      g.advance(1);
      expect(g.tv().away).toEqual(['p2']);
      g.connection(1, true);
      expect(g.tv().away).toEqual([]);
      g.connection(1, false);
      g.connection(1, true);
      g.advance(AWAY_MS);
      expect(g.tv().away).toEqual([]);
      expect(g.scores).toBeNull();
    });
  });

  it('counts nobody as gone when every phone is, and forgets a player who left', () => {
    playGame(watched, 2, (g) => {
      g.connection(0, false);
      g.connection(1, false);
      g.advance(AWAY_MS);
      expect(g.tv().away).toEqual([]);
      g.connection(1, true);
      expect(g.tv().away).toEqual(['p1']);
      g.leave(0);
      expect(g.tv().away).toEqual([]);
    });
  });

  it('goes on with a game saved before worlds were told who is gone', () => {
    let saved: ReturnType<Parameters<Parameters<typeof playGame>[2]>[0]['save']> = null;
    playGame(watched, 2, (g) => {
      g.connection(0, false);
      g.advance(AWAY_MS);
      saved = structuredClone(g.save());
    });
    playGame(watched, saved!, (g) => {
      g.advance(AWAY_MS + 100);
      expect(g.tv().away).toEqual(['p1']);
    });
    const { gone: _, world: { away: __, ...world }, ...state } = saved!.state as { gone: string[]; world: { away: string[] } };
    playGame(watched, { ...saved!, state: { ...state, world } }, (g) => {
      g.advance(AWAY_MS + 100);
      expect(g.tv().away).toEqual(['p1']);
    });
  });
});
