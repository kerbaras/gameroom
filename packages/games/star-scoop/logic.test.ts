import { describe, expect, it } from 'vitest';
import { playGame, type Played } from '@tapup/engine/testing';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { FALL_MS, GRACE_MS, LANES, starScoop, type Drop } from './logic';

type Game = Played<ControlInput, ReturnType<typeof starScoop.tvView>, PhoneView>;

const READY_MS = 4_000;
/** From a wave landing until a view shows what it scored. */
const JUDGED_MS = GRACE_MS + 50;
/** The drops of the wave that lands first at or after the current time. */
function nextWave(g: Game): { at: number; drops: Drop[] } {
  const { startsAt, drops } = g.tv();
  const first = drops.find((d) => startsAt + d[2] >= g.now())!;
  return { at: startsAt + first[2], drops: drops.filter((d) => d[2] === first[2]) };
}
const laneOf = (wave: { drops: Drop[] }, kind: number) => wave.drops.find((d) => d[1] === kind)?.[0];
/** The score is the TV's to show: a phone is never sent one. */
const score = (g: Game, player: number) => ship(g, player).score;
const ship = (g: Game, player: number) => g.tv().ships[g.players[player]!.id]!;
/** Taps the way to a lane, all at one moment. */
const move = (g: Game, player: number, lane: number, at = g.now()) => {
  const by = lane - ship(g, player).lane;
  for (let i = 0; i < Math.abs(by); i++) g.input(player, { control: by < 0 ? 'left' : 'right', value: true, at });
};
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
      g.advance(wave.at - g.now() + JUDGED_MS);
      expect(score(g, 0)).toBe(worth);
      expect(ship(g, 0).last).toMatchObject({ at: wave.at - g.tv().startsAt });
      expect(score(g, 1)).toBe(worth);
      expect(score(g, 2)).toBe(0);
      expect(ship(g, 2).last).toBeNull();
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
          g.advance(wave.at - g.now() + JUDGED_MS);
          expect(score(g, 0)).toBe(scored - 2);
          expect(ship(g, 0).last).toMatchObject({ kind: 'rock' });
          expect(g.pad(0)).toMatchObject({ note: 'Crash!', buzz: true });
          break;
        }
        const star = wave.drops.find((d) => d[1] !== 2)!;
        move(g, 0, star[0]);
        g.advance(wave.at - g.now() + JUDGED_MS);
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
        g.advance(wave.at - g.now() + JUDGED_MS);
        if (rock === undefined) continue;
        expect(score(g, 0)).toBe(0);
        expect(ship(g, 0).last).toMatchObject({ kind: 'rock' });
        break;
      }
    }, { seed: 7 });
  });

  it('tells the TV a rock took nothing from a ship that had nothing', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      for (;;) {
        const wave = nextWave(g);
        const rock = laneOf(wave, 2);
        move(g, 0, rock ?? emptyLane(wave));
        g.advance(wave.at - g.now() + JUDGED_MS);
        if (rock === undefined) continue;
        expect(ship(g, 0).last).toMatchObject({ kind: 'rock', points: 0 });
        break;
      }
    }, { seed: 7 });
  });

  it('shows the TV a catch from the moment the star lands, by where each ship was then', () => {
    playGame(starScoop, 2, (g) => {
      g.advance(READY_MS);
      const wave = nextWave(g);
      const star = wave.drops.find((d) => d[1] !== 2)!;
      const index = g.tv().drops.indexOf(star);
      const beside = star[0] > 0 ? star[0] - 1 : star[0] + 1;
      const caught = () => { const { taken, landed } = g.tv(); return taken.includes(index) || landed.includes(index); };
      move(g, 0, star[0]);
      move(g, 1, beside);
      g.advance(wave.at - g.now() - 50);
      expect(caught()).toBe(false);
      g.advance(100);
      expect(caught()).toBe(true);
      // Ann leaves the lane and Bob slides into it after the star landed: Ann still caught it, Bob did not.
      move(g, 0, beside);
      move(g, 1, star[0]);
      g.advance(100);
      expect(caught()).toBe(true);
      g.advance(JUDGED_MS);
      expect(g.tv().landed).not.toContain(index);
      expect(g.tv().taken).toContain(index);
      expect(score(g, 0)).toBeGreaterThan(0);
      expect(score(g, 1)).toBe(0);
    });

    // A ship that arrives after the star landed is never shown catching it.
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      const wave = nextWave(g);
      const star = wave.drops.find((d) => d[1] !== 2)!;
      const index = g.tv().drops.indexOf(star);
      move(g, 0, star[0] > 0 ? star[0] - 1 : star[0] + 1);
      g.advance(wave.at - g.now() + 100);
      move(g, 0, star[0]);
      for (let waited = 100; waited < JUDGED_MS + 100; waited += 50) {
        g.advance(50);
        expect(g.tv().landed).not.toContain(index);
        expect(g.tv().taken).not.toContain(index);
      }
      expect(score(g, 0)).toBe(0);
    });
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
      g.advance(JUDGED_MS - GRACE_MS + 50);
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
      const [on, off] = star[0] > start ? ['right', 'left'] : ['left', 'right'];
      g.input(0, { control: off!, value: true, at: wave.at + 100 });
      g.input(0, { control: on!, value: true, at: wave.at - 30 });
      g.advance(JUDGED_MS - 200);
      expect(score(g, 0)).toBeGreaterThan(0);
      expect(ship(g, 0).lane).toBe(start);
    });
  });

  it('does not let a phone date a move further back than the grace window', () => {
    playGame(starScoop, 1, (g) => {
      g.advance(READY_MS);
      const wave = nextWave(g);
      const star = wave.drops.find((d) => d[1] !== 2)!;
      move(g, 0, emptyLane(wave));
      g.advance(wave.at - g.now() + JUDGED_MS);
      const later = nextWave(g);
      g.advance(Math.min(200, later.at - g.now() - 1));
      move(g, 0, star[0], wave.at - 5_000);
      expect(score(g, 0)).toBe(0);
      expect(g.tv().ships.p1!.lane).toBe(star[0]);
    });
  });

  it('drops input that fails the schema', () => {
    playGame(starScoop, 1, (g) => {
      const lane = ship(g, 0).lane;
      g.rawInput(0, { control: 'up', value: true, at: g.now() });
      g.rawInput(0, { control: 'left', value: 3, at: g.now() });
      g.rawInput(0, { control: 'left', value: true, at: Infinity });
      g.rawInput(0, 'left');
      expect(ship(g, 0).lane).toBe(lane);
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
      g.advance(wave.at - g.now() + JUDGED_MS);
      const mine = score(g, 0);
      move(g, 0, emptyLane(nextWave(g)));
      // Sit the rest out somewhere and let the clock run down.
      g.advance(60_000);
      expect(mine).toBeGreaterThan(0);
    });
    expect(game.scores).not.toBeNull();
    expect(Object.keys(game.scores!)).toEqual(['p1', 'p2']);
  });

  it('stops at the edges, however often the phone taps', () => {
    playGame(starScoop, 2, (g) => {
      for (let i = 0; i < LANES + 3; i++) g.input(0, { control: 'left', value: true, at: g.now() });
      expect(ship(g, 0).lane).toBe(0);
      g.input(0, { control: 'right', value: true, at: g.now() });
      expect(ship(g, 0).lane).toBe(1);
    });
  });

  it('starts ships spread across the lanes', () => {
    playGame(starScoop, 8, (g) => {
      const lanes = Object.values(g.tv().ships).map((ship) => ship.lane);
      expect(Math.min(...lanes)).toBe(0);
      expect(Math.max(...lanes)).toBe(LANES - 1);
    });
    playGame(starScoop, 1, (g) => expect(ship(g, 0).lane).toBe(3));
  });
});
