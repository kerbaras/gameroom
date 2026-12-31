import { expect, test } from 'vitest';
import { z } from 'zod';
import { defineGame } from './game-sdk';
import { playGame } from './testing';
import { GameRuntime, seededRng, type SavedGame } from './runtime';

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

/** Whoever is on turn is named on the TV; a game like this is what waits on a phone that is gone. */
const turns = defineGame({
  id: 'turns',
  name: 'Turns',
  blurb: '',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.object({}),
  init: (_ctx, players) => ({ ids: players.map((p) => p.id), turn: 0, seen: [] as string[] }),
  onInput() {},
  onTimer(s, ctx) {
    do s.turn = (s.turn + 1) % s.ids.length;
    while (!ctx.connected(s.ids[s.turn]!));
  },
  onConnection(s, ctx, playerId, connected) {
    s.seen.push(`${playerId} ${connected ? 'back' : 'away'}`);
    if (!connected) ctx.setTimer('next', 0);
  },
  tvView: (s) => ({ turn: s.ids[s.turn], seen: s.seen }),
  padView: () => null,
});

test('a game is told when a phone drops, comes back or is replaced, and can ask who is connected', () => {
  playGame(turns, ['Ann', 'Bob', 'Cy'], (g) => {
    g.connection(0, false);
    expect(g.tv().seen).toEqual(['p1 away']);
    g.advance(0);
    expect(g.tv().turn).toBe('p2');

    g.connection(1, false);
    g.advance(0);
    expect(g.tv().turn).toBe('p3');

    g.connection(0, true);
    g.connection(1, false);
    expect(g.tv().seen).toEqual(['p1 away', 'p2 away', 'p1 back']);
    g.connection(0, true);
    expect(g.tv().seen).toEqual(['p1 away', 'p2 away', 'p1 back', 'p1 back']);
    g.connection(2, false);
    g.advance(0);
    expect(g.tv().turn).toBe('p1');
  });
});

test('a player whose seat is gone is not connected', () => {
  playGame(turns, 3, (g) => {
    g.leave(1);
    g.connection(1, false);
    g.connection(0, false);
    g.advance(0);
    expect(g.tv()).toEqual({ turn: 'p3', seen: ['p1 away'] });
  });
});

/** Every tap is a point; a player who leaves is forgotten, the way most games do it. */
const taps = defineGame({
  id: 'taps',
  name: 'Taps',
  blurb: '',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.object({}),
  init: (_ctx, players) => ({ points: Object.fromEntries(players.map((p) => [p.id, 0])) }),
  onInput: (s, _ctx, playerId) => void s.points[playerId]!++,
  onTimer: (s, ctx) => ctx.end(s.points),
  onLeave: (s, ctx, playerId) => {
    delete s.points[playerId];
    ctx.setTimer('end', 1_000);
  },
  scores: (s) => s.points,
  tvView: (s) => s.points,
  padView: () => null,
});

test('the score a player had when they left is kept for the results', () => {
  const { scores, left } = playGame(taps, 3, (g) => {
    g.input(0, {});
    g.input(0, {});
    g.input(1, {});
    g.leave(0);
    expect(g.tv()).toEqual({ p2: 1, p3: 0 });
    g.input(0, {});
    g.advance(1_000);
  });
  expect(scores).toEqual({ p2: 1, p3: 0 });
  expect(left).toEqual({ p1: 2 });
});

test('a generator told how many numbers were drawn gives the ones that follow', () => {
  const rng = seededRng(99n);
  const all = Array.from({ length: 40 }, rng);
  for (const drawn of [0, 1, 3, 4, 5, 17, 39]) {
    const rest = seededRng(99n, drawn);
    expect(all.slice(drawn).map(() => rest())).toEqual(all.slice(drawn));
  }
});

/** Deals a random card every second, and keeps a Set, which a game's state may hold. */
const dealer = defineGame({
  id: 'dealer',
  name: 'Dealer',
  blurb: '',
  minPlayers: 1,
  maxPlayers: 8,
  input: z.object({ pick: z.number() }),
  init(ctx) {
    ctx.setTimer('deal', 1000);
    return { cards: [] as number[], picks: new Set<number>(), late: 0 };
  },
  onInput(s, _ctx, _playerId, input) {
    s.picks.add(input.pick);
  },
  onTimer(s, ctx) {
    s.cards.push(Math.floor(ctx.rng() * 1000));
    s.late = ctx.now();
    if (s.cards.length === 5) ctx.end({});
    else ctx.setTimer('deal', 1000);
  },
  tvView: (s) => ({ cards: s.cards, picks: [...s.picks] }),
  padView: () => null,
});

test('a saved game goes on with the same state, random numbers, timers and replayed inputs', () => {
  const uncut = playGame(dealer, 2, (g) => g.advance(5000), { seed: 5 });

  let saved: SavedGame | null = null;
  playGame(dealer, 2, (g) => {
    g.advance(2400);
    g.input(0, { pick: 7 });
    saved = structuredClone(g.save());
  }, { seed: 5 });
  expect(saved).toMatchObject({ gameId: 'dealer', timers: { deal: 1_003_000 }, players: ['p1', 'p2'] });

  // The server is back 300 ms later: the timer that had 600 ms left fires 300 ms in.
  const resumed = playGame(dealer, saved!, (g) => {
    expect(g.tv()).toBeUndefined();
    g.advance(299);
    g.input(1, { pick: 9 });
    expect(g.tv()).toEqual({ cards: uncut.tv().cards.slice(0, 2), picks: [7, 9] });
    g.advance(1);
    expect(g.tv().cards).toEqual(uncut.tv().cards.slice(0, 3));
    g.advance(2000);
  }, { startAt: 1_002_700 });
  expect(resumed.tv().cards).toEqual(uncut.tv().cards);
  expect(resumed.scores).toEqual({});
  expect(resumed.save()).toBeNull();
});

test('a timer that came due while the server was away fires as soon as the game goes on', () => {
  let saved: SavedGame | null = null;
  playGame(dealer, 1, (g) => void (saved = structuredClone(g.save())));
  const resumed = playGame(dealer, saved!, (g) => g.advance(0), { startAt: 1_060_000 });
  expect(resumed.tv().cards).toHaveLength(1);
});
