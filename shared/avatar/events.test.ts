import { describe, expect, it } from 'vitest';
import { animals, character, clips, duration, eventsBetween, sockets } from '.';

describe('eventsBetween', () => {
  const run = clips.runRight;
  const lap = duration(run);

  it('reports each step of a looping run once, whatever the tick length', () => {
    for (const tick of [7, 16, 33, 250]) {
      const heard: string[] = [];
      for (let t = 0; t < lap * 3; t += tick) heard.push(...eventsBetween(run, t, Math.min(t + tick, lap * 3)));
      expect(heard).toEqual(['stepL', 'stepR', 'stepL', 'stepR', 'stepL', 'stepR']);
    }
  });

  it('reports a one-shot clip\'s events once and none after its end', () => {
    expect(eventsBetween(clips.jump, 0, 10_000)).toEqual(['takeoff', 'apex', 'land']);
    expect(eventsBetween(clips.jump, duration(clips.jump), 10_000)).toEqual([]);
  });

  it('reports nothing for an empty span', () => {
    expect(eventsBetween(run, 50, 50)).toEqual([]);
  });
});

describe('sockets', () => {
  it('are all given, inside the cell, for every animal', () => {
    for (let animal = 0; animal < animals.length; animal++) {
      const at = character({ animal, color: 0, outfit: 0, accessory: 0 }, 'runRight', 2).sockets;
      for (const socket of sockets) {
        const [x, y] = at[socket];
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThan(72);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThan(72);
      }
    }
  });
});
