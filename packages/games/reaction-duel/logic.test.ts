import { describe, expect, it } from 'vitest';
import { AWAY_MS } from '@tapup/engine';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { LEVELS, REVEAL_MS, ROUNDS, WINDOW_MS, reactionDuel, roundPoints, trickFor } from './logic';

type TvView = ReturnType<typeof reactionDuel.tvView>;
type Game = Played<ControlInput, TvView, PhoneView>;

/** Moves the clock to `ms` after green. */
const toGreen = (g: Game, ms = 0) => g.advance(g.tv().goAt + ms - g.now());
/** A tap that `player`'s phone dates `ms` after green. */
const tap = (g: Game, player: number, ms: number, turn = g.pad(player).turn) => g.input(player, { control: 'tap', value: true, at: g.tv().goAt + ms, turn });
const resultOf = (g: Game, player: number) => g.tv().results[g.players[player]!.id];

describe('roundPoints', () => {
  it('gives a point per player beaten; false starts and no-shows beat nobody', () => {
    const points = roundPoints(['a', 'b', 'c', 'd'], { a: { ms: 300 }, b: { ms: 250 }, c: { early: true } });
    expect(points).toEqual({ a: 2, b: 3, c: 0, d: 0 });
  });

  it('gives tied players the same points', () => {
    expect(roundPoints(['a', 'b', 'c'], { a: { ms: 200 }, b: { ms: 200 }, c: { ms: 400 } })).toEqual({ a: 1, b: 1, c: 0 });
  });
});

describe('Reaction Duel', () => {
  it('turns green at a random moment and ranks the times the phones measured', () => {
    playGame(reactionDuel, ['Ann', 'Bob'], (g) => {
      const wait = g.tv().goAt - g.now();
      expect(wait).toBeGreaterThanOrEqual(2_500);
      expect(wait).toBeLessThan(6_000);
      expect(g.pad(0).signal!.at).toBe(g.tv().goAt);

      toGreen(g, 300);
      tap(g, 0, 280);
      expect(g.tv().phase).toBe('wait');
      expect(resultOf(g, 0)).toEqual({ ms: 280 });
      expect(resultOf(g, 1)).toBeUndefined();

      tap(g, 1, 240);
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 0, p2: 1 }, totals: { p1: 0, p2: 1 } });
      expect(g.pad(1)).toMatchObject({ big: '240 ms', note: 'Fastest! +1' });
      expect(g.pad(0)).toMatchObject({ big: '280 ms', note: '+0' });
    });
  });

  it('ranks by the phone-measured time, not by arrival order', () => {
    playGame(reactionDuel, 2, (g) => {
      toGreen(g, 250);
      tap(g, 0, 400); // slow thumb, fast link
      g.advance(2_000);
      tap(g, 1, 210); // fast thumb, two seconds of lag
      expect(g.tv().points).toEqual({ p1: 0, p2: 1 });
    });
  });

  it('counts a tap before green, or an impossibly fast one, as a false start', () => {
    playGame(reactionDuel, 3, (g) => {
      tap(g, 0, -1_000);
      expect(resultOf(g, 0)).toEqual({ early: true });
      tap(g, 1, 300); // claims a time long before green
      expect(resultOf(g, 1)).toEqual({ early: true });
      toGreen(g, 100);
      tap(g, 2, 40);
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 0, p2: 0, p3: 0 } });
    });
  });

  it('takes one answer per round and ignores stale rounds and bad input', () => {
    playGame(reactionDuel, 2, (g) => {
      const { turn } = g.pad(0);
      toGreen(g, 500);
      tap(g, 0, 200, turn! + 1);
      tap(g, 0, WINDOW_MS + 1);
      g.rawInput(0, { control: 'tap', value: 'x', at: g.now(), turn });
      g.rawInput(0, 'tap');
      expect(resultOf(g, 0)).toBeUndefined();
      tap(g, 0, 350);
      tap(g, 0, 200); // a resend must not improve the time
      expect(resultOf(g, 0)).toEqual({ ms: 350 });
    });
  });

  it('closes a round by itself when someone never taps', () => {
    playGame(reactionDuel, 2, (g) => {
      toGreen(g, 300);
      tap(g, 0, 290);
      g.advance(4_200);
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 1, p2: 0 } });
      expect(g.pad(1)).toMatchObject({ note: 'Too slow' });
    });
  });

  it(`plays ${ROUNDS} rounds and ends with the points`, () => {
    const game = playGame(reactionDuel, ['Ann', 'Bob', 'Cy'], (g) => {
      for (let round = 1; round <= ROUNDS; round++) {
        expect(g.tv()).toMatchObject({ round, phase: 'wait' });
        toGreen(g, 600);
        tap(g, 0, 200);
        tap(g, 1, 300);
        tap(g, 2, 500);
        expect(g.scores).toBeNull();
        g.advance(g.tv().nextAt - g.now());
      }
    });
    expect(game.scores).toEqual({ p1: 10, p2: 5, p3: 0 });
  });

  it('does not call a tie that paid nobody the fastest', () => {
    playGame(reactionDuel, 3, (g) => {
      toGreen(g, 400);
      for (const player of [0, 1, 2]) tap(g, player, 300);
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 0, p2: 0, p3: 0 } });
      expect(g.pad(0)).toMatchObject({ big: '300 ms', note: 'Tie! +0' });
    });
    playGame(reactionDuel, 3, (g) => {
      toGreen(g, 600);
      tap(g, 0, 300);
      tap(g, 1, 300);
      tap(g, 2, 500);
      expect(g.pad(0)).toMatchObject({ big: '300 ms', note: 'Fastest! +1' });
    });
  });

  it('ends at once when one player is left with nobody to race', () => {
    const game = playGame(reactionDuel, 2, (g) => {
      toGreen(g, 300);
      tap(g, 0, 250);
      g.advance(4_500);
      expect(g.tv().totals).toEqual({ p1: 1, p2: 0 });
      g.leave(1);
      expect(g.scores).toEqual({ p1: 1 });
    });
    expect(game.scores).toEqual({ p1: 1 });
  });

  it('does not wait on a player who left', () => {
    const game = playGame(reactionDuel, 3, (g) => {
      toGreen(g, 300);
      tap(g, 0, 250);
      tap(g, 2, 260);
      expect(g.tv().phase).toBe('wait');
      g.leave(1);
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 1, p3: 0 } });
      g.advance(ROUNDS * 15_000);
    });
    expect(game.scores).toEqual({ p1: 1, p3: 0 });
  });
});

const DAY = 1_000_000;
const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const levelled = (level: string, players: number, script: (g: Game) => void, seed = 1) => playGame(reactionDuel, players, script, { level, seed });

describe('levels', () => {
  it('starts on Green Light: no decoys, and a round saved before there were levels goes on as one', () => {
    expect(LEVELS.map(({ name }) => name)).toEqual(['Green Light', 'Decoys', 'Quick Draw']);
    const run = (level?: string) => {
      const seen: unknown[] = [];
      playGame(reactionDuel, 3, (g) => { while (!g.scores) { g.advance(250); seen.push(g.tv(), g.pad(0)); } }, { seed: 3, level });
      return seen;
    };
    expect(run('green-light')).toEqual(run());
    playGame(reactionDuel, 2, (g) => {
      g.advance(100);
      const saved = JSON.parse(JSON.stringify(g.save()), (key, value) => (['trick', 'windowMs', 'decoys'].includes(key) ? undefined : value));
      playGame(reactionDuel, saved, (old) => {
        const { goAt } = g.tv();
        old.advance(goAt + 1_950 - old.now());
        old.input(0, { control: 'tap', value: true, at: goAt + 1_900, turn: g.pad(0).turn });
        expect(old.tv()).toMatchObject({ trick: 'none', windowMs: WINDOW_MS, decoys: [] });
        expect(resultOf(old, 0)).toEqual({ ms: 1_900 });
      }, { startAt: g.now() });
    });
  });

  it('shows none to three colours before green, each different and none on top of another', () => {
    for (const trick of ['colours', 'lies'] as const) {
      const rng = seeded(11);
      const rounds = Array.from({ length: 400 }, () => trickFor(trick, DAY, rng));
      const counts = [0, 1, 2, 3].map((n) => rounds.filter(({ decoys }) => decoys.length === n).length);
      for (const count of counts) expect(count).toBeGreaterThan(40);
      for (const { decoys, goAt } of rounds) {
        expect(new Set(decoys.map(({ colour }) => colour)).size).toBe(decoys.length);
        decoys.forEach(({ at, until }, i) => {
          expect(at).toBeGreaterThanOrEqual(DAY + 1_500);
          expect(until - at).toBeGreaterThanOrEqual(650);
          const next = decoys[i + 1]?.at ?? goAt;
          if (trick === 'colours' || i < decoys.length - 1) expect(next - until).toBeGreaterThanOrEqual(500);
          else expect(next).toBeGreaterThanOrEqual(until);
        });
        expect(goAt - DAY).toBeGreaterThanOrEqual(2_150);
        expect(goAt - DAY).toBeLessThan(11_000);
      }
      const flips = rounds.filter(({ decoys, goAt }) => decoys.at(-1)?.until === goAt).length;
      if (trick === 'colours') expect(flips).toBe(0);
      else expect(flips).toBeGreaterThan(60);
    }
  });

  it('never tells a phone when the light changes, so that it cannot give a decoy away', () => {
    for (const level of ['decoys', 'quick-draw']) {
      levelled(level, 2, (g) => {
        const { goAt, nextAt } = g.tv();
        const first = JSON.stringify(g.pad(0));
        expect(g.pad(0)).toMatchObject({ note: 'Watch the TV' });
        for (const secret of ['signal', 'decoys', String(goAt), String(nextAt)]) expect(first).not.toContain(secret);
        // Not by a change of screen either.
        while (g.now() < goAt + 600) {
          g.advance(100);
          expect(JSON.stringify(g.pad(0))).toBe(first);
        }
      });
    }
  });

  it('calls out whoever fell for a colour, times the others from green, and answers a tap that came too late', () => {
    // A seed whose first round has a decoy well before green.
    const seed = [...Array(50).keys()].find((seed) => {
      let ok = false;
      levelled('quick-draw', 3, (g) => { const [d] = g.tv().decoys; ok = !!d && g.tv().goAt - d.until > 1_000; }, seed);
      return ok;
    })!;
    levelled('quick-draw', 3, (g) => {
      const { goAt, decoys, windowMs } = g.tv();
      expect(windowMs).toBe(750);
      g.advance(decoys[0]!.at + 300 - g.now());
      tap(g, 0, g.now() - goAt);
      expect(resultOf(g, 0)).toEqual({ early: true, fooled: decoys[0]!.colour });
      expect(g.pad(0)).toMatchObject({ note: 'Fooled!' });
      toGreen(g, 800);
      tap(g, 1, 300);
      expect(resultOf(g, 1)).toEqual({ ms: 300 });
      tap(g, 2, 790);
      expect(resultOf(g, 2)).toEqual({ late: true });
      expect(g.pad(2)).toMatchObject({ note: 'Too slow' });
      // Everyone has answered: the round does not wait any longer.
      expect(g.tv()).toMatchObject({ phase: 'reveal', points: { p1: 0, p2: 2, p3: 0 } });
    }, seed);
  });

  it('a tap before any colour is only too soon', () => {
    levelled('decoys', 2, (g) => {
      g.advance(500);
      tap(g, 0, g.now() - g.tv().goAt);
      expect(resultOf(g, 0)).toEqual({ early: true });
      expect(g.pad(0)).toMatchObject({ note: 'Too soon!' });
    });
  });
});

describe('a phone that is gone', () => {
  it('ends the round once everyone here has tapped, and waits for the phone again once it is back', () => {
    playGame(reactionDuel, 3, (g: Game) => {
      g.connection(2, false);
      toGreen(g, 300);
      tap(g, 0, 250);
      tap(g, 1, 280);
      expect(g.tv().phase).toBe('wait');
      // The three seconds run from when the phone went.
      g.advance(AWAY_MS);
      expect(g.tv()).toMatchObject({ phase: 'reveal', round: 1, totals: { p1: 2, p2: 1, p3: 0 } });

      g.connection(2, true);
      g.advance(REVEAL_MS);
      toGreen(g, 300);
      tap(g, 0, 250);
      tap(g, 1, 280);
      expect(g.tv().phase).toBe('wait');
      tap(g, 2, 200);
      expect(g.tv()).toMatchObject({ phase: 'reveal', round: 2, totals: { p1: 3, p2: 1, p3: 2 } });
    });
  });
});
