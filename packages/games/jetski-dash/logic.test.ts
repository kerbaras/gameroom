import { describe, expect, it } from 'vitest';
import type { ControlInput } from '@tapup/engine';
import { playGame } from '@tapup/engine/testing';
import { across, ABREAST_MS, APART, BAYS, bayOf, buildCourse, HULL, KINDS, LANE_PX, LEVELS, markX, MAX_BEHIND_MS, jetskiDash, METRES_PER_MS, metres, runMs, SLOTS, slotX, SPIN_MS, STALE_MS, STEP_MS, stepRace, type BayId, type Mark, type Rider } from './logic';

const ROWS = BAYS.lagoon.rows;
const RUN_MS = runMs(BAYS.lagoon);

interface TvView {
  startsAt: number;
  t: number;
  seed: number;
  bay?: BayId;
  riders: Record<string, Rider>;
  final: Record<string, number> | null;
}
type Game = Parameters<Parameters<typeof playGame<unknown, ControlInput, TvView, unknown>>[2]>[0];

const READY = 4_000;
const rowsOf = (course: Mark[]) => [...new Set(course.map((m) => m.at))].map((at) => course.filter((m) => m.at === at));

/** Steers player `i` at the nearest open water in the next row, deciding every `everyMs` and reaching the server `lagMs` late. */
function autopilot(g: Game, i: number, everyMs: number, lagMs = 0) {
  const id = g.players[i]!.id;
  const course = buildCourse(g.tv().seed, bayOf(g.tv().bay));
  const pending: Array<{ due: number; steer: number; at: number }> = [];
  return () => {
    const f = g.tv().riders[id];
    const next = f && course[f.next];
    if (f && next) {
      const row = course.filter((m) => m.at === next.at);
      // Where the row will be when the jetski reaches it.
      const then = g.tv().t + next.at - f.d;
      const open = Array.from({ length: SLOTS }, (_, slot) => slotX(slot)).filter((x) => row.every((m) => Math.abs(markX(m, then) - x) > m.r + HULL + 0.02));
      const target = open.sort((a, b) => Math.abs(a - f.x) - Math.abs(b - f.x))[0]!;
      // Aim for where the jetski will be once it has straightened, not where it is.
      const steer = Math.max(-1, Math.min(1, (target - (f.x + f.v * 0.12)) * 12));
      pending.push({ due: g.now() + lagMs, steer, at: g.now() });
    }
    while (pending[0] && pending[0].due <= g.now()) {
      const { steer, at } = pending.shift()!;
      g.input(i, { control: 'steer', value: steer, at });
    }
    g.advance(everyMs);
  };
}

function raceWith(seed: number, lagMs: number, players = 2, level?: BayId) {
  return playGame(
    jetskiDash,
    players,
    (g) => {
      g.advance(READY);
      const pilot = autopilot(g as unknown as Game, 0, 100, lagMs);
      while (g.scores === null && g.now() < 1_000_000 + READY + RUN_MS * 3) pilot();
    },
    { seed, level },
  );
}

/** A full race of eight, each steering for the nearest open water with no thought for the others: as crowded as the bay gets. */
function crowdedRace(seed: number, lagMs: number) {
  const seen = { offBank: 0, hidden: 0, longestHidden: 0, hits: [] as number[] };
  const game = playGame(
    jetskiDash,
    8,
    (played) => {
      const g = played as unknown as Game;
      g.advance(READY);
      const pilots = g.players.map((_, i) => autopilot({ ...g, advance: () => {} } as Game, i, 100, lagMs));
      const course = buildCourse(g.tv().seed);
      const hiddenFor = g.players.map(() => 0);
      while (g.scores === null && g.now() < 1_000_000 + READY + RUN_MS * 3) {
        pilots.forEach((pilot) => pilot());
        // Step by step, so nothing between two views is missed.
        for (let ms = 0; ms < 100 && g.scores === null; ms += STEP_MS) {
          g.advance(STEP_MS);
          const riders = g.players.map((p) => g.tv().riders[p.id]!);
          const drawn = across(riders, course);
          drawn.forEach((x, i) => {
            if (x < 0.045 - 1e-9 || x > 0.955 + 1e-9) seen.offBank++;
            // Hidden: another rider level with this one and drawn over all but a sliver of it.
            const hidden = drawn.some((o, k) => k > i && Math.abs(o - x) < 0.02 && Math.abs(riders[k]!.d - riders[i]!.d) < 100);
            hiddenFor[i] = hidden ? hiddenFor[i]! + STEP_MS : 0;
            if (hidden) seen.hidden += STEP_MS;
            seen.longestHidden = Math.max(seen.longestHidden, hiddenFor[i]!);
          });
          seen.hits = riders.map((f) => f.hits);
        }
      }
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
      g.input(0, { control: 'steer', value: -1, at: 1 });
      g.input(1, { control: 'steer', value: 0.5, at: 1 });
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
        g.input(0, { control: 'steer', value: 1, at: g.now() });
        g.advance(500);
      }
      expect(g.tv().riders.p1!.x).toBeLessThan(0.96);
      expect(g.tv().riders.p1!.x).toBeGreaterThan(0.9);
    });
  });

  it('a lean that arrives after a newer one is ignored', () => {
    playGame(jetskiDash, 1, (g) => {
      g.advance(READY);
      g.input(0, { control: 'steer', value: 1, at: g.now() });
      g.input(0, { control: 'steer', value: -1, at: g.now() - 10 });
      expect(g.tv().riders.p1!.steer).toBe(1);
      g.rawInput(0, { control: 'steer', value: 4, at: g.now() + 10 });
      expect(g.tv().riders.p1!.steer).toBe(1);
    });
  });

  it('a phone that goes quiet stops steering instead of running its jetski into the bank', () => {
    playGame(jetskiDash, 1, (g) => {
      g.advance(READY);
      g.input(0, { control: 'steer', value: 0.3, at: g.now() });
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
            g.input(i, { control: 'steer', value: Math.max(-1, Math.min(1, (x - f.x - f.v * 0.12) * 12)), at: g.now() });
          });
          g.advance(20);
        }
        targets.forEach((_, i) => g.input(i, { control: 'steer', value: 0, at: g.now() }));
        g.advance(1_000_000 + READY + first[0]!.at + 200 - g.now());
        const riders = () => [on, off].map((i) => (g.tv() as unknown as TvView).riders[g.players[i]!.id]!);
        let [hit, clear] = riders();
        expect(hit!.hits).toBe(1);
        expect(clear!.hits).toBe(0);
        // The phone is a wordless controller: a hit is felt as a buzz, and the place and the splash are on the TV.
        expect(g.pad(on)).toMatchObject({ buzz: true });
        expect(g.pad(off)).toMatchObject({ buzz: false });
        for (const seat of [on, off]) {
          expect(g.pad(seat)).not.toHaveProperty('big');
          expect(g.pad(seat)).not.toHaveProperty('note');
        }
        g.advance(SPIN_MS);
        [hit, clear] = riders();
        expect(clear!.d - hit!.d).toBe(SPIN_MS);
        expect(g.pad(on)).toMatchObject({ buzz: false });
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
        const rider: Rider = { x: mark.x + (Math.sign(0.5 - mark.x) * (half + hull + gapPx)) / LANE_PX, aside: 0, v: 0, steer: 0, heard: 0, d: mark.at - STEP_MS, next: 0, spinUntil: -1, hits: 0 };
        stepRace([rider], [mark], mark.at);
        return rider.hits;
      };
      // A third of the hull over the obstacle, then a few pixels of water between them.
      expect(pass(-hull * 0.66), kind).toBe(1);
      expect(pass(-3), kind).toBe(1);
      expect(pass(3), kind).toBe(0);
    }
  });

  it('riders on the same water sit side by side, so none hides another, and each is hit where that leaves them', () => {
    const rider = (x: number, steer = 0, d = 0): Rider => ({ x, aside: 0, v: 0, steer, heard: 0, d, next: 0, spinUntil: -1, hits: 0 });
    /** Where the riders are drawn once they have ridden `ms` together. */
    const after = (ms: number, riders: Rider[], marks: Mark[] = []) => {
      for (let t = 0; t < ms; t += STEP_MS) stepRace(riders, marks, t);
      return across(riders, marks);
    };
    // Everyone holds right into the same bank: they sit in a row from it instead of in one spot.
    const queue = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map((x) => rider(x, 1));
    after(3_000, queue).forEach((x, i) => expect(x).toBeCloseTo(0.955 - (7 - i) * APART, 9));
    expect(queue.map((f) => f.x)).toEqual(queue.map(() => 0.955));
    // Two on one line give way equally; two far enough apart along the course are not side by side.
    const [left, right] = after(1_000, [rider(0.5), rider(0.5)]);
    expect(left! + right!).toBeCloseTo(1, 9);
    expect(right! - left!).toBeCloseTo(APART, 9);
    expect(after(1_000, [rider(0.5), rider(0.5, 0, ABREAST_MS)])).toEqual([0.5, 0.5]);
    // Two who let go level, however little their lines are apart, are not left one on top of the other.
    for (let px = -20; px <= 20; px += 0.25) {
      const idle = [rider(0.5 + px / LANE_PX), rider(0.5)];
      const [a, b] = after(1_000, idle);
      expect(Math.abs(a! - b!), `${px} px apart`).toBeGreaterThan(APART - 1e-9);
      expect(after(5_000, idle)).toEqual([a, b]);
    }
    // One steering through another slides across them: no jump from one side to the other.
    const [passer, passed] = [rider(0.3, 1), rider(0.5)];
    let [was, sharpest, sides] = [across([passer, passed], []), 0, ''];
    for (let t = 0; t < 60 * STEP_MS; t += STEP_MS) {
      stepRace([passer, passed], [], t);
      const now = across([passer, passed], []);
      sharpest = Math.max(sharpest, Math.abs(now[1]! - was[1]!));
      sides += now[0]! < now[1]! ? 'L' : 'R';
      was = now;
    }
    expect(sides).toMatch(/^L+R+$/);
    expect(sharpest).toBeLessThan(0.05);
    expect(passed.x).toBe(0.5);

    // Eight on one line through the narrowest gap a row can leave: 20 px of water for the middle of a hull.
    const gap = 20 / LANE_PX;
    const marks = [0.5 - gap / 2 - HULL - 0.05, 0.5 + gap / 2 + HULL + 0.05].map((x): Mark => ({ at: 2_000, x, r: 0.05, kind: 0 }));
    // Well before it they have the water to themselves, and at it they have drawn in to fit, still in a row.
    const eight = Array.from({ length: 8 }, () => rider(0.5));
    const open = after(1_000, eight, marks);
    expect(open[7]! - open[0]!).toBeCloseTo(7 * APART, 9);
    for (let t = 1_000; t < 2_000; t += STEP_MS) stepRace(eight, marks, t);
    const squeezed = across(eight, marks);
    expect(squeezed[0]).toBeGreaterThan(0.5 - gap / 2);
    expect(squeezed[7]).toBeLessThan(0.5 + gap / 2);
    squeezed.slice(1).forEach((x, i) => expect(x - squeezed[i]!).toBeGreaterThan(gap / 8));
    // Riders still further aside than the water beside them allows are drawn in as a row, not stacked at its edge.
    const wide = [0.1, 0.2, 0.3].map((aside) => ({ ...rider(0.5, 0, 2_000), aside }));
    const tight = across(wide, [{ at: 2_000, x: 0.55 + 0.05 + HULL, r: 0.05, kind: 0 }]);
    expect(tight[2]).toBeLessThan(0.55);
    tight.slice(1).forEach((x, i) => expect(x - tight[i]!).toBeGreaterThan(0.01));
    // Two whose lines have crossed a little, drawn in by something beside them, change sides: they do not settle on one spot.
    for (let px = 1; px <= 8; px++) {
      const wall = Array.from({ length: 60 }, (_, i): Mark => ({ at: i * 100, x: 0.5 + (px + 2) / LANE_PX + 0.05 + HULL, r: 0.05, kind: 0 }));
      const crossed = [{ ...rider(0.5), aside: APART / 2 }, { ...rider(0.5 + px / LANE_PX), aside: -APART / 2 }];
      for (let t = 0; t < 4_000; t += STEP_MS) {
        stepRace(crossed, wall, t);
        const [a, b] = across(crossed, wall);
        if (t >= 1_000) expect(b! - a!, `lines ${px} px crossed, at ${t} ms`).toBeGreaterThan(0.01);
      }
      expect(crossed.map((f) => f.hits)).toEqual([0, 0]);
    }
    // The pack gets through whatever one rider on that line gets through, and is hit by whatever hits that rider.
    for (const line of [0.5, 0.5 - gap / 2 + 0.001, 0.5 + gap / 2 - 0.001, 0.5 - gap / 2 - 0.001, 0.35, 0.62]) {
      const pack = Array.from({ length: 8 }, () => rider(line));
      const alone = [rider(line)];
      for (let t = 0; t < 110 * STEP_MS; t += STEP_MS) [pack, alone].forEach((riders) => stepRace(riders, marks, t));
      expect(pack.map((f) => f.hits)).toEqual(pack.map(() => alone[0]!.hits));
    }
  });

  it('a full bay of eight costs nobody a hit for being crowded, and nobody is left hidden, with and without lag', () => {
    for (const lagMs of [0, 250]) {
      for (const seed of [1, 7, 42, 99, 1234]) {
        const { game, seen } = crowdedRace(seed, lagMs);
        // With nothing late, a crowd costs nobody a hit: these riders take none racing alone either.
        if (lagMs === 0) expect(seen.hits).toEqual(seen.hits.map(() => 0));
        // Everyone stays in the water, and nobody is drawn under another for longer than it takes to pass a tight row.
        expect(seen.offBank).toBe(0);
        expect(seen.longestHidden).toBeLessThan(1_000);
        expect(Object.values(game.scores!)).toHaveLength(8);
      }
    }
  }, 30_000);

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
      const full = Math.round(RUN_MS * METRES_PER_MS);
      expect(game.scores!.p1).toBe(full);
      // The rider who never steered ploughed through whatever was in their lane.
      expect(game.scores!.p2).toBeLessThan(full - 25);
      expect(game.now()).toBeLessThan(1_000_000 + READY + RUN_MS + SPIN_MS * 3 + 2_600);
    }
  });

  it('scores the whole metres the TV counts, and only a rider over the line has the whole run', () => {
    for (const bay of Object.values(BAYS)) {
      const run = runMs(bay);
      for (const d of [0, 1_234, run / 2, run - 1, run, run + 500]) expect(Number.isInteger(metres(d, bay))).toBe(true);
      expect(metres(run - 1, bay)).toBe(metres(run, bay) - 1);
      expect(metres(run + 500, bay)).toBe(metres(run, bay));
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

  describe('bays', () => {
    it('offers the Lagoon, the Reef and the Rapids, and a race that names none is on the Lagoon', () => {
      expect(jetskiDash.levels).toEqual([
        { id: 'lagoon', name: 'Lagoon' },
        { id: 'reef', name: 'Reef' },
        { id: 'rapids', name: 'Rapids' },
      ]);
      for (const level of [undefined, 'lagoon', 'nowhere']) {
        playGame(jetskiDash, 2, (g) => expect((g.tv() as TvView).bay).toBe('lagoon'), { seed: 3, level });
      }
      expect(buildCourse(42)).toEqual(buildCourse(42, BAYS.lagoon));
    });

    it('the Lagoon is the course it always was', () => {
      // A seed's marks and the line, as they were before there were bays.
      const course = buildCourse(1);
      expect(course.every((m) => m.drift === undefined && KINDS[m.kind] !== 'coral')).toBe(true);
      expect(course).toHaveLength(110);
      expect(course[0]).toEqual({ at: 2_600, x: 0.09154522321932018, r: 0.0390625, kind: 3 });
      expect(course.at(-1)).toEqual({ at: 46_240, x: 0.25613113612495364, r: 0.046875, kind: 2 });
      expect(RUN_MS).toBe(48_440);
      expect(metres(RUN_MS, BAYS.lagoon)).toBe(Math.round(RUN_MS * METRES_PER_MS));
    });

    it('every bay keeps open water one slot away in every row', () => {
      for (const { is } of LEVELS) {
        for (const seed of [1, 2, 3, 99, 12345]) {
          const rows = rowsOf(buildCourse(seed, BAYS[is]));
          expect(rows).toHaveLength(BAYS[is].rows);
          for (const row of rows) {
            const taken = Array.from({ length: SLOTS }, (_, slot) => row.some((m) => Math.abs(m.x - slotX(slot)) < 0.08));
            for (let slot = 0; slot + 2 < SLOTS; slot++) expect(taken[slot] && taken[slot + 1] && taken[slot + 2]).toBe(false);
            expect(taken.includes(false)).toBe(true);
          }
        }
      }
    });

    it('the Reef has more in the way than the Lagoon, coral among it, and is as long', () => {
      for (const seed of [1, 7, 42]) {
        const [lagoon, reef] = [buildCourse(seed), buildCourse(seed, BAYS.reef)];
        expect(reef.length).toBeGreaterThan(lagoon.length * 1.35);
        expect(reef.filter((m) => KINDS[m.kind] === 'coral').length).toBeGreaterThan(reef.length / 4);
        expect(reef.some((m) => m.drift)).toBe(false);
      }
      expect(Math.abs(runMs(BAYS.reef) - RUN_MS)).toBeLessThan(2_000);
    });

    it('the Rapids are ridden faster, and their buoys drift across the water without closing the gap beside them', () => {
      const course = buildCourse(7, BAYS.rapids);
      const buoys = course.filter((m) => m.drift);
      expect(buoys.length).toBeGreaterThan(course.length / 4);
      expect(buoys.every((m) => KINDS[m.kind] === 'buoy')).toBe(true);
      const buoy = buoys[0]!;
      const seen = Array.from({ length: 300 }, (_, i) => markX(buoy, i * 10));
      expect(Math.max(...seen) - Math.min(...seen)).toBeCloseTo(BAYS.rapids.drift * 2, 2);
      // Rows come sooner than anywhere on the Lagoon, and a second of riding is more metres.
      const gaps = (c: Mark[]) => rowsOf(c).map((row, i, rows) => (i ? row[0]!.at - rows[i - 1]![0]!.at : Infinity));
      expect(Math.max(...gaps(course).slice(1))).toBeLessThan(Math.max(...gaps(buildCourse(7)).slice(1)));
      expect(metres(10_000, BAYS.rapids)).toBeGreaterThan(metres(10_000, BAYS.lagoon));
    });

    it('a rider who reads the water gets down every bay, and the harder ones cost more spins', () => {
      const spins: Record<string, number> = {};
      for (const { id } of LEVELS) {
        spins[id] = 0;
        for (const seed of [1, 7, 42, 99]) {
          const game = raceWith(seed, 0, 2, id);
          const full = metres(runMs(BAYS[id]), BAYS[id]);
          expect(game.scores!.p1).toBe(full);
          expect(game.scores!.p2).toBeLessThan(full - 25);
          spins[id]! += (game.tv() as unknown as TvView).riders.p2!.hits;
        }
      }
      // Riding straight through, never steering: the bays in order of what they throw at you.
      expect(spins.reef).toBeGreaterThan(spins.lagoon!);
      expect(spins.rapids).toBeGreaterThan(spins.lagoon!);
    });

    it('every bay stays winnable when every lean reaches the server 250 ms late', () => {
      for (const { id } of LEVELS) {
        for (const seed of [1, 7, 42]) {
          const game = raceWith(seed, 250, 2, id);
          expect(game.scores!.p1).toBeGreaterThan(metres(runMs(BAYS[id]) - 8 * SPIN_MS, BAYS[id]));
        }
      }
    });
  });
});
