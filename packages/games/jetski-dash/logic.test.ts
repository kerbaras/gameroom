import { describe, expect, it } from 'vitest';
import { playGame } from '../../engine/testing';
import { ABREAST_MS, APART, buildCourse, HULL, KINDS, LANE_PX, MAX_BEHIND_MS, jetskiDash, METRES_PER_MS, ROWS, RUN_MS, SLOTS, slotX, SPIN_MS, STALE_MS, STEP_MS, stepRace, type Mark, type Rider } from './logic';

interface TvView {
  startsAt: number;
  t: number;
  seed: number;
  riders: Record<string, Rider>;
  final: Record<string, number> | null;
}
type Input = { steer: number; at: number };
type Game = Parameters<Parameters<typeof playGame<unknown, Input, TvView, unknown>>[2]>[0];

const READY = 4_000;
const rowsOf = (course: Mark[]) => [...new Set(course.map((m) => m.at))].map((at) => course.filter((m) => m.at === at));

/** Steers player `i` at the nearest open water in the next row, deciding every `everyMs` and reaching the server `lagMs` late. */
function autopilot(g: Game, i: number, everyMs: number, lagMs = 0) {
  const id = g.players[i]!.id;
  const course = buildCourse(g.tv().seed);
  const pending: Array<{ due: number; steer: number; at: number }> = [];
  return () => {
    const f = g.tv().riders[id];
    const next = f && course[f.next];
    if (f && next) {
      const row = course.filter((m) => m.at === next.at);
      const open = Array.from({ length: SLOTS }, (_, slot) => slotX(slot)).filter((x) => row.every((m) => Math.abs(m.x - x) > m.r + HULL + 0.02));
      const target = open.sort((a, b) => Math.abs(a - f.x) - Math.abs(b - f.x))[0]!;
      // Aim for where the jetski will be once it has straightened, not where it is.
      const steer = Math.max(-1, Math.min(1, (target - (f.x + f.v * 0.12)) * 12));
      pending.push({ due: g.now() + lagMs, steer, at: g.now() });
    }
    while (pending[0] && pending[0].due <= g.now()) {
      const { steer, at } = pending.shift()!;
      g.input(i, { steer, at });
    }
    g.advance(everyMs);
  };
}

function raceWith(seed: number, lagMs: number, players = 2) {
  return playGame(
    jetskiDash,
    players,
    (g) => {
      g.advance(READY);
      const pilot = autopilot(g as unknown as Game, 0, 100, lagMs);
      while (g.scores === null && g.now() < 1_000_000 + READY + RUN_MS * 3) pilot();
    },
    { seed },
  );
}

/** A full race of eight, each steering for the nearest open water with no thought for the others: the tightest the bay gets. */
function crowdedRace(seed: number, lagMs: number) {
  const seen = { gapShort: 0, offBank: 0, longestOnBank: 0, swaps: 0, reach: [] as number[], hits: [] as number[] };
  const game = playGame(
    jetskiDash,
    8,
    (played) => {
      const g = played as unknown as Game;
      g.advance(READY);
      const pilots = g.players.map((_, i) => autopilot({ ...g, advance: () => {} } as Game, i, 100, lagMs));
      const onBank = g.players.map(() => 0);
      const [lo, hi] = [g.players.map(() => 1), g.players.map(() => 0)];
      let order = '';
      while (g.scores === null && g.now() < 1_000_000 + READY + RUN_MS * 3) {
        pilots.forEach((pilot) => pilot());
        // Step by step, so nothing between two views is missed.
        for (let ms = 0; ms < 100 && g.scores === null; ms += STEP_MS) {
          g.advance(STEP_MS);
          const riders = g.players.map((p) => g.tv().riders[p.id]!);
          riders.forEach((f, i) => {
            if (f.x < 0.045 || f.x > 0.955) seen.offBank++;
            onBank[i] = f.x <= 0.045 || f.x >= 0.955 ? onBank[i]! + STEP_MS : 0;
            seen.longestOnBank = Math.max(seen.longestOnBank, onBank[i]!);
            lo[i] = Math.min(lo[i]!, f.x);
            hi[i] = Math.max(hi[i]!, f.x);
            for (const o of riders.slice(i + 1)) {
              if (Math.abs(f.x - o.x) < APART * (1 - Math.abs(f.d - o.d) / ABREAST_MS) - 1e-9) seen.gapShort++;
            }
          });
          const now = riders.map((f, i) => [f.x, i] as const).sort((a, b) => a[0] - b[0]).map(([, i]) => i).join('');
          if (order && now !== order) seen.swaps++;
          order = now;
          seen.hits = riders.map((f) => f.hits);
        }
      }
      seen.reach = hi.map((x, i) => x - lo[i]!);
    },
    { seed },
  );
  return { game, seen };
}

describe('Jetski Dash', () => {
  it('leaning steers that way and nobody moves forward before the start', () => {
    playGame(jetskiDash, 2, (g) => {
      const start = g.tv().riders.p1!.x;
      g.advance(READY - 100);
      expect(g.tv().riders.p1!.d).toBe(0);
      g.advance(100);
      g.input(0, { steer: -1, at: 1 });
      g.input(1, { steer: 0.5, at: 1 });
      g.advance(600);
      const { p1, p2 } = g.tv().riders;
      expect(p1!.x).toBeLessThan(start - 0.15);
      expect(p2!.v).toBeGreaterThan(0);
      expect(p2!.v).toBeLessThan(-p1!.v);
      // Speed forward is the same for everyone: only the clock moves a rider along.
      expect(p1!.d).toBe(p2!.d);
      expect(p1!.d).toBeGreaterThanOrEqual(500);
    });
  });

  it('stops at the banks', () => {
    playGame(jetskiDash, 1, (g) => {
      g.advance(READY);
      for (let i = 1; i <= 8; i++) {
        g.input(0, { steer: 1, at: g.now() });
        g.advance(500);
      }
      expect(g.tv().riders.p1!.x).toBeLessThan(0.96);
      expect(g.tv().riders.p1!.x).toBeGreaterThan(0.9);
    });
  });

  it('a lean that arrives after a newer one is ignored', () => {
    playGame(jetskiDash, 1, (g) => {
      g.advance(READY);
      g.input(0, { steer: 1, at: g.now() });
      g.input(0, { steer: -1, at: g.now() - 10 });
      expect(g.pad(0)).toMatchObject({ steer: 1 });
      g.rawInput(0, { steer: 4, at: g.now() + 10 });
      expect(g.pad(0)).toMatchObject({ steer: 1 });
    });
  });

  it('a phone that goes quiet stops steering instead of running its jetski into the bank', () => {
    playGame(jetskiDash, 1, (g) => {
      g.advance(READY);
      g.input(0, { steer: 0.3, at: g.now() });
      g.advance(STALE_MS + 3_000);
      expect(g.tv().riders.p1!.v).toBe(0);
      expect(g.tv().riders.p1!.x).toBeLessThan(0.85);
    });
  });

  it('hitting an obstacle spins the jetski out and costs exactly that much course', () => {
    playGame(
      jetskiDash,
      2,
      (g) => {
        const view = g.tv() as unknown as TvView;
        const first = rowsOf(buildCourse(view.seed))[0]!;
        const open = Array.from({ length: SLOTS }, (_, slot) => slotX(slot)).find((x) => first.every((m) => Math.abs(m.x - x) > 0.15))!;
        // Put one rider on the first obstacle and the other in open water, by hand. Riders side by side cannot cross, so each takes the side it is on.
        const targets = first[0]!.x < open ? [first[0]!.x, open] : [open, first[0]!.x];
        const [on, off] = first[0]!.x < open ? [0, 1] : [1, 0];
        g.advance(READY);
        const out = () => targets.some((x, i) => Math.abs((g.tv() as unknown as TvView).riders[g.players[i]!.id]!.x - x) > 0.01);
        while (out() && g.now() < 1_000_000 + READY + first[0]!.at - 200) {
          targets.forEach((x, i) => {
            const f = (g.tv() as unknown as TvView).riders[g.players[i]!.id]!;
            g.input(i, { steer: Math.max(-1, Math.min(1, (x - f.x - f.v * 0.12) * 12)), at: g.now() });
          });
          g.advance(20);
        }
        targets.forEach((_, i) => g.input(i, { steer: 0, at: g.now() }));
        g.advance(1_000_000 + READY + first[0]!.at + 200 - g.now());
        const riders = () => [on, off].map((i) => (g.tv() as unknown as TvView).riders[g.players[i]!.id]!);
        let [hit, clear] = riders();
        expect(hit!.hits).toBe(1);
        expect(clear!.hits).toBe(0);
        expect(g.pad(on)).toMatchObject({ hits: 1, spinning: true, place: 2, of: 2 });
        expect(g.pad(off)).toMatchObject({ hits: 0, spinning: false, place: 1 });
        g.advance(SPIN_MS);
        [hit, clear] = riders();
        expect(clear!.d - hit!.d).toBe(SPIN_MS);
        expect(g.pad(on)).toMatchObject({ spinning: false });
      },
      { seed: 3 },
    );
  });

  it('a hull drawn over an obstacle is hit, and one drawn clear of it is not', () => {
    // Half of what the TV draws of each, in sprite pixels, measured off the sheets in `art/`.
    const hull = 27;
    const drawn = { boulder: 19, buoy: 11, stump: 18, barrel: 15, puffer: 20, reefShark: 20 };
    const course = buildCourse(1);
    for (const [kind, half] of Object.entries(drawn)) {
      const mark = course.find((m) => KINDS[m.kind] === kind)!;
      // Passed on the side away from the bank.
      const pass = (gapPx: number) => {
        const rider: Rider = { x: mark.x + (Math.sign(0.5 - mark.x) * (half + hull + gapPx)) / LANE_PX, v: 0, steer: 0, steerAt: -1, heard: 0, d: mark.at - STEP_MS, next: 0, spinUntil: -1, hits: 0 };
        stepRace([rider], [mark], mark.at);
        return rider.hits;
      };
      // A third of the hull over the obstacle, then a few pixels of water between them.
      expect(pass(-hull * 0.66), kind).toBe(1);
      expect(pass(-3), kind).toBe(1);
      expect(pass(3), kind).toBe(0);
    }
  });

  it('riders side by side keep apart, so each is hit where it is and none hides another', () => {
    const rider = (x: number, steer: number, d = 0): Rider => ({ x, v: 0, steer, steerAt: 1, heard: 0, d, next: 0, spinUntil: -1, hits: 0 });
    const run = (riders: Rider[], course: Mark[] = [], steps = 150) => {
      for (let t = 0; t < steps * STEP_MS; t += STEP_MS) stepRace(riders, course, t);
      return riders;
    };
    // Everyone holds right into the same bank: they queue up from it instead of piling into one spot.
    const queue = run([0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map((x) => rider(x, 1))).map((f) => f.x);
    queue.forEach((x, i) => expect(x).toBeCloseTo(0.955 - (7 - i) * APART, 9));
    // Two who steer into each other meet in the middle and give way equally.
    const [left, right] = run([rider(0.3, 1), rider(0.7, -1)]);
    expect(right!.x - left!.x).toBeCloseTo(APART, 9);
    expect((left!.x + right!.x) / 2).toBeCloseTo(0.5, 9);
    // One who steers into a rider going straight shoulders them along.
    const [pusher, pushed] = run([rider(0.3, 1), rider(0.5, 0)], [], 60);
    expect(pushed!.x).toBeGreaterThan(0.55);
    expect(pushed!.x - pusher!.x).toBeCloseTo(APART, 9);
    // Riders far enough apart along the course are not side by side: they cross freely.
    const [behind, front] = run([rider(0.3, 1), rider(0.955, 0, ABREAST_MS)]);
    expect(behind!.x).toBe(front!.x);
    // An obstacle on the bank everyone is steering for: those held clear of it by the queue ride on, those on it are hit.
    const mark: Mark = { at: 150 * STEP_MS, x: 0.955, r: 15 / LANE_PX, kind: 3 };
    const [inner, middle, outer] = run([rider(0.5, 1), rider(0.7, 1), rider(0.955, 1)], [mark], 151);
    expect(inner!.x).toBeCloseTo(0.955 - 2 * APART, 9);
    expect(Math.abs(inner!.x - mark.x)).toBeGreaterThan(mark.r + HULL);
    expect([inner!.hits, middle!.hits, outer!.hits]).toEqual([0, 1, 1]);
  });

  it('a full bay of eight stays a race, with and without lag: nobody held on a bank, stuck in place or out of the results', () => {
    for (const lagMs of [0, 250]) {
      for (const seed of [1, 7, 42, 99, 1234]) {
        const { game, seen } = crowdedRace(seed, lagMs);
        // Everyone stays in the water and clear of each other at every step of the race.
        expect([seen.offBank, seen.gapShort]).toEqual([0, 0]);
        // Nobody is pinned: no one sits on a bank for long, everyone gets across a good part of the bay, and riders keep changing places across it.
        expect(seen.longestOnBank).toBeLessThan(6_000);
        expect(Math.min(...seen.reach)).toBeGreaterThan(0.25);
        expect(seen.swaps).toBeGreaterThan(50);
        // A crowd costs hits, but nobody spends the race spinning: under half the rows, and all eight finish with the pack.
        expect(Math.max(...seen.hits)).toBeLessThan(ROWS / 2);
        const scores = Object.values(game.scores!);
        expect(scores).toHaveLength(8);
        expect(Math.min(...scores)).toBeGreaterThanOrEqual(Math.round((RUN_MS - MAX_BEHIND_MS) * METRES_PER_MS * 10) / 10);
      }
    }
  });

  it('every row has a gap of open water that a hull fits through with room to spare', () => {
    for (const seed of [1, 2, 3, 99, 12345]) {
      for (const row of rowsOf(buildCourse(seed))) {
        // Where a rider's middle can pass: between the banks, clear of every obstacle by half a hull.
        const edges = [0.045, ...[...row].sort((a, b) => a.x - b.x).flatMap((m) => [m.x - m.r - HULL, m.x + m.r + HULL]), 0.955];
        const widest = Math.max(...edges.flatMap((from, i) => (i % 2 === 0 ? [edges[i + 1]! - from] : [])));
        expect(widest * LANE_PX).toBeGreaterThan(20);
      }
    }
  });

  it('every row leaves open water one slot away, and rows get busier', () => {
    for (const seed of [1, 2, 3, 99, 12345]) {
      const rows = rowsOf(buildCourse(seed));
      expect(rows).toHaveLength(ROWS);
      for (const row of rows) {
        const taken = Array.from({ length: SLOTS }, (_, slot) => row.some((m) => Math.abs(m.x - slotX(slot)) < 0.08));
        for (let slot = 0; slot + 2 < SLOTS; slot++) expect(taken[slot] && taken[slot + 1] && taken[slot + 2]).toBe(false);
        expect(row.length).toBeLessThanOrEqual(3);
      }
      const count = (from: number, to: number) => rows.slice(from, to).reduce((n, row) => n + row.length, 0);
      expect(count(ROWS - 15, ROWS)).toBeGreaterThan(count(0, 15));
    }
  });

  it('a rider who steers wins on distance, and the race ends when they cross the line', () => {
    for (const seed of [1, 7, 42]) {
      const game = raceWith(seed, 0);
      const full = Math.round(RUN_MS * METRES_PER_MS * 10) / 10;
      expect(game.scores!.p1).toBe(full);
      // The rider who never steered ploughed through whatever was in their lane.
      expect(game.scores!.p2).toBeLessThan(full - 25);
      expect(game.now()).toBeLessThan(1_000_000 + READY + RUN_MS + SPIN_MS * 3 + 2_600);
    }
  });

  it('the places and scores at the line stand while everyone rides on for the photo', () => {
    playGame(
      jetskiDash,
      2,
      (g) => {
        g.advance(READY);
        const pilot = autopilot(g as unknown as Game, 0, 100);
        while ((g.tv() as unknown as TvView).final === null) pilot();
        const final = (g.tv() as unknown as TvView).final!;
        expect(final.p1).toBeGreaterThan(final.p2!);
        // Long enough for the rider behind to reach the line too.
        g.advance(2_000);
        expect((g.tv() as unknown as TvView).final).toEqual(final);
        expect((g.pad(0) as { place: number }).place).toBe(1);
        expect((g.pad(1) as { place: number }).place).toBe(2);
      },
      { seed: 7 },
    );
  });

  it('stays winnable when every lean reaches the server 250 ms late', () => {
    for (const seed of [1, 7, 42]) {
      const game = raceWith(seed, 250);
      expect(game.scores!.p1).toBeGreaterThan(game.scores!.p2!);
      expect(game.scores!.p1).toBeGreaterThan(Math.round((RUN_MS - 6 * SPIN_MS) * METRES_PER_MS));
    }
  });

  it('nobody drops further behind the leader than the TV can show', () => {
    playGame(
      jetskiDash,
      2,
      (g) => {
        g.advance(READY);
        const pilot = autopilot(g as unknown as Game, 0, 100);
        let widest = 0;
        while (g.now() < 1_000_000 + READY + 30_000) {
          pilot();
          const { p1, p2 } = (g.tv() as unknown as TvView).riders;
          widest = Math.max(widest, p1!.d - p2!.d);
        }
        expect(widest).toBe(MAX_BEHIND_MS);
      },
      { seed: 7 },
    );
  });

  it('a race nobody finishes is still called, and a rider who left is not in the results', () => {
    const game = playGame(jetskiDash, 3, (g) => {
      g.advance(READY + 5_000);
      g.leave(2);
      expect(Object.keys((g.tv() as unknown as TvView).riders)).toEqual(['p1', 'p2']);
      g.advance(RUN_MS * 2);
    });
    expect(Object.keys(game.scores!)).toEqual(['p1', 'p2']);
  });
});
