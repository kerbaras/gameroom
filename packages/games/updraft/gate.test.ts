import { describe, expect, it } from 'vitest';
import { CELL, animals, character, clips, extras } from '@tapup/engine/avatar';
import { MIDDLE, tips } from './gate';

/** The rows of the avatar cell one look reaches from and to, over every frame of flight. */
function reach(animal: number, accessory: number): { top: number; bottom: number } {
  let top = CELL;
  let bottom = 0;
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
  return { top, bottom };
}

describe('Updraft gates', () => {
  // The sky of a 1280x720 TV: heights 0 to 1 run from stage row 337 up to row 61.
  const toY = (y: number) => Math.round(337 - y * 276);
  const looks = animals.flatMap((_, animal) => extras.map((_, accessory) => reach(animal, accessory)));
  /** How many stage rows of ear or hat tip may cross a rock, and how wide a gap a bonk may leave: under a third of a head. */
  const SLACK = 7;

  it.each([
    ['the first and widest gate', 0.17],
    ['the last and narrowest gate', 0.12],
  ])('a flyer on the very edge of %s, where it still scores and next bonks, is drawn at the rock', (_, half) => {
    const mark = { at: 3_200, y: 0.5, half };
    const { upper, lower } = tips(mark, toY);
    for (const { top, bottom } of looks) {
      const head = toY(mark.y + half) - MIDDLE[1] + top;
      const feet = toY(mark.y - half) - MIDDLE[1] + bottom;
      expect(Math.abs(head - upper)).toBeLessThanOrEqual(SLACK);
      expect(feet).toBeLessThan(lower);
      expect(lower - feet).toBeLessThanOrEqual(2);
    }
  });

  it('every bare head but the bunny\'s ears clears the upper rock', () => {
    const mark = { at: 3_200, y: 0.5, half: 0.12 };
    const { upper } = tips(mark, toY);
    const bare = animals.map((name, animal) => ({ name, ...reach(animal, 0) })).filter(({ name }) => name !== 'Bunny');
    for (const { top } of bare) expect(toY(mark.y + mark.half) - MIDDLE[1] + top).toBeGreaterThanOrEqual(upper);
  });
});
