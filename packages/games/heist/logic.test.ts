import { describe, expect, it } from 'vitest';
import { AWAY_MS, type ControlInput, type PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import {
  BRIEF_MS, ESCAPE_POINTS, GEM_POINTS, JAM_COOLDOWN_MS, JAM_MS, RECAP_MS, LEVELS, ROUNDS, ROUND_MS, STRIKES, VAULTS,
  cell, find, heist, routeOf, sightOf, walk, xy, type Dir, type GuardMap,
} from './logic';

type Game = Played<ControlInput, ReturnType<typeof heist.tvView>, PhoneView>;

/** To the first moment of play. */
const begin = (g: Game) => g.advance(BRIEF_MS + 20);
const act = (g: Game, player: number, to: Dir | 'jam' | 'again') =>
  g.input(player, to === 'jam' || to === 'again' ? { control: to, value: true, at: g.now() } : { control: 'step', value: to, at: g.now() });
const thief = (g: Game, player: number) => g.tv().thieves[g.players[player]!.id]!;
const guards = (g: Game, player: number) => {
  const map = g.pad(player).scene as GuardMap | undefined;
  if (!map) throw new Error('not the lookout');
  return map.guards;
};
const dirTo = (from: number, to: number): Dir => {
  const [[x, y], [nx, ny]] = [xy(from), xy(to)];
  return nx > x ? 'right' : nx < x ? 'left' : ny > y ? 'down' : 'up';
};
/** Steps a thief along the shortest way to a cell, with no time passing, so no guard moves. */
const sneak = (g: Game, player: number, to: number) => {
  const caught = thief(g, player).caught;
  for (const next of walk(g.tv().plan, thief(g, player).at, to)) {
    if (thief(g, player).caught > caught) return;
    act(g, player, dirTo(thief(g, player).at, next));
  }
};
/** Freezes the guards and walks every gem and then the way out before they wake. */
const cleanOut = (g: Game, lookout: number, crew: number[]) => {
  act(g, lookout, 'jam');
  for (const gem of [...g.tv().gems]) sneak(g, crew[0]!, gem);
  for (const player of crew) sneak(g, player, find(g.tv().plan, 'X')[0]!);
};

describe('the vaults', () => {
  const everyVault = LEVELS.flatMap(({ name, is }) => is.vaults.map((vault, i) => ({ name, i, vault, guards: is.guards + i })));

  it.each(everyVault)('$name vault $i is a closed room where every gem, the way out and every patrol can be reached', ({ vault, guards }) => {
    expect(vault.patrols.length).toBeGreaterThanOrEqual(guards);
    expect(vault.plan).toHaveLength(9);
    for (const row of vault.plan) expect(row).toHaveLength(17);
    const start = find(vault.plan, 'S')[0]!;
    for (const goal of [...find(vault.plan, '*'), ...find(vault.plan, 'X')]) expect(walk(vault.plan, start, goal).length).toBeGreaterThan(0);
    expect(find(vault.plan, '*')).toHaveLength(5);
    for (const corners of vault.patrols) {
      const route = routeOf(vault.plan, corners);
      route.forEach((at, k) => {
        const [x, y] = xy(at);
        const [px, py] = xy(route[(k + route.length - 1) % route.length]!);
        expect(Math.abs(x - px) + Math.abs(y - py)).toBe(1);
        expect(vault.plan[y]![x]).not.toBe('#');
      });
      // No patrol walks over the doorways, where thieves stand unseen.
      expect(route).not.toContain(start);
      expect(route).not.toContain(find(vault.plan, 'X')[0]);
    }
  });

  /**
   * A thief who takes no chances: two steps for each one a guard takes, never onto a guard, and never in a guard's
   * sight when the guards have moved. Returns the guard steps it needs to take every gem and leave, from the worst of
   * a few places the guards can start in.
   */
  const carefulRun = (vault: (typeof everyVault)[number]['vault'], count: number): number => {
    const routes = vault.patrols.slice(0, count).map((corners) => routeOf(vault.plan, corners));
    const [start, exit] = [find(vault.plan, 'S')[0]!, find(vault.plan, 'X')[0]!];
    const dirOf = (route: number[], k: number) => {
      const [[x, y], [px, py]] = [xy(route[k % route.length]!), xy(route[(k + route.length - 1) % route.length]!)];
      return x > px ? 'right' : x < px ? 'left' : y > py ? 'down' : 'up';
    };
    let worst = 0;
    for (let phase = 0; phase < 7; phase++) {
      const guardAt = (tick: number) => routes.map((route, i) => route[(tick + phase * (i + 3)) % route.length]!);
      const seenAt = (tick: number) => new Set(routes.flatMap((route, i) => sightOf(vault.plan, route[(tick + phase * (i + 3)) % route.length]!, dirOf(route, tick + phase * (i + 3)))));
      let [at, tick] = [start, 0];
      for (const goal of [...find(vault.plan, '*'), exit]) {
        // The soonest the thief can stand on `goal`, over every careful way there.
        let here = new Set([at]);
        while (!here.has(goal)) {
          if (++tick > 400) throw new Error('no careful way');
          const blocked = new Set(guardAt(tick - 1));
          const next = new Set(here);
          for (let step = 0; step < 2; step++) {
            for (const from of [...next]) {
              const [x, y] = xy(from);
              for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
                const to = cell(x + dx, y + dy);
                if (vault.plan[y + dy]![x + dx] !== '#' && !blocked.has(to)) next.add(to);
              }
            }
          }
          const seen = seenAt(tick);
          const now = new Set(guardAt(tick));
          here = new Set([...next].filter((c) => c === start || c === exit || (!seen.has(c) && !now.has(c))));
        }
        at = goal;
      }
      worst = Math.max(worst, tick);
    }
    return worst;
  };

  it.each(everyVault)('$name vault $i can be cleaned out in good time by a thief who is never seen', ({ vault, guards }) => {
    // With half the clock to spare for a crew that talks before it walks.
    const ms = carefulRun(vault, guards) * vault.tickMs;
    expect(ms).toBeLessThan(ROUND_MS / 2);
  });

  it('a guard sees its own cell and two ahead, never through a wall', () => {
    const plan = VAULTS[0]!.plan;
    expect(sightOf(plan, cell(5, 1), 'right')).toEqual([cell(5, 1), cell(6, 1), cell(7, 1)]);
    expect(sightOf(plan, cell(5, 1), 'left')).toEqual([cell(5, 1)]);
  });
});

describe('heist', () => {
  it('nobody is sent both the guards and the thieves', () => {
    playGame(heist, 3, (g) => {
      begin(g);
      g.advance(5_000);
      const lookout = g.pad(0);
      expect(lookout.seat).toBe('lookout');
      expect(guards(g, 0)).toHaveLength(2);
      expect(JSON.stringify(lookout)).not.toContain('thieves');
      for (const player of [1, 2]) {
        const pad = g.pad(player);
        expect(pad.seat).toBe('thief');
        expect(pad.scene).toBeUndefined();
      }
      // The TV has the thieves and no guard until one notices somebody.
      expect(Object.keys(g.tv().thieves)).toEqual(['p2', 'p3']);
      expect(g.tv().guards).toEqual([]);
    });
  });

  it('thieves step on swipes, stop at walls and stand still before the vault opens', () => {
    playGame(heist, 2, (g) => {
      const start = thief(g, 1).at;
      act(g, 1, 'right');
      expect(thief(g, 1).at).toBe(start);
      begin(g);
      act(g, 1, 'up');
      expect(thief(g, 1).at).toBe(start);
      act(g, 1, 'right');
      expect(xy(thief(g, 1).at)).toEqual([2, 1]);
      // A tap goes the same way again.
      act(g, 1, 'again');
      expect(xy(thief(g, 1).at)).toEqual([3, 1]);
      // The lookout has no thief to move.
      act(g, 0, 'right');
      expect(Object.keys(g.tv().thieves)).toEqual(['p2']);
    });
  });

  it('a guard that sees a thief warns first and catches on its next step', () => {
    playGame(heist, 2, (g) => {
      begin(g);
      const tick = g.tv().tickMs;
      // The second guard walks a loop; wait until its next three steps run in one straight line.
      const guard = () => guards(g, 0)[1]!;
      const route = guard().route;
      const ahead = (k: number) => route[(route.indexOf(guard().at) + k) % route.length]!;
      const straight = () => [1, 2, 3].every((k) => ahead(k) - ahead(k - 1) === ahead(1) - ahead(0));
      while (!straight()) g.advance(tick);
      const target = ahead(3);
      act(g, 0, 'jam');
      sneak(g, 1, target);
      g.advance(JAM_MS);
      expect(thief(g, 1).spotted).toBe(false);
      g.advance(tick);
      expect(thief(g, 1).spotted).toBe(true);
      expect(g.pad(1)).toMatchObject({ big: 'Spotted!', buzz: true });
      // The guard that noticed is lit on the TV.
      expect(g.tv().guards).toHaveLength(1);
      g.advance(tick);
      expect(thief(g, 1)).toMatchObject({ at: find(g.tv().plan, 'S')[0], spotted: false, caught: 1 });
      expect(g.tv().strikes).toBe(1);
    });
  });

  it('a guard that steps onto a thief catches them, even when another guard is looking at the same spot', () => {
    // In the casino's first vault a patrol walks through cells another one watches.
    // The phone is sent the guards as they stood at the last thing that happened, so a thief bumps the wall by the stairs first.
    const posts = (g: Game) => {
      act(g, 1, 'left');
      return guards(g, 0);
    };
    const crossing = (g: Game) => {
      const [watcher, ...others] = posts(g);
      return others.map(({ at }) => at).find((at) => at !== watcher!.at && watcher!.sight.includes(at));
    };
    let ticks = 0;
    let at = 0;
    playGame(heist, 2, (g) => {
      begin(g);
      for (; crossing(g) === undefined; ticks++) g.advance(g.tv().tickMs);
      at = crossing(g)!;
    }, { level: 'casino' });
    playGame(heist, 2, (g) => {
      begin(g);
      for (let i = 0; i < ticks - 1; i++) g.advance(g.tv().tickMs);
      expect(posts(g).map((guard) => guard.at)).not.toContain(at);
      // The guards stand still while the thief gets there, then take the step that puts one of them on it.
      act(g, 0, 'jam');
      sneak(g, 1, at);
      expect(thief(g, 1)).toMatchObject({ at, caught: 0, spotted: false });
      const start = find(g.tv().plan, 'S')[0];
      while (thief(g, 1).at === at && !thief(g, 1).spotted) g.advance(20);
      expect(thief(g, 1)).toMatchObject({ at: start, spotted: false, caught: 1 });
      expect(g.tv().strikes).toBe(1);
    }, { level: 'casino' });
  });

  it('stepping out of sight after the warning gets away with it', () => {
    playGame(heist, 2, (g) => {
      begin(g);
      const tick = g.tv().tickMs;
      // Vault one's first guard walks the top corridor; (8, 2) is a nook just off it.
      act(g, 0, 'jam');
      sneak(g, 1, cell(8, 1));
      g.advance(JAM_MS);
      for (let i = 0; i < 40 && !thief(g, 1).spotted && !thief(g, 1).caught; i++) g.advance(tick);
      expect(thief(g, 1)).toMatchObject({ spotted: true, caught: 0 });
      act(g, 1, 'down');
      // The warning ends with the step, so walking back into view is warned afresh rather than caught.
      expect(thief(g, 1)).toMatchObject({ at: cell(8, 2), spotted: false, caught: 0 });
      g.advance(tick);
      expect(thief(g, 1)).toMatchObject({ at: cell(8, 2), spotted: false, caught: 0 });
      expect(g.tv().strikes).toBe(0);
    });
  });

  it('the jammer freezes and blinds the guards, then has to recharge', () => {
    playGame(heist, 2, (g) => {
      begin(g);
      g.advance(2_000);
      const before = guards(g, 0).map((x) => x.at);
      act(g, 1, 'jam');
      g.advance(g.tv().tickMs);
      expect(guards(g, 0).map((x) => x.at)).not.toEqual(before);
      const frozen = guards(g, 0).map((x) => x.at);
      act(g, 0, 'jam');
      g.advance(JAM_MS - 1);
      expect(guards(g, 0).map((x) => x.at)).toEqual(frozen);
      // A thief walks straight through a jammed guard.
      sneak(g, 1, frozen[0]!);
      expect(thief(g, 1).caught).toBe(0);
      const until = g.tv().jamUntil;
      g.advance(1_000);
      act(g, 0, 'jam');
      expect(g.tv().jamUntil).toBe(until);
      g.advance(JAM_COOLDOWN_MS);
      act(g, 0, 'jam');
      expect(g.tv().jamUntil).toBeGreaterThan(until);
    });
  });

  it('gems score, the portal opens with the last one, and everyone out ends the round', () => {
    playGame(heist, 3, (g) => {
      begin(g);
      const gems = g.tv().gems.length;
      expect(gems).toBe(4);
      act(g, 0, 'jam');
      sneak(g, 1, find(g.tv().plan, 'X')[0]!);
      // The portal is shut while gems are left.
      expect(thief(g, 1).out).toBe(false);
      for (const gem of [...g.tv().gems]) sneak(g, 1, gem);
      expect(g.tv().loot).toBe(gems * GEM_POINTS);
      expect(g.pad(2)).toMatchObject({ big: 'Run!' });
      sneak(g, 1, find(g.tv().plan, 'X')[0]!);
      expect(thief(g, 1).out).toBe(true);
      expect(g.tv().phase).toBe('play');
      sneak(g, 2, find(g.tv().plan, 'X')[0]!);
      expect(g.tv()).toMatchObject({ phase: 'recap', outcome: 'clean', loot: gems * GEM_POINTS + 2 * ESCAPE_POINTS });
      // The recap shows every guard and its route.
      expect(g.tv().guards).toHaveLength(2);
      expect(g.tv().guards[0]!.route.length).toBeGreaterThan(0);
    });
  });

  it('three alarms bust the round', () => {
    playGame(heist, 2, (g) => {
      begin(g);
      for (let i = 0; i < STRIKES; i++) {
        // Walk into a guard.
        const guard = guards(g, 0)[0]!;
        sneak(g, 1, guard.at);
        expect(g.tv().strikes).toBe(i + 1);
      }
      expect(g.tv()).toMatchObject({ phase: 'recap', outcome: 'busted' });
    });
  });

  it('the lookout passes on each round and the crew shares one score after three', () => {
    const g = playGame(heist, 3, (g) => {
      for (let round = 0; round < ROUNDS; round++) {
        expect(g.tv()).toMatchObject({ round, phase: 'brief', lookout: g.players[round]!.id });
        expect(g.tv().guards).toEqual([]);
        begin(g);
        cleanOut(g, round, [0, 1, 2].filter((p) => p !== round));
        expect(g.tv().outcome).toBe('clean');
        // The engine sees that the round is over as it next moves the world.
        g.advance(RECAP_MS + 100);
      }
    });
    const total = ROUNDS * (4 * GEM_POINTS + 2 * ESCAPE_POINTS);
    expect(g.scores).toEqual({ p1: total, p2: total, p3: total });
  });

  it('a thief already on the way out leaves when someone else takes the last gem', () => {
    playGame(heist, 3, (g) => {
      begin(g);
      act(g, 0, 'jam');
      const gems = [...g.tv().gems];
      for (const gem of gems.slice(0, -1)) sneak(g, 1, gem);
      sneak(g, 2, find(g.tv().plan, 'X')[0]!);
      expect(thief(g, 2).out).toBe(false);
      const loot = g.tv().loot;
      sneak(g, 1, gems.at(-1)!);
      expect(thief(g, 2).out).toBe(true);
      expect(g.tv().loot).toBe(loot + GEM_POINTS + ESCAPE_POINTS);
    });
  });

  it('the portal still opens for a waiting thief when the last gem is taken in a guard\'s face', () => {
    playGame(heist, 4, (g) => {
      begin(g);
      // Vault one's first guard walks over the gem at (8, 1).
      const last = cell(8, 1);
      act(g, 0, 'jam');
      for (const gem of g.tv().gems.filter((gem) => gem !== last)) sneak(g, 1, gem);
      sneak(g, 2, find(g.tv().plan, 'X')[0]!);
      sneak(g, 1, find(g.tv().plan, 'S')[0]!);
      g.advance(JAM_MS);
      const guard = () => guards(g, 0)[0]!;
      for (let i = 0; i < 60 && !(guard().at === last && guard().dir === 'right'); i++) g.advance(g.tv().tickMs);
      expect(guard()).toMatchObject({ at: last, dir: 'right' });
      // Coming up behind the guard is unseen until the thief walks into it.
      sneak(g, 1, cell(7, 1));
      expect(thief(g, 1).caught).toBe(0);
      const loot = g.tv().loot;
      act(g, 1, 'right');
      expect(thief(g, 1).caught).toBe(1);
      expect(thief(g, 2).out).toBe(true);
      expect(g.tv().loot).toBe(loot + GEM_POINTS + ESCAPE_POINTS);
    });
  });

  it('a seat that leaves does not cost the next player their turn as lookout', () => {
    playGame(heist, 4, (g) => {
      begin(g);
      g.advance(ROUND_MS + RECAP_MS);
      expect(g.tv().lookout).toBe('p2');
      g.leave(0);
      expect(g.tv().lookout).toBe('p2');
      begin(g);
      g.advance(ROUND_MS + RECAP_MS);
      expect(g.tv().lookout).toBe('p3');
    });
  });

  it('a round nobody finishes runs out of time', () => {
    playGame(heist, 2, (g) => {
      begin(g);
      g.advance(ROUND_MS);
      expect(g.tv()).toMatchObject({ phase: 'recap', outcome: 'time' });
    });
  });

  it('when the lookout leaves the next player takes over, and one player alone ends the game', () => {
    const g = playGame(heist, 3, (g) => {
      begin(g);
      g.leave(0);
      expect(g.tv().lookout).toBe('p2');
      expect(g.pad(1).seat).toBe('lookout');
      expect(Object.keys(g.tv().thieves)).toEqual(['p3']);
      g.leave(2);
      expect(g.tv()).toMatchObject({ phase: 'recap', outcome: 'left' });
      g.advance(RECAP_MS);
    });
    expect(g.scores).toEqual({ p2: 0 });
  });

describe('a lookout whose phone is gone', () => {
  const seats = (g: Game) => g.players.map((_, i) => g.pad(i).seat);

  it('hands the guards to the next player once the phone has been gone a while, and sneaks as a thief when it is back', () => {
    playGame(heist, 3, (g) => {
      begin(g);
      g.connection(0, false);
      // A phone that blinks out keeps the guards.
      g.advance(AWAY_MS - 200);
      expect(g.tv().lookout).toBe('p1');
      g.advance(400);
      expect(g.tv().lookout).toBe('p2');
      expect(seats(g)).toEqual(['thief', 'lookout', 'thief']);
      expect(guards(g, 1)).toHaveLength(LEVELS[0]!.is.guards);
      expect(Object.keys(g.tv().thieves)).toEqual(['p1', 'p3']);
      // The jammer is in the new lookout's hands.
      act(g, 1, 'jam');
      expect(g.pad(1).note).toBe('Guards jammed!');

      g.connection(0, true);
      g.advance(200);
      expect(seats(g)).toEqual(['thief', 'lookout', 'thief']);
      act(g, 0, 'down');
      expect(thief(g, 0).at).toBe(cell(1, 2));
    });
  });

  it('does not hold the getaway for the thief it left at the stairs', () => {
    playGame(heist, 3, (g) => {
      begin(g);
      g.connection(0, false);
      g.advance(AWAY_MS + 200);
      cleanOut(g, 1, [2]);
      expect(g.tv()).toMatchObject({ phase: 'recap', outcome: 'clean' });
    });
  });

  it('hands the guards to a thief who is out already, so the one still inside keeps sneaking', () => {
    playGame(heist, 3, (g) => {
      begin(g);
      cleanOut(g, 0, [2]);
      expect(thief(g, 2).out).toBe(true);
      g.connection(0, false);
      g.advance(AWAY_MS + 200);
      expect(g.tv().phase).toBe('play');
      expect(seats(g)).toEqual(['thief', 'thief', 'lookout']);
      act(g, 1, 'down');
      expect(thief(g, 1).at).toBe(cell(1, 2));
    });
  });

  it('gives the guards back when the one who took them is the only player here, so somebody can always sneak', () => {
    playGame(heist, 3, (g) => {
      begin(g);
      g.connection(0, false);
      g.advance(AWAY_MS + 200);
      expect(seats(g)).toEqual(['thief', 'lookout', 'thief']);
      g.connection(2, false);
      g.advance(AWAY_MS + 200);
      expect(seats(g)).toEqual(['thief', 'thief', 'lookout']);
      act(g, 1, 'down');
      expect(thief(g, 1).at).toBe(cell(1, 2));
      // A phone that is back finds a thief to sneak with, or the guards it was left.
      g.connection(2, true);
      g.advance(200);
      expect(seats(g)).toEqual(['thief', 'thief', 'lookout']);
      expect(guards(g, 2)).toHaveLength(LEVELS[0]!.is.guards);
    });
  });

  it('puts the guards down in a room of two when the thief is gone, so the lookout sneaks', () => {
    playGame(heist, 2, (g) => {
      begin(g);
      g.connection(1, false);
      g.advance(AWAY_MS + 200);
      expect(seats(g)).toEqual(['thief', 'lookout']);
      act(g, 0, 'down');
      expect(thief(g, 0).at).toBe(cell(1, 2));
    });
  });

  it('never has the guards when the phone was gone before the game began', () => {
    playGame(heist, 3, (g) => {
      begin(g);
      g.advance(200);
      expect(g.tv().lookout).toBe('p2');
      expect(seats(g)).toEqual(['thief', 'lookout', 'thief']);
    }, { offline: [0] });
  });

  it('is passed over when the next vault would make them the lookout', () => {
    playGame(heist, 4, (g) => {
      begin(g);
      g.connection(1, false);
      // The vault runs out of time, and the next one is briefed.
      g.advance(ROUND_MS + RECAP_MS);
      expect(g.tv()).toMatchObject({ round: 1, phase: 'brief', lookout: 'p3' });
      expect(seats(g)).toEqual(['thief', 'thief', 'lookout', 'thief']);
    });
  });

  it('passes over the phones that are gone too', () => {
    playGame(heist, 4, (g) => {
      begin(g);
      g.connection(0, false);
      g.connection(1, false);
      g.advance(AWAY_MS + 200);
      expect(seats(g)).toEqual(['thief', 'thief', 'lookout', 'thief']);
    });
  });

  it('keeps the guards when that would leave nobody to sneak', () => {
    playGame(heist, 2, (g) => {
      begin(g);
      g.connection(0, false);
      g.advance(AWAY_MS + 200);
      expect(seats(g)).toEqual(['lookout', 'thief']);
      act(g, 1, 'down');
      expect(thief(g, 1).at).toBe(cell(1, 2));
    });
    playGame(heist, 3, (g) => {
      begin(g);
      g.connection(0, false);
      g.connection(2, false);
      g.advance(AWAY_MS + 200);
      expect(seats(g)).toEqual(['lookout', 'thief', 'thief']);
    });
  });
});

describe('levels', () => {
  it('offers three buildings, the first being the game as it was', () => {
    expect(heist.levels).toEqual([
      { id: 'museum', name: 'Museum' },
      { id: 'bank', name: 'Bank' },
      { id: 'casino', name: 'Casino' },
    ]);
    expect(LEVELS[0]!.is).toMatchObject({ vaults: VAULTS, guards: 2 });
    // Where the guards stood and the gems lay three seconds in, before there were levels.
    for (const level of [undefined, 'museum']) {
      playGame(heist, 4, (g) => {
        g.advance(BRIEF_MS + 20 + 3_000);
        expect(g.tv()).toMatchObject({ look: 'museum', gems: [25, 32, 76, 120, 127], tickMs: 700 });
        expect(guards(g, 0).map(({ at }) => at)).toEqual([27, 89]);
      }, { level });
    }
  });

  it.each(LEVELS.map(({ id, is }) => ({ id, is })))('the $id has its own three vaults, a guard more and a quicker step in each', ({ id, is }) => {
    playGame(heist, 3, (g) => {
      for (const [round, vault] of is.vaults.entries()) {
        begin(g);
        const lookout = round % 3;
        expect(g.tv()).toMatchObject({ round, look: id, plan: vault.plan, tickMs: vault.tickMs });
        expect(g.pad(lookout).scene).toMatchObject({ look: id, plan: vault.plan });
        expect(guards(g, lookout)).toHaveLength(is.guards + round);
        if (round) expect(vault.tickMs).toBeLessThan(is.vaults[round - 1]!.tickMs);
        cleanOut(g, lookout, [0, 1, 2].filter((i) => i !== lookout));
        expect(g.tv().outcome).toBe('clean');
        g.advance(RECAP_MS + 100);
      }
    }, { level: id });
  });

  it('each building is harder than the one before it: more guards, walking faster, vault for vault', () => {
    for (const [i, { is }] of LEVELS.entries()) {
      if (!i) continue;
      const before = LEVELS[i - 1]!.is;
      expect(is.guards).toBe(before.guards + 1);
      is.vaults.forEach((vault, round) => expect(vault.tickMs).toBeLessThan(before.vaults[round]!.tickMs));
    }
  });
});
});
