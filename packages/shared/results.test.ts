import { expect, test } from 'vitest';
import { hasWinner, placeOf } from './results';

test('players with the same score share a place, and the next place skips', () => {
  const scores = { a: 5, b: 5, c: 3, d: 3, e: 1 };
  expect(Object.keys(scores).map((id) => placeOf(scores, id))).toEqual([1, 1, 3, 3, 5]);
});

test('a player with no score is placed after everyone who has one', () => {
  expect(placeOf({ a: 2, b: 0 }, 'z')).toBe(3);
});

test('a player who left before the end comes after those who stayed on the same score, and shares a place with others who left', () => {
  const scores = { a: 2, b: 0, c: 0, d: 0, e: 2 };
  expect(Object.keys(scores).map((id) => placeOf(scores, id, ['c', 'd', 'e']))).toEqual([1, 3, 4, 4, 2]);
});

test('a game nobody scored in has no winner', () => {
  expect(hasWinner({ a: 0, b: 0, c: 0 })).toBe(false);
  expect(hasWinner({})).toBe(false);
});

test('a tie above zero still has winners', () => {
  expect(hasWinner({ a: 4, b: 4 })).toBe(true);
  expect(hasWinner({ a: 1, b: 0 })).toBe(true);
});
