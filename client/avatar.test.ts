import { describe, expect, it } from 'vitest';
import { actions, animals, character, clips, extras } from '../shared/avatar';
import { paths } from './avatar';

/** Pixels the SVG paths cover: every sub-path is `M<x> <y>h<width>v1H<x>Z`, one pixel tall. */
function drawn(art: ReturnType<typeof paths>): number {
  let pixels = 0;
  for (const { d } of art) for (const run of d.split('h').slice(1)) pixels += parseInt(run, 10);
  return pixels;
}

describe('AvatarSprite paths', () => {
  it('draws every pixel of every animal in every headwear and clip, so ears and hats are never cut off', () => {
    const clipped: string[] = [];
    for (let animal = 0; animal < animals.length; animal++) {
      for (let accessory = 0; accessory < extras.length; accessory++) {
        for (const action of actions) {
          for (let frame = 0; frame < clips[action].frames.length; frame++) {
            const look = { animal, color: 0, outfit: 0, accessory };
            let painted = 0;
            for (const pixel of character(look, action, frame).art.pixels) if (pixel) painted++;
            if (drawn(paths(look, action, frame)) !== painted) clipped.push(`${animals[animal]} with ${extras[accessory]}, ${action} ${frame}`);
          }
        }
      }
    }
    expect(clipped).toEqual([]);
  }, 30_000);
});
