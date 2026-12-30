import { describe, expect, it } from 'vitest';
import type { ControlInput, PhoneView, SwipeDir } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { BALL_MS, BREAK_MS, CRACKS, HOP_MS, LAG_MS, ROUNDS, rinkFor, spawns, STAND_MS, STOMP_MS, THAW_AFTER_MS, thinIce } from './logic';

type Go = SwipeDir | 'tap';
type Game = Played<ControlInput, ReturnType<typeof thinIce.tvView>, PhoneView>;

const start = (g: Game) => g.advance(g.tv().startsAt - g.now());
const go = (g: Game, player: number, move: Go, at = g.now()) => 
  g.input(player, move === 'tap' ? { control: 'stomp', value: true, at } : { control: 'hop', value: move, at });
/** A copy, so a test can compare it with later. */
const skater = (g: Game, player: number) => structuredClone(g.tv().skaters[g.players[player]!.id]!);
const tile = (g: Game, x: number, y: number) => g.tv().tiles[y * g.tv().cols + x]!;
/** Hops along a path, one hop at a time. */
const walk = (g: Game, player: number, ...path: Go[]) => {
  for (const step of path) {
    go(g, player, step);
    g.advance(HOP_MS);
  }
};
/** Keeps these players hopping to the least cracked tile beside them. */
const dance = (g: Game, dancers: number[], until: () => boolean) => {
  for (let i = 0; i < 200 && !until(); i++) {
    for (const player of dancers) {
      const { x, y, fellAt } = skater(g, player);
      if (fellAt) continue;
      const { cols, rows } = g.tv();
      const options: Array<[Go, number, number]> = [['left', x - 1, y], ['right', x + 1, y], ['up', x, y - 1], ['down', x, y + 1]];
      const best = options
        .filter(([, tx, ty]) => tx >= 0 && ty >= 0 && tx < cols && ty < rows && tile(g, tx, ty)[1] === 0)
        .sort((a, b) => tile(g, a[1], a[2])[0] - tile(g, b[1], b[2])[0])[0];
      if (best) go(g, player, best[0]);
    }
    g.advance(600);
  }
};

describe('thin ice', () => {
  it('starts everyone apart on whole ice, for every number of players', () => {
    for (let n = 2; n <= 8; n++) {
      const { cols, rows } = rinkFor(n);
      const places = spawns(n, cols, rows);
      expect(new Set(places.map((p) => `${p.x},${p.y}`)).size).toBe(n);
      for (const a of places) for (const b of places) if (a !== b) expect(Math.abs(a.x - b.x) + Math.abs(a.y - b.y)).toBeGreaterThan(1);
      playGame(thinIce, n, (g) => {
        expect(g.tv().tiles).toHaveLength(cols * rows);
        expect(g.tv().tiles.every(([cracks, goneAt]) => cracks === 0 && goneAt === 0)).toBe(true);
      });
    }
  });

  it('hops one tile a swipe and cracks the tile landed on, but not before the start', () => {
    playGame(thinIce, 2, (g) => {
      go(g, 0, 'right');
      const { x, y } = skater(g, 0);
      start(g);
      expect(skater(g, 0).x).toBe(x);
      go(g, 0, 'right');
      expect(skater(g, 0)).toMatchObject({ x: x + 1, y });
      expect(tile(g, x + 1, y)[0]).toBe(1);
    });
  });

  it('keeps a swipe made during a hop and plays it on landing', () => {
    playGame(thinIce, 2, (g) => {
      start(g);
      const { x, y } = skater(g, 0);
      go(g, 0, 'right');
      g.advance(100);
      go(g, 0, 'down');
      expect(skater(g, 0)).toMatchObject({ x: x + 1, y });
      g.advance(HOP_MS);
      expect(skater(g, 0)).toMatchObject({ x: x + 1, y: y + 1 });
    });
  });

  it('teeters at the edge of the rink instead of walking off', () => {
    playGame(thinIce, 2, (g) => {
      start(g);
      walk(g, 0, 'down', 'down');
      expect(skater(g, 0)).toMatchObject({ y: g.tv().rows - 1, fellAt: 0, move: { kind: 'teeter' } });
    });
  });

  it('drops a player who stands still, and the other one wins the round', () => {
    playGame(thinIce, 2, (g) => {
      start(g);
      dance(g, [1], () => g.tv().overAt > 0);
      expect(skater(g, 0).fellAt).toBe(g.tv().startsAt + CRACKS * STAND_MS + BREAK_MS + LAG_MS);
      expect(skater(g, 0)).toMatchObject({ won: 0, shoved: false });
      expect(skater(g, 1)).toMatchObject({ won: 1, score: 1, fellAt: 0 });
    });
  });

  it('calls it a tie when the last two go through together', () => {
    playGame(thinIce, 2, (g) => {
      start(g);
      g.advance(CRACKS * STAND_MS + BREAK_MS + LAG_MS);
      expect(g.tv().overAt).toBe(g.now());
      for (const player of [0, 1]) expect(skater(g, player)).toMatchObject({ fellAt: g.now(), won: 0, score: 0 });
    });
  });

  it('still calls it a tie when the two go through a moment apart', () => {
    playGame(thinIce, 2, (g) => {
      start(g);
      go(g, 0, 'right');
      g.advance(30);
      go(g, 1, 'left');
      for (let i = 0; i < 700 && !g.tv().overAt; i++) g.advance(10);
      expect([0, 1].map((player) => skater(g, player).won)).toEqual([0, 0]);
      expect(skater(g, 0).fellAt).toBe(skater(g, 1).fellAt);
      expect(skater(g, 0).fellAt).toBeGreaterThan(0);
    });
  });

  it('counts a hop made before the tile went, even when it arrives late', () => {
    playGame(thinIce, 2, (g) => {
      start(g);
      const { x, y } = skater(g, 0);
      g.advance(CRACKS * STAND_MS + BREAK_MS);
      const gone = tile(g, x, y)[1];
      expect(gone).toBe(g.now());
      g.advance(LAG_MS - 50);
      go(g, 0, 'right', g.now());
      expect(skater(g, 0).x).toBe(x);
      go(g, 0, 'right', gone - 20);
      expect(skater(g, 0)).toMatchObject({ x: x + 1, fellAt: 0 });
      g.advance(LAG_MS);
      expect(skater(g, 0).fellAt).toBe(0);
    });
  });

  it('stomps the four tiles around, then has to wait', () => {
    playGame(thinIce, 2, (g) => {
      start(g);
      g.advance(10);
      const { x, y } = skater(g, 0);
      go(g, 0, 'tap');
      const around = [tile(g, x - 1, y), tile(g, x + 1, y), tile(g, x, y - 1), tile(g, x, y + 1)];
      expect(around.map(([cracks]) => cracks)).toEqual([1, 1, 1, 1]);
      go(g, 0, 'tap');
      expect(tile(g, x + 1, y)[0]).toBe(1);
      g.advance(STOMP_MS);
      go(g, 0, 'tap');
      expect(tile(g, x + 1, y)[0]).toBe(2);
    });
  });

  it('shoves whoever is on the tile landed on, and off the rink into the water', () => {
    playGame(thinIce, 2, (g) => {
      start(g);
      // Bring the first player beside the second, who starts one in from the far corner.
      const them = skater(g, 1);
      const me = skater(g, 0);
      const across = them.x - me.x;
      walk(g, 0, ...Array<Go>(Math.abs(them.y - me.y)).fill(them.y > me.y ? 'down' : 'up'));
      walk(g, 0, ...Array<Go>(Math.abs(across) - 1).fill(across > 0 ? 'right' : 'left'));
      const push: Go = across > 0 ? 'right' : 'left';
      go(g, 0, push);
      expect(skater(g, 1)).toMatchObject({ x: them.x + Math.sign(across), fellAt: 0, move: { kind: 'shoved' } });
      g.advance(HOP_MS);
      go(g, 0, push);
      expect(skater(g, 1)).toMatchObject({ shoved: true });
      expect(skater(g, 1).fellAt).toBe(g.now());
      expect(g.tv().overAt).toBe(g.now());
    });
  });

  it('leaps a hole one tile wide', () => {
    playGame(thinIce, 2, (g) => {
      start(g);
      const { x, y } = skater(g, 0);
      for (let i = 0; i < CRACKS; i++) walk(g, 0, 'left', 'right');
      const gone = tile(g, x - 1, y)[1];
      expect(gone).toBeGreaterThan(g.now());
      g.advance(gone + 1 - g.now());
      go(g, 0, 'left');
      expect(skater(g, 0)).toMatchObject({ x: x - 2, y, move: { kind: 'leap' } });
    });
  });

  it('lets a soaked player throw snowballs that crack the ice', () => {
    playGame(thinIce, 3, (g) => {
      start(g);
      dance(g, [1, 2], () => skater(g, 0).fellAt > 0);
      expect(g.tv().overAt).toBe(0);
      go(g, 0, 'tap');
      expect(g.tv().balls).toHaveLength(0);
      while (g.pad(0).fill! < 1) g.advance(50);
      expect(g.pad(0)).toMatchObject({ big: 'Splash!', note: 'Tap to throw a snowball' });
      go(g, 0, 'tap');
      const [ball] = g.tv().balls;
      expect(ball).toMatchObject({ by: 'p1', landAt: g.now() + BALL_MS });
      const before = tile(g, ball!.x, ball!.y)[0];
      g.advance(BALL_MS);
      expect(tile(g, ball!.x, ball!.y)[0]).toBeGreaterThan(before);
    });
  });

  it('melts the rink from the outside in, so a round cannot last', () => {
    playGame(thinIce, 2, (g) => {
      start(g);
      dance(g, [0], () => g.now() > g.tv().thawAt + 25_000 || g.tv().overAt > 0);
      expect(g.tv().overAt).toBeGreaterThan(0);
      expect(g.tv().overAt - g.tv().startsAt).toBeLessThan(THAW_AFTER_MS + 25_000);
    });
  });

  it('plays its rounds on fresh ice and ends with the points added up', () => {
    const { scores } = playGame(thinIce, 4, (g) => {
      for (let round = 1; round <= ROUNDS; round++) {
        expect(g.tv().round).toBe(round);
        expect(g.tv().tiles.every(([cracks]) => cracks === 0)).toBe(true);
        start(g);
        for (let i = 0; i < 90_000 && !g.tv().overAt; i += 100) g.advance(100);
        expect(g.tv().overAt).toBeGreaterThan(0);
        g.advance(4_000);
      }
    });
    expect(Object.keys(scores!)).toHaveLength(4);
  });

  it('goes on without a player who leaves, and ends when one is left', () => {
    const game = playGame(thinIce, 3, (g) => {
      start(g);
      g.advance(10);
      g.leave(0);
      expect(Object.keys(g.tv().skaters)).toHaveLength(2);
      expect(g.tv().overAt).toBe(0);
      g.leave(1);
      expect(g.tv().overAt).toBe(g.now());
      g.advance(5_000);
    });
    expect(game.scores).toEqual({ p3: expect.any(Number) });
  });

  it('counts a player who left as outlasted by whoever is still dry', () => {
    playGame(thinIce, 3, (g) => {
      start(g);
      g.advance(STAND_MS * CRACKS);
      go(g, 0, 'down');
      go(g, 1, 'down');
      g.advance(BREAK_MS + LAG_MS);
      // The third stood still and is in the water; they did not outlast the one who now leaves.
      expect(skater(g, 2).fellAt).toBeGreaterThan(0);
      g.leave(1);
      expect(g.tv().overAt).toBe(g.now());
      expect(skater(g, 0).won).toBe(2);
      expect(skater(g, 2).won).toBe(0);
    });
  });

  it('gives the last one dry a point when the only other player leaves', () => {
    const game = playGame(thinIce, 2, (g) => {
      start(g);
      g.leave(1);
      expect(g.pad(0)).toMatchObject({ big: '+1', outcomeNote: 'You stayed dry!' });
      g.advance(6_000);
    });
    expect(game.scores).toEqual({ p1: 1 });
  });

  it('stops telling the phone to hop once a hop can no longer save the skater', () => {
    playGame(thinIce, 2, (g) => {
      start(g);
      g.advance(STAND_MS * CRACKS);
      const goneAt = g.tv().tiles.find(([, at]) => at > 0)![1];
      expect(g.pad(0)).toMatchObject({ big: 'Hop!', buzz: true });
      g.advance(goneAt - g.now() + LAG_MS - 50);
      expect(skater(g, 0).fellAt).toBe(0);
      const before = skater(g, 0);
      go(g, 0, 'down');
      expect(skater(g, 0)).toMatchObject({ x: before.x, y: before.y });
      expect(g.pad(0).big).toBeUndefined();
    });
  });

  it('ignores input that is not a move', () => {
    playGame(thinIce, 2, (g) => {
      start(g);
      const before = JSON.stringify(g.tv());
      g.rawInput(0, { control: 'hop', value: 'fly', at: g.now() });
      g.rawInput(0, { control: 'hop', value: 'left', at: null });
      expect(JSON.stringify(g.tv())).toBe(before);
    });
  });
});
