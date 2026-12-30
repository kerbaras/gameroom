import { describe, expect, it } from 'vitest';
import { playGame, type Played } from '@tapup/engine/testing';
import { FALL_MS, GRACE_MS, LANES, starScoop, type Drop } from './logic';

type Game = Played<{ lane: number; at: number }, ReturnType<typeof starScoop.tvView>, ReturnType<typeof starScoop.padView>>;

const READY_MS = 4_000;
/** The drops of the wave that lands first at or after the current time. */
function nextWave(g: Game): { at: number; drops: Drop[] } {
  const { startsAt, drops } = g.tv();
  const first = drops.find((d) => startsAt + d[2] >= g.now())!;
  return { at: startsAt + first[2], drops: drops.filter((d) => d[2] === first[2]) };
}
const laneOf = (wave: { drops: Drop[] }, kind: number) => wave.drops.find((d) => d[1] === kind)?.[0];
/** The score is the TV's to show: a phone is never sent one. */
const score = (g: Game, player: number) => g.tv().ships[`p${player + 1}`]!.score;
const move = (g: Game, player: number, lane: number, at = g.now()) => g.input(player, { lane, at });
/** A lane of this wave with nothing falling in it. */
const emptyLane = (wave: { drops: Drop[] }) =>
  Array.from({ length: LANES }, (_, lane) => lane).find((lane) => wave.drops.every((d) => d[0] !== lane))!;

describe('star scoop', () => {
  it('lays out a sky that is always reachable and shown ahead of time', () => {
    playGame(starScoop, 2, (g) => {
      const { drops } = g.tv();
      expect(drops.length).toBeGreaterThan(60);
      expect(JSON.stringify(g.tv()).length).toBeLessThan(4_000);
      const stars = drops.filter((d) => d[1] !== 2);
      stars.forEach((star, i) => {
        if (i > 0) expect(Math.abs(star[0] - stars[i - 1]![0])).toBeLessThanOrEqual(3);
      });
      // No wave puts two things in one lane, and none fills every lane.
      for (const at of new Set(drops.map((d) => d[2]))) {
        const wave = drops.filter((d) => d[2] === at);
        expect(new Set(wave.map((d) => d[0])).size).toBe(wave.length);
        expect(wave.length).toBeLessThan(LANES);
      }
      expect(drops[0]![2]).toBeLessThan(FALL_MS);
    });
  });

  it('scores a star for every ship in its lane and nothing for the others', () => {
    playGame(starScoop, 3, (g) => {
      g.advance(READY_MS);
      const wave = nextWave(g);
      const star = laneOf(wave, 0) ?? laneOf(wave, 1)!;
      const worth = laneOf(wave, 0) === undefined ? 3 : 1;
      move(g, 0, star);
      move(g, 1, star);
      move(g, 2, emptyLane(wave));
      g.advance(wave.at - g.now() + GRACE_MS);
      expect(score(g, 0)).toBe(worth);
      expect(g.pad(0)).toMatchObject({ last: { at: wave.at } });
      expect(score(g, 1)).toBe(worth);
      expect(score(g, 2)).toBe(0);
      expect(g.pad(2)).toMatchObject({ last: null });
      expect(g.tv().taken).toContain(g.tv().drops.findIndex((d) => d[0] === star));
    });
  });

  it('a rock costs two points and the score never goes below zero', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      let scored = 0;
      for (;;) {
        const wave = nextWave(g);
        const rock = laneOf(wave, 2);
        if (rock !== undefined && scored >= 3) {
          move(g, 0, rock);
          g.advance(wave.at - g.now() + GRACE_MS);
          expect(score(g, 0)).toBe(scored - 2);
          expect(g.pad(0)).toMatchObject({ last: { kind: 'rock' } });
          break;
        }
        const star = wave.drops.find((d) => d[1] !== 2)!;
        move(g, 0, star[0]);
        g.advance(wave.at - g.now() + GRACE_MS);
        scored += star[1] === 1 ? 3 : 1;
        expect(score(g, 0)).toBe(scored);
      }
    }, { seed: 7 });

    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      for (;;) {
        const wave = nextWave(g);
        const rock = laneOf(wave, 2);
        move(g, 0, rock ?? emptyLane(wave));
        g.advance(wave.at - g.now() + GRACE_MS);
        if (rock === undefined) continue;
        expect(score(g, 0)).toBe(0);
        expect(g.pad(0)).toMatchObject({ last: { kind: 'rock' } });
        break;
      }
    }, { seed: 7 });
  });

  it('counts a move made in time on the phone even when it arrives late', () => {
    playGame(starScoop, 2, (g) => {
      g.advance(READY_MS);
      const wave = nextWave(g);
      const star = wave.drops.find((d) => d[1] !== 2)!;
      move(g, 0, emptyLane(wave));
      move(g, 1, emptyLane(wave));
      g.advance(wave.at - g.now() + GRACE_MS - 50);
      // Both messages arrive 300 ms after the star landed. Ann pressed just before it landed, Bob after.
      move(g, 0, star[0], wave.at - 20);
      move(g, 1, star[0], wave.at + 40);
      g.advance(50);
      expect(score(g, 0)).toBeGreaterThan(0);
      expect(score(g, 1)).toBe(0);
    });
  });

  it('counts an in-time move that is overtaken by a later one on the way', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      const wave = nextWave(g);
      const star = wave.drops.find((d) => d[1] !== 2)!;
      const start = star[0] > 0 ? star[0] - 1 : star[0] + 1;
      move(g, 0, start);
      g.advance(wave.at - g.now() + 200);
      // Pressed onto the star before it landed and off it after; the second press arrives first.
      move(g, 0, start, wave.at + 100);
      move(g, 0, star[0], wave.at - 30);
      g.advance(GRACE_MS - 200);
      expect(score(g, 0)).toBeGreaterThan(0);
      expect(g.pad(0).lane).toBe(start);
    });
  });

  it('does not let a phone date a move further back than the grace window', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      const wave = nextWave(g);
      const star = wave.drops.find((d) => d[1] !== 2)!;
      move(g, 0, emptyLane(wave));
      g.advance(wave.at - g.now() + GRACE_MS);
      const later = nextWave(g);
      g.advance(Math.min(200, later.at - g.now() - 1));
      move(g, 0, star[0], wave.at - 5_000);
      expect(score(g, 0)).toBe(0);
      expect(g.tv().ships.p1!.lane).toBe(star[0]);
    });
  });

  it('drops input that fails the schema', () => {
    playGame(starScoop, 1, (g) => {
      const lane = g.pad(0).lane;
      g.rawInput(0, { lane: LANES, at: g.now() });
      g.rawInput(0, { lane: -1, at: g.now() });
      g.rawInput(0, { lane: 1.5, at: g.now() });
      g.rawInput(0, { lane: 1, at: Infinity });
      g.rawInput(0, 'left');
      expect(g.pad(0).lane).toBe(lane);
    });
  });

  it('ends on its own with each ship\'s score, without a player who left', () => {
    const game = playGame(starScoop, 3, (g) => {
      g.advance(READY_MS);
      const wave = nextWave(g);
      move(g, 0, wave.drops.find((d) => d[1] !== 2)![0]);
      move(g, 1, emptyLane(wave));
      g.leave(2);
      expect(Object.keys(g.tv().ships)).toEqual(['p1', 'p2']);
      g.advance(wave.at - g.now() + GRACE_MS);
      const mine = score(g, 0);
      move(g, 0, emptyLane(nextWave(g)));
      // Sit the rest out somewhere and let the clock run down.
      g.advance(60_000);
      expect(mine).toBeGreaterThan(0);
    });
    expect(game.scores).not.toBeNull();
    expect(Object.keys(game.scores!)).toEqual(['p1', 'p2']);
  });

  it('sends a phone its lane and its last catch, and no score or clock to read', () => {
    playGame(starScoop, 2, (g) => {
      expect(Object.keys(g.pad(0)).sort()).toEqual(['lane', 'last', 'playUntil', 'startsAt']);
    });
  });

  it('starts ships spread across the lanes', () => {
    playGame(starScoop, 8, (g) => {
      const lanes = Object.values(g.tv().ships).map((ship) => ship.lane);
      expect(Math.min(...lanes)).toBe(0);
      expect(Math.max(...lanes)).toBe(LANES - 1);
    });
    playGame(starScoop, 1, (g) => expect(g.pad(0).lane).toBe(3));
  });
});
