// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { LEVELS, SKIES, skyOf } from './logic';
import { spreadOf, stackTags, type Tag } from './scene';

/** The pilot's head, in metres above its plane (`HEAD` in the scene). */
const HEAD = 14;

describe('the formation planes on one path are drawn in', () => {
  it('steps back and up over the Lakeside and the Storm Front, as it always has', () => {
    for (const id of ['lakeside', 'storm-front'] as const) {
      for (const height of [5, 62, 100]) {
        for (let wing = 0; wing < 8; wing++) expect(spreadOf(wing, height, SKIES[id])).toEqual({ back: wing * 17, up: wing * 5 });
      }
    }
  });

  it('never lifts a pilot into a rock roof, on any level with up to eight players', () => {
    for (const { is } of LEVELS) {
      const sky = skyOf(is);
      if (sky.roof >= 100) continue;
      for (let height = 0; height <= sky.roof; height++) {
        for (let wing = 0; wing < 8; wing++) {
          const { back, up } = spreadOf(wing, height, sky);
          expect(back).toBe(wing * 17);
          expect(up).toBeGreaterThanOrEqual(0);
          // No higher than its pilot fits, or than where it really flies when that is already too high.
          expect(height + up + HEAD).toBeLessThanOrEqual(Math.max(sky.roof, height + HEAD));
        }
      }
    }
  });

  it('is a level line off the Canyon hilltop, and opens up again lower down', () => {
    expect(spreadOf(7, 62, SKIES.canyon)).toEqual({ back: 119, up: 0 });
    expect(spreadOf(1, 40, SKIES.canyon)).toEqual({ back: 17, up: 5 });
    expect(spreadOf(7, 40, SKIES.canyon)).toEqual({ back: 119, up: 12 });
  });
});

describe('the name tags over the planes', () => {
  const overlap = (a: Tag, b: Tag) => Math.abs(a.x - b.x) < a.half + b.half && a.y > b.y - b.height && a.y - a.height < b.y;

  it('stay where they are when none runs into another', () => {
    const tags = [
      { x: 100, y: 300, half: 40, height: 20 },
      { x: 200, y: 300, half: 40, height: 20 },
      { x: 100, y: 270, half: 40, height: 20 },
    ];
    expect(stackTags(tags)).toEqual([300, 300, 270]);
  });

  it('never overlap, however the planes bunch up: eight thrown together, some down with their distance', () => {
    for (const gap of [0, 3, 17, 40]) {
      const tags = Array.from({ length: 8 }, (_, seat) => ({ x: 400 - seat * gap, y: 300 - seat * 5, half: 30 + seat * 6, height: seat % 3 ? 20 : 40 }));
      const placed = stackTags(tags).map((y, i) => ({ ...tags[i]!, y }));
      for (const [i, a] of placed.entries()) {
        expect(a.y).toBeLessThanOrEqual(tags[i]!.y);
        for (const b of placed.slice(i + 1)) expect(overlap(a, b)).toBe(false);
      }
      // The lowest tag keeps its place, so a stack always starts on a plane.
      expect(placed[0]!.y).toBe(300);
    }
  });

  it('stay under the top of the screen: a stack that would pass it goes on downwards', () => {
    for (const from of [40, 90, 150]) {
      const tags = Array.from({ length: 8 }, (_, seat) => ({ x: 400 - seat * 17, y: from - seat * 5, half: 90, height: 20 }));
      const placed = stackTags(tags, 50).map((y, i) => ({ ...tags[i]!, y }));
      for (const [i, a] of placed.entries()) {
        expect(a.y - a.height).toBeGreaterThanOrEqual(50);
        for (const b of placed.slice(i + 1)) expect(overlap(a, b)).toBe(false);
      }
    }
  });

  it('always finishes, whatever fractions of a pixel the tags sit on', () => {
    for (let n = 0; n < 200; n++) {
      const tags = Array.from({ length: 8 }, (_, seat) => ({ x: 400.3 - seat * 1.7 * n, y: 60.1 + n * 0.37 - seat * 0.1, half: 33.3 + seat / 3, height: seat % 2 ? 19.7 : 39.4 }));
      expect(stackTags(tags, 52.9)).toHaveLength(8);
    }
  });
});
