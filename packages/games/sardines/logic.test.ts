import { describe, expect, it } from 'vitest';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { COLS, HIDDEN_POINTS, HOUSES, isFloor, LEVELS, LIGHT, MAX_ROUNDS, REVEAL_MS, ROWS, sardines, SEEK_MS, STEP_MS, stepsFrom, TURN, vault, type Dir, type HouseId, type Lit, type Spot } from './logic';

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

/** The hider walks to a tile `steps` away from the lamp, then the lights come on. */
function hide(g: Game, steps = 6): Spot {
  const grid = g.tv().grid;
  const home = g.tv().home;
  const far = grid
    .flatMap((row, y) => [...row].map((_, x) => ({ x, y })))
    .filter(({ x, y }) => isFloor(grid, x, y))
    .find((spot) => route(grid, home, spot).length === steps)!;
  walk(g, hider(g), route(grid, at(g, hider(g)), far));
  g.advance(g.tv().endsAt - g.now() + STEP_MS);
  expect(g.tv().phase).toBe('seek');
  return far;
}
/** The fewest steps any house puts between the lamp and where the hider starts. */
const MIN_AWAY = 8;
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

  it('starts the hider in the room farthest from the lamp, so one who never moves still takes a search to find', () => {
    for (const { id } of LEVELS) {
      for (let seed = 1; seed <= 40; seed++) {
        playGame(
          sardines,
          4,
          (g) => {
            const { grid, home } = g.tv();
            for (const i of seekers(g)) expect(at(g, i)).toEqual(home);
            const spot = { x: lit(g, hider(g))!.spot.x, y: lit(g, hider(g))!.spot.y };
            const away = stepsFrom(grid, home);
            // No tile the rooms are joined from is farther, and no house is so small that the search is a step or two.
            expect(away.get(`${spot.x},${spot.y}`)).toBeGreaterThanOrEqual(MIN_AWAY);
            g.advance(g.tv().endsAt - g.now() + STEP_MS * 2);
            expect(g.tv().phase).toBe('seek');
            expect(g.tv().found).toEqual([]);
            expect(lit(g, hider(g))!.spot).toMatchObject(spot);
          },
          { seed, level: id },
        );
      }
    }
  });

  it('has everyone find, for the same points, a hider who is at the lamp when the time is up', () => {
    playGame(sardines, 4, (g) => {
      const who = g.tv().hider;
      const [a] = seekers(g);
      find(g, hider(g), g.tv().home);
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

  /** Runs the round out with nobody moving, into the next one or the results. */
  const nextRound = (g: Game) => {
    const { round } = g.tv();
    while (!g.scores && g.tv().round === round) g.advance(STEP_MS);
  };

  it('puts off the hiding turn of a player whose phone is away, and gives it back once the phone is', () => {
    for (let seed = 1; seed <= 6; seed++) {
      for (let dropped = 0; dropped < 4; dropped++) {
        playGame(sardines, 4, (g) => {
          if (dropped === hider(g)) return;
          const id = g.players[dropped]!.id;
          g.connection(dropped, false);
          const hiders = [g.tv().hider];
          nextRound(g);
          expect(g.tv().hider).not.toBe(id);
          hiders.push(g.tv().hider);
          g.connection(dropped, true);
          for (nextRound(g); !g.scores; nextRound(g)) hiders.push(g.tv().hider);
          // Everyone hid once, the player whose phone was away in one of the last two rounds.
          expect(new Set(hiders).size).toBe(4);
          expect(hiders.indexOf(id)).toBeGreaterThanOrEqual(2);
        }, { seed });
      }
    }
  });

  it('has a player whose phone stays away hide last, so the rounds the TV counts are all played', () => {
    for (let seed = 1; seed <= 6; seed++) {
      for (let dropped = 0; dropped < 4; dropped++) {
        playGame(sardines, 4, (g) => {
          if (dropped === hider(g)) return;
          g.connection(dropped, false);
          const hiders = [g.tv().hider];
          for (nextRound(g); !g.scores; nextRound(g)) {
            expect(g.tv().rounds).toBe(4);
            hiders.push(g.tv().hider);
          }
          expect(new Set(hiders).size).toBe(4);
          expect(hiders[3]).toBe(g.players[dropped]!.id);
        }, { seed });
      }
    }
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
          // Nobody moves, so every round runs out its time.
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

describe('the houses', () => {
  const SEEDS = [1, 2, 3, 4, 5, 6];
  const seeded = (seed: number) => {
    let n = seed * 7919;
    return () => (n = (n * 1103515245 + 12345) % 2147483648) / 2147483648;
  };
  const floor = (grid: string[]) => grid.join('').split('#').length - 1;
  /**
   * Three players who always swipe the same way: the hider right, the seekers round the compass. What the TV showed all
   * game, as a checksum, and the scores.
   */
  const print = (house: HouseId | undefined, seed: number) => {
    const seen: string[] = [];
    const game = playGame(
      sardines,
      3,
      (g) => {
        while (!g.scores) {
          const tv = g.tv();
          const swipe = (i: number, value: Dir) => g.input(i, { control: 'walk', value, at: g.now() });
          if (tv.phase === 'hide') swipe(hider(g), 'right');
          if (tv.phase === 'seek') for (const i of seekers(g)) swipe(i, (['right', 'down', 'left', 'up'] as const)[(Math.floor(g.now() / 3000) + i) % 4]!);
          seen.push(tv.grid.join('') + JSON.stringify([tv.home, tv.hider, tv.found, tv.pile, tv.lights]));
          g.advance(510);
        }
      },
      { seed, level: house },
    );
    let sum = 0;
    for (const ch of seen.join('|')) sum = (sum * 31 + ch.charCodeAt(0)) % 1000003;
    return [sum, ...Object.values(game.scores!)];
  };

  it('are the Cottage, the Mansion and the Blackout, in that order', () => {
    expect(sardines.levels).toEqual([
      { id: 'cottage', name: 'Cottage' },
      { id: 'mansion', name: 'Mansion' },
      { id: 'blackout', name: 'Blackout' },
    ]);
    expect(LEVELS.map((l) => l.is)).toEqual(Object.keys(HOUSES));
  });

  it('keep the Cottage as the game was, also when no house, or one that is not known, was picked', () => {
    // Recorded when hiders began to start in the room farthest from the lamp; the vaults are those from before there were houses.
    const before = [[101214, 4, 4, 4], [678936, 4, 6, 2], [647206, 4, 4, 4], [814103, 4, 4, 4], [588727, 2, 4, 6], [885478, 4, 4, 4]];
    for (const house of [undefined, 'cottage', 'nowhere' as HouseId] as const) expect(SEEDS.map((seed) => print(house, seed))).toEqual(before);
    expect(HOUSES.cottage.light).toBe(LIGHT);
    for (const seed of SEEDS) expect(vault(seeded(seed), HOUSES.cottage)).toEqual(vault(seeded(seed)));
  });

  it('build the Mansion with twelve rooms, twice the floor, walled all round and all of it reachable', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { grid, rooms } = vault(seeded(seed), HOUSES.mansion);
      expect(rooms).toHaveLength(12);
      expect(grid).toHaveLength(ROWS + 5);
      expect(grid.every((row) => row.length === COLS + 6)).toBe(true);
      expect(grid[0]).not.toContain('#');
      expect(grid.at(-1)).not.toContain('#');
      expect(grid.every((row) => row[0] === '.' && row.at(-1) === '.')).toBe(true);
      // `route` throws for a tile it cannot get to.
      grid.forEach((row, y) => [...row].forEach((tile, x) => tile === '#' && route(grid, rooms[0]!, { x, y })));
      expect(floor(grid)).toBeGreaterThan(floor(vault(seeded(seed)).grid) * 1.8);
      // Each room keeps to its own part of the house, so they read as rooms.
      rooms.forEach((room, i) => {
        const [gx, gy] = HOUSES.mansion.rooms[i]!;
        expect(Math.floor((room.x - 1) / 6)).toBe(gx);
        expect(Math.floor((room.y - 1) / 5)).toBe(gy);
      });
    }
  });

  it('can be searched in time: corner to corner of the Mansion is a walk well inside the seek', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { grid, rooms } = vault(seeded(seed), HOUSES.mansion);
      // Corners are the far ends of a house, so the walks between them are its longest.
      const ends = [rooms[0]!, rooms[3]!, rooms[5]!, rooms[10]!];
      for (const from of ends) for (const to of ends) expect(route(grid, from, to).length * STEP_MS).toBeLessThan(SEEK_MS / 4);
    }
  });

  it('plays the Mansion on its bigger map, with the same flashlight, to the same scoring', () => {
    playGame(
      sardines,
      3,
      (g) => {
        expect(g.tv().house).toBe('mansion');
        expect(g.tv().grid).toHaveLength(ROWS + 5);
        const spot = hide(g, 12);
        const [first, second] = seekers(g);
        // Two tiles away the light is not on it yet; one away it is, as in the Cottage.
        const path = route(g.tv().grid, at(g, first!), spot);
        walk(g, first!, path.slice(0, -3));
        expect(g.tv().pile).toBeNull();
        walk(g, first!, path.slice(-3, -1));
        expect(g.tv().pile).toEqual(spot);
        find(g, first!, spot);
        find(g, second!, spot);
        expect(g.tv().phase).toBe('reveal');
        expect(g.tv().gained).toMatchObject({ [g.players[first!]!.id]: 2, [g.players[second!]!.id]: 1, [g.tv().hider]: 0 });
        expect(lit(g, first!)!.house).toBe('mansion');
      },
      { level: 'mansion' },
    );
  });

  it('shows the hiding spot in the Blackout only from the tile beside it, on the Cottage\'s own map', () => {
    expect(HOUSES.blackout.light).toBeLessThan(LIGHT);
    for (const seed of SEEDS) expect(vault(seeded(seed), HOUSES.blackout)).toEqual(vault(seeded(seed)));
    const seenFrom = (house: HouseId) => {
      const seen: number[] = [];
      playGame(
        sardines,
        3,
        (g) => {
          const spot = hide(g, 8);
          const [first] = seekers(g);
          const tiles = g.tv().grid.flatMap((row, y) => [...row].flatMap((tile, x) => (tile === '#' ? [{ x, y }] : [])));
          // Everywhere the first seeker can stand, nearest the lamp first, so each walk is short.
          for (const tile of tiles.filter((tile) => tile.x !== spot.x || tile.y !== spot.y)) {
            if (Math.hypot(tile.x - spot.x, tile.y - spot.y) > 3) continue;
            const path = route(g.tv().grid, at(g, first!), tile);
            // Never over the spot itself: that would squeeze them in.
            let [x, y] = [at(g, first!).x, at(g, first!).y];
            const over = path.some((dir) => ((x += STEPS[dir][0]), (y += STEPS[dir][1]), x === spot.x && y === spot.y));
            if (over) continue;
            walk(g, first!, path);
            if (g.tv().pile) seen.push(Math.hypot(tile.x - spot.x, tile.y - spot.y));
          }
        },
        { level: house },
      );
      return seen;
    };
    const [cottage, blackout] = [seenFrom('cottage'), seenFrom('blackout')];
    expect(Math.max(...cottage)).toBeGreaterThan(1.4);
    expect(blackout.length).toBeGreaterThan(0);
    expect(Math.max(...blackout)).toBe(1);
    expect(blackout.length).toBeLessThan(cottage.length);
  });

  it('tell the phones the same thing in every house', () => {
    const pads = LEVELS.map(({ id }) => {
      const seen: unknown[] = [];
      playGame(
        sardines,
        3,
        (g) => {
          // The hider first: who hides is drawn anew for each house.
          const pads = () => [hider(g), ...seekers(g)].map((i) => ({ ...g.pad(i), scene: undefined }));
          seen.push(pads());
          hide(g, 6);
          seen.push(pads());
        },
        { level: id },
      );
      return seen;
    });
    expect(pads[1]).toEqual(pads[0]);
    expect(pads[2]).toEqual(pads[0]);
  });
});
