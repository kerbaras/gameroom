// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { HOUSES, isFloor, vault, type House } from './logic';
import { standing, TILE } from './scene';

/** How much of the floor to either side of their feet a player needs to look like they stand on it. */
const FEET = 13;

const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const turned = (grid: string[]) => [...grid[0]!].map((_, x) => grid.map((row) => row[x]).join(''));

describe('a huddle on the hiding spot', () => {
  it.each(Object.entries<House>(HOUSES))('stands on the floor wherever they hide in the %s, and nobody covers anybody', (_, house) => {
    for (let seed = 1; seed <= 20; seed++) {
      const { grid: built } = vault(seeded(seed), house);
      for (const grid of [built, turned(built)]) {
        // One assertion for the whole vault: an assertion for each pair of players in each crowd on each tile takes seconds.
        const wrong: string[] = [];
        grid.forEach((line, y) => [...line].forEach((_, x) => {
          if (!isFloor(grid, x, y)) return;
          for (let crowd = 1; crowd <= 8; crowd++) {
            const spots = Array.from({ length: crowd }, (_, slot) => standing(grid, { x, y }, crowd, slot, false));
            const off = spots.filter((p) => [-FEET, FEET].some((dx) => !isFloor(grid, Math.floor((p.x + dx) / TILE), Math.floor(p.y / TILE))));
            const covered = spots.some((a, i) => spots.slice(i + 1).some((b) => !(Math.hypot(a.x - b.x, a.y - b.y) > 29)));
            if (off.length) wrong.push(`${crowd} at ${x},${y}: ${JSON.stringify(off)} off the floor`);
            if (covered) wrong.push(`${crowd} at ${x},${y}: ${JSON.stringify(spots)} cover each other`);
          }
        }));
        expect(wrong, `in\n${grid.join('\n')}`).toEqual([]);
      }
    }
  });
});
