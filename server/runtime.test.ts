import { expect, test } from 'vitest';
import { seededRng } from './runtime';

const first = (seed: bigint) => {
  const rng = seededRng(seed);
  return Array.from({ length: 8 }, rng);
};

test('the same seed gives the same numbers', () => {
  expect(first(12345n)).toEqual(first(12345n));
});

test('seeds that differ only above 32 bits give different numbers', () => {
  for (const bit of [32n, 64n, 96n, 127n]) {
    expect(first(1n | (1n << bit))).not.toEqual(first(1n));
  }
});

test('numbers stay in [0, 1) and are spread out', () => {
  const rng = seededRng(7n);
  const draws = Array.from({ length: 10000 }, rng);
  expect(draws.every((n) => n >= 0 && n < 1)).toBe(true);
  const mean = draws.reduce((a, b) => a + b, 0) / draws.length;
  expect(mean).toBeGreaterThan(0.48);
  expect(mean).toBeLessThan(0.52);
});
