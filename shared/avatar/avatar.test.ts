import { describe, expect, it } from 'vitest';
import { Avatar, CELL, actions, animals, avatarColor, avatarFor, character, clips, colors, extras, outfits } from '.';

describe('Avatar', () => {
  it('accepts every look the lists allow and nothing outside them', () => {
    const last = { animal: animals.length - 1, color: colors.length - 1, outfit: outfits.length - 1, accessory: extras.length - 1 };
    expect(Avatar.safeParse(last).success).toBe(true);
    expect(Avatar.safeParse({ ...last, animal: animals.length }).success).toBe(false);
    expect(Avatar.safeParse({ ...last, color: -1 }).success).toBe(false);
    expect(Avatar.safeParse({ ...last, outfit: 1.5 }).success).toBe(false);
    expect(Avatar.safeParse({ animal: 0 }).success).toBe(false);
  });

  it('gives eight players in a row eight valid looks in eight colours', () => {
    const looks = Array.from({ length: 8 }, (_, i) => avatarFor(i));
    for (const look of looks) expect(Avatar.safeParse(look).success).toBe(true);
    expect(new Set(looks.map(avatarColor)).size).toBe(8);
    expect(avatarColor(looks[0]!)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('draws every animal in every clip inside the sprite cell', () => {
    for (let animal = 0; animal < animals.length; animal++) {
      for (const action of actions) {
        const { art } = character({ animal, color: 0, outfit: 5, accessory: 5 }, action, clips[action].frames.length - 1);
        expect(art.pixels).toHaveLength(CELL * CELL);
        expect(art.pixels.some((p) => p !== 0)).toBe(true);
      }
    }
  });

  it('paints a look in its own colour', () => {
    const [, main] = colors[3]!;
    const packed = (255 << 24) | (parseInt(main.slice(5, 7), 16) << 16) | (parseInt(main.slice(3, 5), 16) << 8) | parseInt(main.slice(1, 3), 16);
    const { pixels } = character({ animal: 0, color: 3, outfit: 0, accessory: 0 }, 'idle', 0).art;
    expect(pixels).toContain(packed >>> 0);
  });
});
