import { expect, test } from 'vitest';
import { placeOf, standings } from './results';

test('players with the same score share a place, and the next place skips', () => {
  const scores = { a: 5, b: 5, c: 3, d: 3, e: 1 };
  expect(Object.keys(scores).map((id) => placeOf(scores, id))).toEqual([1, 1, 3, 3, 5]);
});

test('a player with no score is placed after everyone who has one', () => {
  expect(placeOf({ a: 2, b: 0 }, 'z')).toBe(3);
});

test('a player who quit comes after those who stayed on the same score, and shares a place with others who left', () => {
  const scores = { a: 2, b: 0, c: 0, d: 0, e: 2 };
  expect(Object.keys(scores).map((id) => placeOf(scores, id, ['c', 'd', 'e']))).toEqual([1, 3, 4, 4, 2]);
});

const titles = (rows: ReturnType<typeof standings>) => Object.fromEntries(rows.flatMap((row) => row.players.map((id) => [id, row.title])));

test('a game of players has a row each, best first, and tells each one how they did', () => {
  const rows = standings({ scores: { a: 1, b: 5, c: 1 } });
  expect(rows.map(({ players, score, rank, won }) => [players, score, rank, won])).toEqual([
    [['b'], 5, '1', true],
    [['a'], 1, '2', false],
    [['c'], 1, '2', false],
  ]);
  expect(titles(rows)).toEqual({ a: 'You came 2nd', b: 'You won!', c: 'You came 2nd' });
});

test('players tied on the top score all win, and a game nobody scored in has no winner', () => {
  expect(titles(standings({ scores: { a: 4, b: 4, c: 2 } }))).toEqual({ a: 'You won!', b: 'You won!', c: 'You came 3rd' });
  const rows = standings({ scores: { a: 0, b: 0 } });
  expect(rows.map(({ rank, won }) => [rank, won])).toEqual([['–', false], ['–', false]]);
  expect(titles(rows)).toEqual({ a: 'No winner', b: 'No winner' });
});

test('a player who quit a game won by staying comes after those who stayed on the same score', () => {
  const rows = standings({ scores: { a: 2, b: 2 }, quit: ['a'] });
  expect(rows.map(({ players, rank }) => [players, rank])).toEqual([[['b'], '1'], [['a'], '2']]);
});

test('in a game that can be drawn, sharing first place is a draw and nobody won', () => {
  const rows = standings({ scores: { a: 1, b: 1, c: 0 }, draws: true });
  expect(rows.map(({ rank, won }) => [rank, won])).toEqual([['1', false], ['1', false], ['3', false]]);
  expect(titles(rows)).toEqual({ a: 'A draw!', b: 'A draw!', c: 'You came 3rd' });
  // One player ahead of the rest still wins it.
  expect(titles(standings({ scores: { a: 2, b: 1 }, draws: true }))).toEqual({ a: 'You won!', b: 'You came 2nd' });
  // Nobody scored: still a draw, as the game's own board says, and still no place.
  expect(standings({ scores: { a: 0, b: 0 }, draws: true }).map(({ rank, won, title }) => [rank, won, title])).toEqual([['–', false, 'A draw!'], ['–', false, 'A draw!']]);
});

test('a game played as one team has one row with no place and no winner, whatever it scored', () => {
  const [crew, ...others] = standings({ scores: { a: 590, b: 590, c: 590 }, teams: { a: 0, b: 0, c: 0 } });
  expect(others).toEqual([]);
  expect(crew).toEqual({ players: ['a', 'b', 'c'], score: 590, rank: '', won: true, title: 'Team score' });
  expect(standings({ scores: { a: 0, b: 0 }, teams: { a: 0, b: 0 } })).toEqual([{ players: ['a', 'b'], score: 0, rank: '', won: false, title: 'Team score' }]);
});

test('teams are placed against each other, one row a team', () => {
  const scores = { a: 530, b: 530, c: 610, d: 610 };
  const rows = standings({ scores, teams: { a: 0, b: 0, c: 1, d: 1 } });
  expect(rows).toEqual([
    { players: ['c', 'd'], score: 610, rank: '1', won: true, title: 'Your team won!' },
    { players: ['a', 'b'], score: 530, rank: '2', won: false, title: 'Your team came 2nd' },
  ]);
  expect(titles(standings({ scores: { a: 0, b: 0 }, teams: { a: 0, b: 1 } }))).toEqual({ a: 'No winner', b: 'No winner' });
});

test('a team has the score of its players who stayed, not of one who left on the way', () => {
  const rows = standings({ scores: { a: 300, b: 120, c: 120 }, teams: { a: 0, b: 0, c: 0 }, left: ['a'] });
  expect(rows).toEqual([{ players: ['b', 'c', 'a'], score: 120, rank: '', won: true, title: 'Team score' }]);
  // A team that all left keeps the best any of them had.
  expect(standings({ scores: { a: 40, b: 90 }, teams: { a: 0, b: 0 }, left: ['a', 'b'] })[0]!.score).toBe(90);
});
