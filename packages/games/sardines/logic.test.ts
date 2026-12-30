import { describe, expect, it } from 'vitest';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { COLS, HIDDEN_POINTS, isFloor, MAX_ROUNDS, REVEAL_MS, ROWS, sardines, SEEK_MS, STEP_MS, TURN, vault, type Dir, type Lit, type Spot } from './logic';

type Game = Played<ControlInput, ReturnType<typeof sardines.tvView>, PhoneView>;

const STEPS: Record<Dir, [number, number]> = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };
const hider = (g: Game) => g.players.findIndex((p) => p.id === g.tv().hider);
const lit = (g: Game, player: number) => g.pad(player).scene as Lit | undefined;
const seekers = (g: Game) => g.players.map((_, i) => i).filter((i) => i !== hider(g));
const at = (g: Game, player: number): Spot => {
  const light = g.tv().lights[g.players[player]!.id];
  if (light) return { x: light.x, y: light.y };
  return lit(g, hider(g))!.spot;
};

/** Swipes a player towards a side of the vault; the hider's phone shows it turned. */
const go = (g: Game, player: number, dir: Dir | 'stop') =>
  g.input(player, dir === 'stop' ? { control: 'stop', value: true, at: g.now() } : { control: 'walk', value: player === hider(g) ? TURN[dir] : dir, at: g.now() });

/** The swipes that lead from one tile to another. */
function route(grid: string[], from: Spot, to: Spot): Dir[] {
  const seen = new Map<string, Dir[]>([[`${from.x},${from.y}`, []]]);
  const queue = [from];
  for (const spot of queue) {
    const path = seen.get(`${spot.x},${spot.y}`)!;
    if (spot.x === to.x && spot.y === to.y) return path;
    for (const dir of Object.keys(STEPS) as Dir[]) {
      const next = { x: spot.x + STEPS[dir][0], y: spot.y + STEPS[dir][1] };
      if (!isFloor(grid, next.x, next.y) || seen.has(`${next.x},${next.y}`)) continue;
      seen.set(`${next.x},${next.y}`, [...path, dir]);
      queue.push(next);
    }
  }
  throw new Error('no way there');
}

/** Walks a player one tile a tick, stopping at the end. */
function walk(g: Game, player: number, path: Dir[]) {
  for (const dir of path) {
    go(g, player, dir);
    g.advance(STEP_MS);
  }
  go(g, player, 'stop');
}

/** The hider walks `steps` tiles away from the lamp, then the lights come on. */
function hide(g: Game, steps = 6): Spot {
  const grid = g.tv().grid;
  const home = g.tv().home;
  const far = grid
    .flatMap((row, y) => [...row].map((_, x) => ({ x, y })))
    .filter(({ x, y }) => isFloor(grid, x, y))
    .find((spot) => route(grid, home, spot).length === steps)!;
  walk(g, hider(g), route(grid, home, far));
  g.advance(g.tv().endsAt - g.now() + STEP_MS);
  expect(g.tv().phase).toBe('seek');
  return far;
}
const find = (g: Game, player: number, spot: Spot) => walk(g, player, route(g.tv().grid, at(g, player), spot));

describe('sardines', () => {
  it('builds a vault where every floor tile can be reached', () => {
    for (let seed = 1; seed <= 40; seed++) {
      let n = seed * 7919;
      const rng = () => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648);
      const { grid, rooms } = vault(rng);
      expect(grid).toHaveLength(ROWS);
      expect(grid.every((row) => row.length === COLS)).toBe(true);
      // A wall all the way round, so nobody walks off the map.
      expect(grid[0]).not.toContain('#');
      expect(grid[ROWS - 1]).not.toContain('#');
      expect(grid.every((row) => row[0] === '.' && row[COLS - 1] === '.')).toBe(true);
      grid.forEach((row, y) => [...row].forEach((tile, x) => tile === '#' && route(grid, rooms[0]!, { x, y })));
    }
  });

  it('lets only the hider move while hiding, and keeps the hiding spot off the TV', () => {
    playGame(sardines, 3, (g) => {
      const [seeker] = seekers(g);
      const home = g.tv().home;
      const open = (Object.keys(STEPS) as Dir[]).find((dir) => isFloor(g.tv().grid, home.x + STEPS[dir][0], home.y + STEPS[dir][1]))!;
      go(g, seeker!, open);
      g.advance(STEP_MS * 2);
      expect(at(g, seeker!)).toEqual(home);
      const spot = hide(g);
      expect(spot).not.toEqual(home);
      expect(g.tv().pile).toBeNull();
      expect(JSON.stringify(g.tv())).not.toContain(JSON.stringify(spot).slice(0, -1));
      expect(lit(g, seeker!)).toBeUndefined();
      expect(lit(g, hider(g))!.spot).toMatchObject(spot);
      // Once hidden, the hider stays put.
      go(g, hider(g), open);
      g.advance(STEP_MS * 3);
      expect(lit(g, hider(g))!.spot).toMatchObject(spot);
    });
  });

  it('keeps a seeker walking until a wall, turns at the next opening and stops on a tap', () => {
    playGame(sardines, 2, (g) => {
      const spot = hide(g);
      const [seeker] = seekers(g);
      const grid = g.tv().grid;
      const start = at(g, seeker!);
      // Not towards the hiding spot, where the walk would end.
      const clear = (Object.keys(STEPS) as Dir[]).filter((d) => (STEPS[d][0] ? spot.y !== start.y : spot.x !== start.x));
      const dir = clear.find((d) => isFloor(grid, start.x + STEPS[d][0] * 2, start.y + STEPS[d][1] * 2) && isFloor(grid, start.x + STEPS[d][0], start.y + STEPS[d][1]))!;
      go(g, seeker!, dir);
      g.advance(STEP_MS * 2);
      expect(at(g, seeker!)).toEqual({ x: start.x + STEPS[dir][0] * 2, y: start.y + STEPS[dir][1] * 2 });
      go(g, seeker!, 'stop');
      const stopped = at(g, seeker!);
      g.advance(STEP_MS * 4);
      expect(at(g, seeker!)).toEqual(stopped);
      // Left to walk, they end against a wall.
      go(g, seeker!, dir);
      g.advance(STEP_MS * 30);
      const end = at(g, seeker!);
      expect(isFloor(grid, end.x + STEPS[dir][0], end.y + STEPS[dir][1])).toBe(false);
      expect(g.tv().lights[g.players[seeker!]!.id]!.dir).toBeNull();
    });
  });

  it('shows the hiding spot on the TV only once a flashlight is on it', () => {
    playGame(sardines, 3, (g) => {
      const spot = hide(g, 8);
      const [first] = seekers(g);
      const path = route(g.tv().grid, at(g, first!), spot);
      walk(g, first!, path.slice(0, -1));
      expect(g.tv().pile).toEqual(spot);
      expect(g.tv().found).toEqual([]);
    });
  });

  it('squeezes finders in, pays the early ones more and ends the round when all are in', () => {
    playGame(sardines, 4, (g) => {
      const spot = hide(g);
      const [a, b, c] = seekers(g);
      find(g, a!, spot);
      expect(g.tv().found).toEqual([g.players[a!]!.id]);
      expect(g.tv().lights[g.players[a!]!.id]).toBeUndefined();
      expect(g.pad(a!).use).toEqual([]);
      expect(lit(g, a!)!.spot).toMatchObject(spot);
      expect(g.tv().scores[g.players[a!]!.id]).toBe(3);
      // Squeezed in, their swipes do nothing.
      go(g, a!, 'left');
      find(g, b!, spot);
      expect(g.tv().phase).toBe('seek');
      find(g, c!, spot);
      expect(g.tv().phase).toBe('reveal');
      expect(g.tv().pile).toEqual(spot);
      expect([a, b, c].map((i) => g.tv().scores[g.players[i!]!.id])).toEqual([3, 2, 1]);
      expect(g.tv().scores[g.tv().hider]).toBe(0);
    });
  });

  it('pays the hider for every seeker still searching when time runs out', () => {
    playGame(sardines, 3, (g) => {
      const spot = hide(g);
      const [a] = seekers(g);
      const who = g.tv().hider;
      find(g, a!, spot);
      g.advance(SEEK_MS);
      expect(g.tv().phase).toBe('reveal');
      expect(g.tv().scores[who]).toBe(HIDDEN_POINTS);
      expect(g.tv().gained[who]).toBe(HIDDEN_POINTS);
    });
  });

  it('does not count a find made on the step after time ran out', () => {
    playGame(sardines, 3, (g) => {
      const spot = hide(g);
      const [a] = seekers(g);
      const who = g.tv().hider;
      const path = route(g.tv().grid, at(g, a!), spot);
      walk(g, a!, path.slice(0, -1));
      g.advance(g.tv().endsAt - g.now() - 1);
      go(g, a!, path.at(-1)!);
      g.advance(STEP_MS);
      expect(g.tv().phase).toBe('reveal');
      expect(g.tv().found).toEqual([]);
      expect(g.tv().scores[who]).toBe(HIDDEN_POINTS * 2);
    });
  });

  it('has everyone find, for the same points, a hider who never left the lamp', () => {
    playGame(sardines, 4, (g) => {
      const who = g.tv().hider;
      const [a] = seekers(g);
      g.advance(g.tv().endsAt - g.now() + STEP_MS);
      // A swipe sent as the search starts is too late to walk away from the find.
      go(g, a!, 'right');
      g.advance(STEP_MS);
      expect(g.tv().phase).toBe('reveal');
      expect(g.tv().found).toHaveLength(3);
      expect(seekers(g).map((i) => g.tv().scores[g.players[i]!.id])).toEqual([3, 3, 3]);
      expect(g.tv().scores[who]).toBe(0);
    });
  });

  it('stands a seeker still while their phone is away', () => {
    playGame(sardines, 3, (g) => {
      hide(g);
      const [a] = seekers(g);
      const dir = (Object.keys(STEPS) as Dir[]).find((d) => isFloor(g.tv().grid, g.tv().home.x + STEPS[d][0], g.tv().home.y + STEPS[d][1]))!;
      go(g, a!, dir);
      g.connection(a!, false);
      g.advance(STEP_MS * 4);
      expect(at(g, a!)).toEqual(g.tv().home);
      g.connection(a!, true);
      go(g, a!, dir);
      g.advance(STEP_MS);
      expect(at(g, a!)).not.toEqual(g.tv().home);
    });
  });

  it('gives a new hider and a new vault each round and ends after everyone, four at most, has hidden', () => {
    for (const n of [2, 3, 8]) {
      const g = playGame(sardines, n, (g) => {
        const hiders = new Set<string>();
        const rounds = Math.min(n, MAX_ROUNDS);
        expect(g.tv().rounds).toBe(rounds);
        for (let round = 0; round < rounds; round++) {
          expect(g.tv().round).toBe(round);
          hiders.add(g.tv().hider);
          // A hider who never leaves the lamp is found the moment the lights come on.
          while (!g.scores && g.tv().round === round) g.advance(STEP_MS);
        }
        expect(hiders.size).toBe(rounds);
      });
      expect(Object.keys(g.scores!)).toHaveLength(n);
    }
  });

  it('ends the round when the hider leaves, and the game when one player is left', () => {
    playGame(sardines, 3, (g) => {
      hide(g);
      const gone = hider(g);
      g.leave(gone);
      expect(g.tv().phase).toBe('reveal');
      expect(g.tv().pile).toBeNull();
      g.advance(REVEAL_MS);
      expect(g.tv().phase).toBe('hide');
      expect(g.tv().hider).not.toBe(g.players[gone]!.id);
      g.leave(seekers(g).find((i) => i !== gone)!);
      g.advance(REVEAL_MS);
      expect(g.scores).not.toBeNull();
    });
  });

  it('skips the turn of a player who leaves before they hide, and gives it to nobody else', () => {
    const roundsWithout = (leaver?: number) => {
      const hiders = new Set<string>();
      playGame(sardines, 8, (g) => {
        if (leaver === hider(g)) return void hiders.add('nobody');
        if (leaver !== undefined) g.leave(leaver);
        while (!g.scores) {
          hiders.add(g.tv().hider);
          g.advance(STEP_MS);
        }
      });
      return hiders.size;
    };
    expect(roundsWithout()).toBe(4);
    // Of the eight, one is hiding and three are still to hide.
    const rounds = Array.from({ length: 8 }, (_, i) => roundsWithout(i)).sort();
    expect(rounds).toEqual([1, 3, 3, 3, 4, 4, 4, 4]);
  });

  it('counts on the TV only the rounds that will be played once players who have yet to hide leave', () => {
    for (const n of [4, 8]) {
      playGame(sardines, n, (g) => {
        const planned = g.tv().rounds;
        // All but the hider and one seeker go, so at least one who was still to hide takes their round along.
        for (const i of seekers(g).slice(1)) g.leave(i);
        let played = 1;
        const shown = [g.tv().rounds];
        while (!g.scores) {
          const round = g.tv().round;
          g.advance(STEP_MS);
          if (g.scores || g.tv().round === round) continue;
          played++;
          shown.push(g.tv().rounds);
        }
        expect(played).toBeLessThan(planned);
        // From the moment they left, every round shows the number the game ends on.
        expect(shown).toEqual(Array(played).fill(played));
      });
    }
  });

  it('ends the round when the last seeker still searching leaves', () => {
    playGame(sardines, 3, (g) => {
      const spot = hide(g);
      const [a, b] = seekers(g);
      find(g, a!, spot);
      g.leave(b!);
      expect(g.tv().phase).toBe('reveal');
    });
  });
});
