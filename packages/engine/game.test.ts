import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { playGame } from '../../shared/testing';
import { Controller } from './Controller';
import { game, hold, swipe, tap, type PhoneView } from '.';

/** Runners on a random track: holding runs, a tap jumps. */
const runners = () =>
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
    .round({ readyMs: 1_000, playMs: 5_000, outroMs: 500, score: (body) => body.x })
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

  it('gives the same map for the same seed and another for another', () => {
    const mapOf = (seed: number) => {
      let length = 0;
      playGame(twoControls, 1, (g) => (length = g.tv().map.length), { seed });
      return length;
    };
    expect(mapOf(3)).toBe(mapOf(3));
    expect(mapOf(3)).not.toBe(mapOf(4));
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
    expect(() => jumps.control('dodge', swipe('Dodge'), () => {})).toThrow('at most 2 controls');
    expect(() => runners().control('run', tap('Run'), () => {})).toThrow('two controls are named "run"');
    const bare = game({ id: 'bare', name: '', blurb: '', players: [1, 8] })
      .world({ map: () => null, spawn: () => null, physics: { stepMs: 20, step: () => {} } })
      .round({ readyMs: 0, playMs: 1, outroMs: 0, score: () => 0 });
    expect(() => bare.build({ tv: () => null, phone: () => ({ big: '' }) })).toThrow('needs a control');
  });
});

describe('the phone', () => {
  const draw = (controls: object, now: number) => {
    const view: PhoneView = { startsAt: 1_000, finishAt: 5_000, held: [], big: '7' };
    return renderToStaticMarkup(createElement(Controller, { controls: controls as never, view, send: () => {}, now: () => now }));
  };
  const labels = (html: string) => [...html.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]);

  it('has one touch area for each declared control', () => {
    expect(labels(draw({ a: hold('Hold', 'Held') }, 2_000))).toEqual(['Hold']);
    expect(labels(draw({ a: tap('Jump'), b: swipe('Dodge') }, 2_000))).toEqual(['Jump', 'Dodge']);
  });

  it('counts down, then shows the number the game gives, then switches off', () => {
    const controls = { a: tap('Jump') };
    expect(draw(controls, 0)).toContain('>1</p>');
    expect(draw(controls, 2_000)).toContain('>7</p>');
    expect(draw(controls, 2_000)).not.toContain('aria-disabled');
    expect(draw(controls, 5_000)).toContain('aria-disabled="true"');
  });
});
