import { describe, expect, it } from 'vitest';
import { BOUNDS, SKY_H, SKY_W } from './logic';
import { SHIP_GAP, nudges, pointsAt, wordsAt } from './layout';

describe('the Star Crew TV', () => {
  it('draws two ships apart when one is right behind the other, and leaves the rest where they are', () => {
    const apart = (ax: number, ay: number, bx: number, by: number) => {
      const [a, b] = nudges([{ x: ax, y: ay }, { x: bx, y: by }]);
      return [ay + a!, by + b!];
    };
    for (const y of [BOUNDS.y0, 4, BOUNDS.y1]) {
      const [a, b] = apart(3, y, 3, y);
      expect(b! - a!).toBeCloseTo(SHIP_GAP);
      expect(Math.max(a!, b!)).toBeLessThanOrEqual(BOUNDS.y1 + 1e-9);
    }
    // The higher one stays the higher one.
    const [low, high] = apart(3, 4.2, 3, 4);
    expect(low! - high!).toBeCloseTo(SHIP_GAP);
    expect(apart(3, 4, 3, 5)).toEqual([4, 5]);
    expect(apart(3, 4, 7, 4)).toEqual([4, 4]);
    expect(nudges([{ x: 3, y: 4 }])).toEqual([0]);
  });

  it('writes points whole on the TV, wherever they were made', () => {
    for (const [x, y] of [[SKY_W, 0.7], [0, SKY_H], [15.9, 4]] as const) {
      for (const k of [0, 0.5, 1]) {
        const at = pointsAt(x, y, k);
        expect(at.x).toBeGreaterThanOrEqual(0.7);
        expect(at.x).toBeLessThanOrEqual(SKY_W - 0.7);
        expect(at.y).toBeGreaterThanOrEqual(0.6);
      }
    }
    expect(pointsAt(8, 4, 0)).toEqual({ x: 8, y: 3.5 });
  });

  it('puts the words where no ship is, between two ships when they are at the top and the bottom', () => {
    expect(wordsAt([{ y: BOUNDS.y0 }])).toBe('low');
    expect(wordsAt([{ y: BOUNDS.y1 }])).toBe('high');
    expect(wordsAt([{ y: BOUNDS.y0 }, { y: BOUNDS.y1 }])).toBe('middle');
  });
});
