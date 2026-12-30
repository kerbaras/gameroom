import { describe, expect, it } from 'vitest';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame } from '@tapup/engine/testing';
import { buildCourse, CEILING, MAX_RISE, MAX_SPEED, paperPlanes, RING_R, RINGS, STALE_MS, STALL_SPEED, STEP_MS, STORM_R, stepPlane, type Mark, type Plane } from './logic';

interface TvView {
  startsAt: number;
  t: number;
  seed: number;
  planes: Record<string, Plane>;
  over: boolean;
}
type Game = Parameters<Parameters<typeof playGame<unknown, ControlInput, TvView, PhoneView>>[2]>[0];

const READY = 4_000;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const plane = (over: Partial<Plane> = {}): Plane => ({ x: 0, y: 60, v: 22, pitch: 0, steer: 0, heard: 0, next: 0, rings: 0, storms: 0, downAt: -1, ...over });

/** Flies player `i` at the middle of the next ring, deciding every `everyMs` and reaching the server `lagMs` late. */
function autopilot(g: Game, i: number, everyMs: number, lagMs = 0) {
  const id = g.players[i]!.id;
  const course = buildCourse(g.tv().seed);
  const pending: Array<{ due: number; steer: number; at: number }> = [];
  return () => {
    const p = g.tv().planes[id];
    const ring = p && course.slice(p.next).find((m) => !m.storm);
    if (p && ring) {
      // The slope to the ring, plus what a level plane sinks on the way there.
      const slope = (ring.y - p.y) / Math.max(1, ring.x - p.x) + 3.5 / p.v;
      pending.push({ due: g.now() + lagMs, steer: Math.max(-1, Math.min(1, slope / 0.45)), at: g.now() });
    }
    while (pending[0] && pending[0].due <= g.now()) {
      const { steer, at } = pending.shift()!;
      g.input(i, { control: 'nose', value: steer, at });
    }
    g.advance(everyMs);
  };
}

/** Plays until the game ends, calling `each` between ticks. */
function finish(g: Game, each: () => void = () => g.advance(100)) {
  for (let i = 0; i < 3_000 && !g.scores; i++) each();
  expect(g.scores).not.toBeNull();
}

describe('the course', () => {
  it('is the same for the same seed and differs between seeds', () => {
    expect(buildCourse(42)).toEqual(buildCourse(42));
    expect(buildCourse(42)).not.toEqual(buildCourse(43));
  });

  it('lays every ring and cloud inside the sky, in flying order', () => {
    for (const seed of SEEDS) {
      const course = buildCourse(seed);
      expect(course.filter((m) => !m.storm)).toHaveLength(RINGS);
      expect(course.some((m) => m.storm)).toBe(true);
      for (const [i, m] of course.entries()) {
        expect(m.y - (m.storm ? STORM_R : RING_R)).toBeGreaterThan(0);
        expect(m.y + (m.storm ? STORM_R : RING_R)).toBeLessThan(CEILING);
        if (i) expect(m.x).toBeGreaterThan(course[i - 1]!.x);
      }
    }
  });

  it('never asks for a climb a glide cannot make from one ring to the next', () => {
    for (const seed of SEEDS) {
      const rings = buildCourse(seed).filter((m) => !m.storm);
      for (let i = 1; i < rings.length; i++) expect(rings[i]!.y - rings[i - 1]!.y).toBeLessThanOrEqual(MAX_RISE + 1e-9);
    }
  });

  it('keeps every cloud off the straight line between its two rings', () => {
    for (const seed of SEEDS) {
      const course = buildCourse(seed);
      for (const [i, m] of course.entries()) {
        if (!m.storm) continue;
        const [a, b] = [course[i - 1]!, course[i + 1]!];
        expect(a.storm || b.storm).toBe(false);
        const line = a.y + ((b.y - a.y) * (m.x - a.x)) / (b.x - a.x);
        expect(Math.abs(m.y - line)).toBeGreaterThan(STORM_R);
      }
    }
  });
});

describe('a plane', () => {
  const fly = (p: Plane, ms: number, course: Mark[] = []) => {
    for (let t = 0; t < ms; t += STEP_MS) stepPlane(p, course, t);
    return p;
  };

  it('sinks when it flies level', () => {
    const p = fly(plane(), 2_000);
    expect(p.y).toBeLessThan(60);
    expect(p.x).toBeGreaterThan(30);
  });

  it('climbs with the nose up and pays for it in speed', () => {
    const up = fly(plane({ steer: 1, heard: 1e9 }), 2_000);
    const level = fly(plane(), 2_000);
    expect(up.y).toBeGreaterThan(60);
    expect(up.v).toBeLessThan(level.v - 4);
  });

  it('dives faster than it glides, never past its top speed', () => {
    const down = fly(plane({ steer: -1, heard: 1e9, y: 1e6 }), 6_000);
    expect(down.v).toBe(MAX_SPEED);
  });

  it('stalls when held nose up: it stops climbing and drops', () => {
    const p = plane({ steer: 1, heard: 1e9 });
    fly(p, 5_000);
    expect(p.v).toBeLessThan(STALL_SPEED);
    const top = p.y;
    for (let t = 5_000; t < 7_000; t += STEP_MS) stepPlane(p, [], t);
    expect(p.y).toBeLessThan(top);
  });

  it('stops at the ceiling', () => {
    expect(fly(plane({ steer: 1, heard: 1e9, y: CEILING - 1 }), 1_000).y).toBe(CEILING);
  });

  it('is pushed on by a ring it flies through and not by one it misses', () => {
    const through = fly(plane(), 1_000, [{ x: 10, y: 58, storm: false }]);
    const past = fly(plane(), 1_000, [{ x: 10, y: 58 - RING_R - 3, storm: false }]);
    expect([through.rings, past.rings]).toEqual([1, 0]);
    expect(through.v).toBeGreaterThan(past.v + 4);
    expect(through.x).toBeGreaterThan(past.x);
  });

  it('is slowed by a storm cloud it flies into', () => {
    const into = fly(plane(), 1_000, [{ x: 10, y: 58, storm: true }]);
    const clear = fly(plane(), 1_000, [{ x: 10, y: 58 + STORM_R + 3, storm: true }]);
    expect([into.storms, clear.storms]).toEqual([1, 0]);
    expect(into.v).toBeLessThan(clear.v - 5);
  });

  it('is down for good once it touches the lake', () => {
    const p = fly(plane({ y: 2 }), 3_000);
    expect(p.y).toBe(0);
    expect(p.downAt).toBeGreaterThan(0);
    const at = p.x;
    fly(plane({ ...p, steer: 1 }), 2_000);
    expect(fly(p, 2_000).x).toBe(at);
  });

  it('is measured where it met the water, not where that step would have carried it', () => {
    // Both dive along the same line; one starts a hair higher, so its last step crosses the water later in the step.
    const dive = { pitch: -1, steer: -1, v: 30 };
    const low = plane({ ...dive, y: 0.05 });
    const high = plane({ ...dive, y: 0.25 });
    stepPlane(low, [], 0);
    stepPlane(high, [], 0);
    expect(low.downAt).toBe(STEP_MS);
    expect(high.downAt).toBe(STEP_MS);
    expect(low.x).toBeLessThan(high.x);
    expect(high.x).toBeLessThan(30 * (STEP_MS / 1000));
  });
});

describe('paper planes', () => {
  it('holds everyone on the hill until the countdown ends', () => {
    playGame(paperPlanes, 3, (g: Game) => {
      const before = structuredClone(g.tv().planes);
      g.input(0, { control: 'nose', value: 1, at: 1 });
      g.advance(READY - 100);
      expect(g.tv().t).toBe(0);
      expect(Object.values(g.tv().planes).map((p) => [p.x, p.y])).toEqual(Object.values(before).map((p) => [p.x, p.y]));
      g.advance(600);
      expect(g.tv().t).toBeGreaterThan(0);
    });
  });

  it('ends by itself when nobody steers, scoring each plane by how far it flew', () => {
    const g = playGame(paperPlanes, 4, (g: Game) => finish(g));
    expect(Object.keys(g.scores!)).toHaveLength(4);
    for (const metres of Object.values(g.scores!)) expect(metres).toBeGreaterThan(150);
    for (const p of Object.values(g.tv().planes)) expect(p.downAt).toBeGreaterThan(0);
    expect(g.tv().over).toBe(true);
  });

  it('flies further through the rings than it does level, on every course', () => {
    for (const seed of SEEDS) {
      const g = playGame(
        paperPlanes,
        2,
        (g: Game) => {
          const pilot = autopilot(g, 0, 100);
          finish(g, pilot);
        },
        { seed },
      );
      const [aimed, level] = [g.scores!.p1!, g.scores!.p2!];
      expect(g.tv().planes.p1!.rings).toBeGreaterThanOrEqual(4);
      expect(aimed).toBeGreaterThan(level + 60);
    }
  });

  it('is still flown through the rings by a phone whose tilts arrive 400 ms late', () => {
    for (const seed of SEEDS) {
      const g = playGame(
        paperPlanes,
        2,
        (g: Game) => {
          const pilot = autopilot(g, 0, 100, 400);
          finish(g, pilot);
        },
        { seed },
      );
      expect(g.tv().planes.p1!.rings).toBeGreaterThanOrEqual(3);
      expect(g.scores!.p1!).toBeGreaterThan(g.scores!.p2!);
    }
  });

  it('ignores a tilt that arrives after a newer one', () => {
    playGame(paperPlanes, 1, (g: Game) => {
      g.advance(READY + 200);
      g.input(0, { control: 'nose', value: 1, at: 2_000 });
      g.input(0, { control: 'nose', value: -1, at: 1_000 });
      g.input(0, { control: 'nose', value: -1, at: 2_000 });
      expect(g.tv().planes.p1!.steer).toBe(1);
      g.input(0, { control: 'nose', value: -0.5, at: 2_001 });
      expect(g.tv().planes.p1!.steer).toBe(-0.5);
    });
  });

  it('rejects a tilt outside the stick', () => {
    playGame(paperPlanes, 1, (g: Game) => {
      g.advance(READY + 200);
      g.rawInput(0, { control: 'nose', value: 4, at: 5 });
      g.rawInput(0, { control: 'nose', value: 'up', at: 6 });
      g.rawInput(0, { control: 'nose', value: 1 });
      expect(g.tv().planes.p1!.steer).toBe(0);
    });
  });

  it('levels out a plane whose phone has gone quiet', () => {
    playGame(paperPlanes, 1, (g: Game) => {
      g.advance(READY);
      g.input(0, { control: 'nose', value: -1, at: 1 });
      g.advance(400);
      expect(g.tv().planes.p1!.pitch).toBeLessThan(-0.9);
      g.advance(STALE_MS + 600);
      expect(g.tv().planes.p1!.pitch).toBe(0);
    });
  });

  it('tells each phone its place and when it is down, and nothing that ticks during the flight', () => {
    playGame(paperPlanes, 2, (g: Game) => {
      const pilot = autopilot(g, 0, 100);
      for (let i = 0; i < 80; i++) pilot();
      expect(g.tv().planes.p1!.x).toBeGreaterThan(50);
      // The phone is not sent the distance or the rings: those are read on the TV.
      expect(g.pad(0)).toEqual({ startsAt: g.tv().startsAt, finishAt: expect.any(Number), held: expect.any(Array), made: {}, more: false, buzz: false });
      finish(g, pilot);
      expect(g.pad(0)).toMatchObject({ big: '1st', note: 'Splashdown!', done: true });
      expect(g.pad(1)).toMatchObject({ big: '2nd', note: 'Splashdown!', done: true });
    });
  });

  it('warns a phone whose plane is stalling', () => {
    playGame(paperPlanes, 1, (g: Game) => {
      g.advance(READY);
      for (let i = 0; i < 50 && !g.pad(0).buzz; i++) {
        g.input(0, { control: 'nose', value: 1, at: i + 1 });
        g.advance(100);
      }
      expect(g.pad(0)).toMatchObject({ buzz: true, note: 'Stalling! Nose down' });
    });
  });

  it('waits for the planes still up when someone leaves, and scores only those who stayed', () => {
    const g = playGame(paperPlanes, 3, (g: Game) => {
      g.advance(READY + 1_000);
      g.leave(1);
      expect(g.scores).toBeNull();
      expect(Object.keys(g.tv().planes)).toEqual(['p1', 'p3']);
      finish(g);
    });
    expect(Object.keys(g.scores!).sort()).toEqual(['p1', 'p3']);
  });

  it('ends when the last plane in the air leaves', () => {
    const g = playGame(paperPlanes, 2, (g: Game) => {
      g.advance(READY);
      // p2 dives straight into the lake; p1 is still up when they leave.
      for (let i = 0; i < 80 && g.tv().planes.p2!.downAt < 0; i++) {
        g.input(1, { control: 'nose', value: -1, at: i + 1 });
        g.input(0, { control: 'nose', value: 0, at: i + 1 });
        g.advance(100);
      }
      expect(g.tv().planes.p1!.downAt).toBe(-1);
      g.leave(0);
      g.advance(3_000);
    });
    expect(Object.keys(g.scores!)).toEqual(['p2']);
  });

  it('is called off if a flight somehow never ends', () => {
    const g = playGame(paperPlanes, 1, (g: Game) => {
      g.advance(READY + 120_000 + 200);
    });
    expect(g.scores).not.toBeNull();
  });
});
