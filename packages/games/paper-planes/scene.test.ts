// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { LEVELS, SKIES, skyOf } from './logic';
import { spreadOf } from './scene';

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
