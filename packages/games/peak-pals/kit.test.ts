import { describe, expect, it } from 'vitest';
import { COLS, PARSED } from './levels';
import { MARGIN, THEMES, TILE, dress, groundMask, solidAt, waterAt, waterMask } from './kit';

describe('Peak Pals on the sprite kit', () => {
  it('picks each ground tile from the ground around it', () => {
    const map = PARSED[0]!;
    // The ledge of the first level: nothing above or below, ground on one side at its ends and both in the middle.
    expect(groundMask(map, 9, 8)).toBe(2);
    expect(groundMask(map, 11, 8)).toBe(2 | 8);
    expect(groundMask(map, 13, 8)).toBe(8);
    // The floor runs off both sides of the screen and down past the bottom of it.
    expect(groundMask(map, 0, 11)).toBe(2 | 4 | 8);
    expect(groundMask(map, COLS - 1, 12)).toBe(1 | 2 | 4 | 8);
  });

  it('carries on past each side wall with what the level ends in', () => {
    // The first level's floor, and the open air over it.
    expect(solidAt(PARSED[0]!, -MARGIN, 11)).toBe(true);
    expect(solidAt(PARSED[0]!, -MARGIN, 10)).toBe(false);
    expect(groundMask(PARSED[0]!, -MARGIN, 11)).toBe(groundMask(PARSED[0]!, 0, 11));
    // The third level ends in water on the left and a cliff on the right.
    expect(waterAt(PARSED[2]!, -MARGIN, 12)).toBe(true);
    expect(solidAt(PARSED[2]!, -MARGIN, 12)).toBe(false);
    expect(solidAt(PARSED[2]!, COLS - 1 + MARGIN, 8)).toBe(true);
  });

  it('carries a wall that reaches the top of the level on above it, and leaves open sky open', () => {
    const map = PARSED[1]!;
    const wall = map.solid[0]!.findIndex(Boolean);
    expect(wall).toBeGreaterThan(-1);
    expect(solidAt(map, wall, -3)).toBe(true);
    expect(groundMask(map, wall, 0) & 1).toBe(1);
    expect(solidAt(map, map.solid[0]!.findIndex((solid) => !solid), -3)).toBe(false);
  });

  it('gives water a surface only where it is open to the air', () => {
    expect(waterMask(PARSED[1]!, 9, 12)).toBe(14);
  });

  it('has a theme for every level', () => {
    expect(THEMES).toHaveLength(PARSED.length);
  });

  it.each(PARSED.map((map, level) => [level, map] as const))('plants level %i on its ground and clear of what is played with', (level, map) => {
    const decor = dress(map, THEMES[level]!);
    expect(decor.length).toBeGreaterThan(4);
    const busy = [...map.gates, ...map.plates, ...map.coins, map.key, map.door, ...(map.crate ? [map.crate] : [])];
    for (const d of decor.filter((d) => !d.behind)) {
      const x = Math.floor(d.x / TILE);
      const y = d.y / TILE;
      expect(map.solid[y]![x], `${d.name} stands on ground`).toBe(true);
      expect(map.solid[y - 1]![x], `${d.name} is not buried`).toBe(false);
      expect(busy.some(([bx, by]) => bx === x && by === y - 1), `${d.name} at ${x},${y - 1} is clear`).toBe(false);
    }
  });

  it('dresses a level the same way every time', () => {
    expect(dress(PARSED[2]!, THEMES[2]!)).toEqual(dress(PARSED[2]!, THEMES[2]!));
  });
});
