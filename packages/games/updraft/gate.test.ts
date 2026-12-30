import { describe, expect, it } from 'vitest';
import { CELL, animals, character, clips, extras } from '@tapup/engine/avatar';
import { MIDDLE, tips } from './gate';

/** The rows of the avatar cell the tallest and the lowest flyer reach, over every animal, hat and frame of flight. */
function reach(): { top: number; bottom: number } {
  let top = CELL;
  let bottom = 0;
  for (let animal = 0; animal < animals.length; animal++) {
    for (let accessory = 0; accessory < extras.length; accessory++) {
      for (const action of ['flap', 'glide', 'dive'] as const) {
        for (let frame = 0; frame < clips[action].frames.length; frame++) {
          const { pixels } = character({ animal, color: 0, outfit: 0, accessory }, action, frame).art;
          for (let i = 0; i < CELL * CELL; i++) {
            if (!pixels[i]) continue;
            top = Math.min(top, Math.floor(i / CELL));
            bottom = Math.max(bottom, Math.floor(i / CELL));
          }
        }
      }
    }
  }
  return { top, bottom };
}

describe('Updraft gates', () => {
  // The sky of a 1280x720 TV: heights 0 to 1 run from stage row 337 up to row 61.
  const toY = (y: number) => Math.round(337 - y * 276);
  const { top, bottom } = reach();

  it.each([
    ['the first and widest gate', 0.17],
    ['the last and narrowest gate', 0.12],
  ])('a flyer that just threads %s touches neither rock', (_, half) => {
    const mark = { at: 3_200, y: 0.5, half };
    const { upper, lower } = tips(mark, toY);
    // Its middle on the very edge of the opening still scores, so all of it has to be in the clear there.
    expect(toY(mark.y + half) - MIDDLE[1] + top).toBeGreaterThanOrEqual(upper);
    expect(toY(mark.y - half) - MIDDLE[1] + bottom).toBeLessThan(lower);
  });

  it('the rock starts where the tallest flyer ends, so a miss looks like one', () => {
    const mark = { at: 3_200, y: 0.5, half: 0.12 };
    const { upper, lower } = tips(mark, toY);
    expect(upper).toBe(toY(mark.y + mark.half) - MIDDLE[1] + top);
    expect(lower).toBe(toY(mark.y - mark.half) - MIDDLE[1] + bottom + 1);
  });
});
