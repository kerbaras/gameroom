import { describe, expect, it } from 'vitest';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { BATCH_MS, DOWN_MS, GOAL, LEAP, LEAP_MS, LET_GO_MS, LEVELS, REMOUNT_MS, placeOf, tapDerby } from './logic';

type Race = Played<ControlInput, ReturnType<typeof tapDerby.tvView>, PhoneView>;

const tap = (value: number) => ({ control: 'gallop', value, at: 0 });

/** Runs the given players side by side at 10 taps a second until each has made its taps. */
function gallop(g: Race, taps: Record<number, number>): void {
  const left = { ...taps };
  while (Object.values(left).some((n) => n > 0)) {
    g.advance(1_000);
    for (const [player, n] of Object.entries(left)) {
      if (n <= 0) continue;
      g.input(Number(player), tap(Math.min(10, n)));
      left[Number(player)] = n - 10;
    }
  }
}

describe('Tap Derby', () => {
  it('ignores taps before the gates open', () => {
    playGame(tapDerby, 2, (g) => {
      g.input(0, tap(5));
      expect(g.tv().taps.p1).toBe(0);
      g.advance(3_000);
      g.input(0, tap(5));
      expect(g.tv().taps.p1).toBe(5);
    });
  });

  it('gives the win to the first horse home and lets the others finish', () => {
    const game = playGame(tapDerby, ['Ann', 'Bob', 'Cy'], (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL - 20, 1: GOAL });
      expect(g.tv().finished).toEqual(['p2']);
      expect(g.pad(1)).toMatchObject({ big: '1st', done: true });
      expect(g.pad(0).done).toBeUndefined();
      expect(g.scores).toBeNull();

      gallop(g, { 0: 20 });
      expect(g.pad(0)).toMatchObject({ big: '2nd', done: true });
      g.input(2, tap(7));
      expect(g.scores).toBeNull();
      g.advance(8_000);
    });
    expect(game.scores).toEqual({ p2: 3, p1: 2, p3: 1 });
  });

  it('never moves a horse past the line', () => {
    playGame(tapDerby, 2, (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL - 5 });
      g.advance(1_000);
      g.input(0, tap(12));
      g.input(0, tap(12));
      expect(g.tv().taps.p1).toBe(GOAL);
      expect(g.tv().finished).toEqual(['p1']);
    });
  });

  it('ends shortly after every horse is home', () => {
    const game = playGame(tapDerby, 2, (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL, 1: GOAL - 10 });
      gallop(g, { 1: 10 });
      expect(g.scores).toBeNull();
      expect(g.tv().endsAt).toBe(g.now() + 2_000);
      g.advance(2_000);
    });
    expect(game.scores).toEqual({ p1: 2, p2: 1 });
  });

  it('calls the race on distance when nobody finishes, sharing tied places', () => {
    const game = playGame(tapDerby, 4, (g) => {
      g.advance(4_000);
      g.input(0, tap(4));
      g.input(1, tap(9));
      g.input(2, tap(4));
      g.advance(45_000);
    });
    expect(game.scores).toEqual({ p2: 4, p1: 3, p3: 3, p4: 1 });
  });

  it('does not count taps faster than a thumb can make them', () => {
    playGame(tapDerby, 2, (g) => {
      g.advance(3_000);
      for (let i = 0; i < 20; i++) g.input(0, tap(12));
      expect(g.tv().taps.p1).toBe(12);
      g.advance(1_000);
      g.input(0, tap(12));
      expect(g.tv().taps.p1).toBe(24);
    });
  });

  it('drops input that fails the schema', () => {
    playGame(tapDerby, 2, (g) => {
      g.advance(4_000);
      g.rawInput(0, tap(9_999));
      g.rawInput(0, tap(0));
      g.rawInput(0, 'giddy up');
      expect(g.tv().taps.p1).toBe(0);
    });
  });

  it('does not wait for a horse whose rider left', () => {
    const game = playGame(tapDerby, 3, (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL, 1: GOAL - 10 });
      g.leave(2);
      expect(g.scores).toBeNull();
      gallop(g, { 1: 10 });
      expect(g.tv().endsAt).toBe(g.now() + 2_000);
      g.advance(2_000);
    });
    expect(game.scores).toEqual({ p1: 2, p2: 1 });
  });

  it('never ranks a rider who left before the line above the ones who rode on', () => {
    const game = playGame(tapDerby, 4, (g) => {
      g.advance(3_000);
      gallop(g, { 0: 60, 1: 40, 2: 20, 3: 10 });
      g.leave(0);
      gallop(g, { 1: GOAL - 40 });
      g.advance(8_000);
    });
    expect(game.left).toEqual({ p1: 0 });
    expect(game.scores).toEqual({ p2: 3, p3: 2, p4: 1 });
  });

  it('keeps a finisher who left on the podium', () => {
    const game = playGame(tapDerby, 2, (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL });
      g.leave(0);
      g.advance(8_000);
    });
    expect(game.scores).toEqual({ p1: 2, p2: 1 });
  });

  it('ranks finishers ahead of horses still running', () => {
    const horse = (taps: number, place = 0) => ({ taps, place });
    const horses = { a: horse(100, 2), b: horse(100, 1), c: horse(60), d: horse(60), e: horse(10) };
    expect(Object.values(horses).map((each) => placeOf(each, horses))).toEqual([2, 1, 3, 3, 5]);
  });

  it('has no winner when nobody left the gate', () => {
    const game = playGame(tapDerby, 3, (g) => g.advance(3_000 + 45_000));
    expect(game.scores).toEqual({ p1: 0, p2: 0, p3: 0 });
  });

  it('does not keep the finishers waiting for a rider whose phone is gone', () => {
    const game = playGame(tapDerby, 3, (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL - 10, 1: GOAL - 10, 2: 30 });
      g.connection(2, false);
      gallop(g, { 0: 10 });
      // Bob is still riding, so the last call runs.
      g.advance(2_000);
      expect(g.scores).toBeNull();
      gallop(g, { 1: 10 });
      g.advance(1_999);
      expect(g.scores).toBeNull();
      g.advance(1);
    });
    expect(game.scores).toEqual({ p1: 3, p2: 2, p3: 1 });
  });

  it('waits again for a rider who comes back and gallops', () => {
    const game = playGame(tapDerby, 2, (g) => {
      g.advance(3_000);
      gallop(g, { 0: GOAL - 10, 1: 30 });
      g.connection(1, false);
      g.connection(1, true);
      g.input(1, tap(5));
      gallop(g, { 0: 10 });
      g.advance(2_000);
      expect(g.scores).toBeNull();
      g.advance(6_000);
    });
    expect(game.scores).toEqual({ p1: 2, p2: 1 });
  });
});

describe('Tap Derby levels', () => {
  it('plays the Derby when no level is picked: one race of 100 taps with nothing in the way', () => {
    expect(tapDerby.levels).toEqual([
      { id: 'derby', name: 'Derby' },
      { id: 'sprint', name: 'Sprint' },
      { id: 'steeplechase', name: 'Steeplechase' },
    ]);
    playGame(tapDerby, 2, (g) => expect(g.tv()).toMatchObject({ look: 'derby', goal: 100, fences: [], heats: 1 }));
  });

  it('finishes a race that was saved before there were levels as the Derby', () => {
    const before = playGame(tapDerby, 2, (g) => {
      g.advance(3_000);
      gallop(g, { 0: 90, 1: 30 });
    });
    const saved = before.save()!;
    const state = saved.state as { level?: string; world: { map?: unknown } };
    delete state.level;
    delete state.world.map;
    const game = playGame(tapDerby, saved, (g) => {
      gallop(g, { 0: 10 });
      expect(g.tv()).toMatchObject({ look: 'derby', goal: 100, finished: ['p1'] });
      g.advance(8_000);
    }, { startAt: before.now() });
    expect(game.scores).toEqual({ p1: 2, p2: 1 });
  });
});

describe('Tap Derby: Sprint', () => {
  /** One dash: each player makes their taps, and the race is called. */
  const dash = (g: Race, taps: Record<number, number>) => {
    g.advance(3_000);
    gallop(g, taps);
    g.advance(4_000);
  };
  const sprint = (players: number, script: (g: Race) => void) => playGame(tapDerby, players, script, { level: 'sprint' });

  it('adds up the points of three dashes', () => {
    const game = sprint(3, (g) => {
      dash(g, { 0: 40, 1: 30, 2: 20 });
      expect(g.tv()).toMatchObject({ heat: 2, taps: { p1: 0, p2: 0, p3: 0 }, points: { p1: 3, p2: 2, p3: 1 } });
      dash(g, { 0: 10, 1: 40, 2: 20 });
      expect(g.tv()).toMatchObject({ heat: 3, points: { p1: 4, p2: 5, p3: 3 } });
      dash(g, { 0: 40, 1: 10, 2: 20 });
    });
    expect(game.scores).toEqual({ p1: 7, p2: 6, p3: 5 });
  });

  it('keeps the points of a rider who leaves once home, and none of the dash of one who leaves on the way', () => {
    const game = sprint(4, (g) => {
      dash(g, { 0: 40, 1: 30, 2: 20, 3: 10 });
      g.advance(3_000);
      gallop(g, { 0: 40, 1: 30, 2: 20 });
      g.leave(0);
      g.leave(1);
      g.advance(4_000);
      dash(g, { 2: 40 });
    });
    expect(game.left).toEqual({ p1: 8, p2: 3 });
  });

  it('stops once the leader cannot be caught', () => {
    const game = sprint(2, (g) => {
      dash(g, { 0: 40, 1: 30 });
      dash(g, { 0: 40, 1: 30 });
    });
    expect(game.scores).toEqual({ p1: 4, p2: 2 });
  });

  it('does not wait in the next dash for a phone that went in this one', () => {
    sprint(3, (g) => {
      g.connection(2, false);
      dash(g, { 0: 40, 1: 30 });
      g.advance(3_000);
      gallop(g, { 0: 40, 1: 40 });
      expect(g.tv().endsAt).toBe(g.now() + 2_000);
    });
  });
});

describe('Tap Derby: Steeplechase', () => {
  const [first, second] = LEVELS[2]!.is.fences as [number, number];
  const chase = (script: (g: Race) => void) => playGame(tapDerby, 2, script, { level: 'steeplechase' });
  /** Rides Ann to the first take-off line, and says when she got there. */
  const takeOff = (g: Race) => {
    g.advance(3_000);
    gallop(g, { 0: first });
    expect(g.tv().leaps).toHaveProperty('p1');
    return g.now();
  };
  /** A tap made `ms` after take-off. */
  const tapIn = (g: Race, off: number, ms: number) => g.input(0, { control: 'gallop', value: 2, at: off + ms });

  it('jumps by itself at the take-off line, and lands further on', () => {
    chase((g) => {
      takeOff(g);
      expect(g.tv().taps.p1).toBe(first);
      g.advance(LEAP_MS + 100);
      expect(g.tv()).toMatchObject({ leaps: {}, taps: { p1: first + LEAP } });
    });
  });

  it('forgives the taps of a hand coming to rest, and of one that starts again at the landing', () => {
    chase((g) => {
      const off = takeOff(g);
      // The last tap before letting go is dated when its batch was sent.
      g.advance(LET_GO_MS + BATCH_MS - 1);
      tapIn(g, off, LET_GO_MS + BATCH_MS - 1);
      g.advance(LEAP_MS - LET_GO_MS - BATCH_MS);
      tapIn(g, off, LEAP_MS - REMOUNT_MS);
      expect(g.tv().leaps.p1).toEqual({ at: off - g.tv().startsAt, until: off - g.tv().startsAt + LEAP_MS });
    });
  });

  it('takes the fence and the horse down when the rider does not let go, for the longer time once', () => {
    chase((g) => {
      const off = takeOff(g);
      g.advance(900);
      tapIn(g, off, 900);
      expect(g.tv().leaps.p1).toMatchObject({ down: true });
      g.advance(DOWN_MS - 100);
      tapIn(g, off, 900 + DOWN_MS - 100);
      expect(g.tv().taps.p1).toBe(first);
      g.advance(200);
      expect(g.tv()).toMatchObject({ leaps: {}, taps: { p1: first + LEAP } });
    });
  });

  it('judges a tap by when it was made, so a slow link neither spoils a jump nor saves one', () => {
    chase((g) => {
      const off = takeOff(g);
      g.advance(LET_GO_MS + 300);
      tapIn(g, off, LET_GO_MS - 100);
      expect(g.tv().leaps.p1!.down).toBeUndefined();
      tapIn(g, off, LET_GO_MS + BATCH_MS);
      expect(g.tv().leaps.p1!.down).toBe(true);
    });
  });

  it('does not carry a horse on with taps made in the air that arrive after the landing', () => {
    chase((g) => {
      const off = takeOff(g);
      g.advance(LEAP_MS + 100);
      tapIn(g, off, LEAP_MS - REMOUNT_MS - 1);
      expect(g.tv().taps.p1).toBe(first + LEAP);
      tapIn(g, off, LEAP_MS - REMOUNT_MS);
      expect(g.tv().taps.p1).toBe(first + LEAP + 2);
    });
  });

  it('never carries a horse past a take-off line, however big the batch', () => {
    chase((g) => {
      takeOff(g);
      g.advance(LEAP_MS + 100);
      const before = second - first - LEAP;
      g.advance(2_000);
      gallop(g, { 0: before + 9 });
      expect(g.tv().taps.p1).toBe(second);
    });
  });

  it('is won by letting go: a rider who clears every fence beats a faster one who mashes through them', () => {
    const game = playGame(
      tapDerby,
      2,
      (g) => {
        g.advance(3_000);
        for (let i = 0; i < 400 && !g.scores; i++) {
          g.advance(100);
          const jumping = 'p1' in g.tv().leaps;
          // Ann makes ten taps a second and lets go to jump, Bob makes thirteen and never does.
          if (!jumping) g.input(0, { control: 'gallop', value: 1, at: g.now() });
          g.input(1, { control: 'gallop', value: i % 3 ? 1 : 2, at: g.now() });
        }
      },
      { level: 'steeplechase' },
    );
    expect(game.scores).toEqual({ p1: 2, p2: 1 });
  });
});
