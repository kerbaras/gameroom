import { describe, expect, it } from 'vitest';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { APART_MS, BOOM_MS, CATCH_MS, FLIGHT_MS, HOLD_MS, LAG_MS, LEVELS, WRAP_MS, fuseFor, neighbour, passThePanic, type Dir } from './logic';

type Game = Played<ControlInput, ReturnType<typeof passThePanic.tvView>, PhoneView>;

/** How often the engine moves the world on by itself. */
const TICK = 50;
/** To just after the first bomb goes live. */
const READY = 4_000 + TICK;
const play = (players: number, script: (g: Game) => void, seed = 1, level?: string) => playGame(passThePanic, players, script, { seed, level });
const seatOf = (g: Game, id: string | null | undefined) => g.players.findIndex((p) => p.id === id);
const holder = (g: Game) => seatOf(g, g.tv().holder);
const act = (g: Game, player: number, what: Dir | 'shield', at = g.now()) =>
  g.input(player, what === 'shield' ? { control: 'shield', value: true, at } : { control: 'pass', value: what, at });
const shield = (g: Game, player: number) => g.tv().shields[g.players[player]!.id];
/** Lets the round run until the bomb goes off, nobody touching it. */
function untilBoom(g: Game) {
  for (let i = 0; i < 400 && g.tv().phase !== 'boom'; i++) g.advance(100);
  expect(g.tv().phase).toBe('boom');
}

describe('neighbour', () => {
  it('skips players who are out and goes around the ends', () => {
    const row = (seats: string, out = '') => Object.fromEntries([...seats].map((id) => [id, { out: out.includes(id) }]));
    expect(neighbour(row('abcd'), 'b', 'right')).toEqual({ id: 'c', wraps: false });
    expect(neighbour(row('abcd', 'c'), 'b', 'right')).toEqual({ id: 'd', wraps: false });
    expect(neighbour(row('abcd'), 'a', 'left')).toEqual({ id: 'd', wraps: true });
    expect(neighbour(row('abcd', 'da'), 'c', 'right')).toEqual({ id: 'b', wraps: true });
    expect(neighbour(row('a'), 'a', 'left')).toBeNull();
  });
});

describe('fuseFor', () => {
  const spread = (round: number) => {
    let seed = 7;
    const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const fuses = Array.from({ length: 300 }, () => fuseFor(round, rng));
    const ms = fuses.map((f) => f.ms);
    return { min: Math.min(...ms), max: Math.max(...ms), fuses };
  };

  it('is honest in round one: it hisses, then turns red, then blows', () => {
    for (const f of spread(1).fuses) {
      expect(f.hiss).toBeLessThan(f.red);
      expect(f.red).toBeLessThan(f.ms);
    }
  });

  it('gets less predictable every round', () => {
    const first = spread(1);
    const late = spread(5);
    expect(late.max - late.min).toBeGreaterThan(2 * (first.max - first.min));
    // Late bombs sometimes go off before they ever turn red.
    expect(late.fuses.some((f) => f.red >= f.ms)).toBe(true);
    expect(late.fuses.some((f) => f.red < f.ms * 0.5)).toBe(true);
  });
});

describe('Pass the Panic', () => {
  it('deals the bomb to someone and passes it the way the holder swipes', () => {
    play(4, (g) => {
      expect(g.tv().phase).toBe('ready');
      const first = holder(g);
      expect(first).toBeGreaterThanOrEqual(0);
      act(g, first, 'right');
      expect(holder(g)).toBe(first); // not started yet
      g.advance(READY + HOLD_MS);
      expect(g.pad(first).big).toBe('Pass it!');
      act(g, first, 'right');
      const to = (first + 1) % 4;
      expect(g.tv().flight).toMatchObject({ from: g.players[first]!.id, to: g.players[to]!.id });
      expect(g.pad(to).big).toBe('Incoming!');
      g.advance((first === 3 ? WRAP_MS : FLIGHT_MS) + TICK);
      expect(holder(g)).toBe(to);
      act(g, (to + 1) % 4, 'left'); // not theirs to pass
      expect(holder(g)).toBe(to);
    });
  });

  it('keeps a swipe made during the catch and sends it as soon as the hands are free', () => {
    play(3, (g) => {
      g.advance(READY);
      const first = holder(g);
      act(g, first, 'left');
      expect(g.pad(first).big).toBe('Passing…');
      act(g, first, 'right'); // the latest swipe wins
      expect(g.tv().flight).toBeNull();
      g.advance(HOLD_MS);
      expect(g.tv().flight?.to).toBe(g.players[(first + 1) % 3]!.id);
    });
  });

  it('a throw off the end of the row takes the long way round', () => {
    play(3, (g) => {
      g.advance(READY + HOLD_MS);
      // Walk the bomb to the leftmost player.
      while (holder(g) !== 0) {
        act(g, holder(g), 'left');
        g.advance(FLIGHT_MS + HOLD_MS);
      }
      act(g, 0, 'left');
      const flight = g.tv().flight!;
      expect(flight.to).toBe('p3');
      expect(flight.landAt - flight.startAt).toBe(WRAP_MS);
    });
  });

  it('a shield raised while the bomb is in the air sends it straight back, once per round', () => {
    play(3, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      const b = (a + 1) % 3;
      act(g, b, 'shield'); // nothing is coming: the shield is not spent
      expect(shield(g, b)).toBe(true);
      act(g, a, 'right');
      act(g, b, 'shield');
      expect(g.pad(b).big).toBe('Shield up!');
      expect(shield(g, b)).toBe(false);
      g.advance((a === 2 ? WRAP_MS : FLIGHT_MS) + TICK);
      expect(g.tv().flight).toMatchObject({ from: g.players[b]!.id, to: g.players[a]!.id, bounced: true });
      g.advance(FLIGHT_MS + HOLD_MS);
      expect(holder(g)).toBe(a);
      act(g, a, 'right');
      act(g, b, 'shield'); // already used
      g.advance(WRAP_MS + TICK);
      expect(holder(g)).toBe(b);
    });
  });

  it('a shield tapped just as the bomb is caught still counts', () => {
    play(3, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      const b = (a + 1) % 3;
      act(g, a, 'right');
      g.advance((a === 2 ? WRAP_MS : FLIGHT_MS) + CATCH_MS - 50);
      act(g, b, 'shield');
      expect(g.tv().flight).toMatchObject({ to: g.players[a]!.id, bounced: true });
      g.advance(FLIGHT_MS + TICK);
      expect(holder(g)).toBe(a);
      expect(shield(g, b)).toBe(false);
    });
    play(3, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      const b = (a + 1) % 3;
      act(g, a, 'right');
      g.advance((a === 2 ? WRAP_MS : FLIGHT_MS) + CATCH_MS + 50);
      act(g, b, 'shield'); // too late: it is a catch now
      expect(holder(g)).toBe(b);
      expect(shield(g, b)).toBe(true);
    });
  });

  it('blows up whoever holds it when the fuse runs out, and never tells the screens when that is', () => {
    play(4, (g) => {
      g.advance(READY);
      expect(JSON.stringify(g.tv())).not.toContain('blowAt');
      expect(JSON.stringify(g.pad(0))).not.toContain('blowAt');
      const victim = holder(g);
      untilBoom(g);
      expect(g.tv().boom).toBe(g.players[victim]!.id);
      expect(g.pad(victim)).toMatchObject({ big: 'Boom!', seat: 'out', buzz: true });
      g.advance(BOOM_MS + TICK);
      // Round two: the victim sits out, everyone else has a fresh shield.
      expect(g.tv()).toMatchObject({ phase: 'ready', round: 2 });
      expect(holder(g)).not.toBe(victim);
      expect(Object.keys(g.tv().shields)).toHaveLength(3);
    });
  });

  it('honours a pass made before the fuse ran out that arrives late over a slow link', () => {
    play(3, (g) => {
      g.advance(READY);
      const a = holder(g);
      for (let i = 0; i < 400 && !g.tv().swell; i++) g.advance(50);
      expect(g.tv()).toMatchObject({ swell: true, phase: 'play' });
      g.advance(LAG_MS - 100);
      act(g, a, 'right', g.now() - (LAG_MS - 50));
      const to = g.tv().flight!.to;
      expect(to).toBe(g.players[(a + 1) % 3]!.id);
      g.advance(WRAP_MS + TICK);
      expect(g.tv()).toMatchObject({ phase: 'boom', boom: to });
    });
  });

  it('ignores a pass made after the fuse ran out', () => {
    play(3, (g) => {
      g.advance(READY);
      const a = holder(g);
      for (let i = 0; i < 400 && !g.tv().swell; i++) g.advance(50);
      act(g, a, 'right');
      expect(g.tv().flight).toBeNull();
      g.advance(LAG_MS + TICK);
      expect(g.tv().boom).toBe(g.players[a]!.id);
    });
  });

  it('a swipe queued during a catch does not go once the fuse has run out', () => {
    let fuse = 0;
    play(3, (g) => {
      g.advance(READY);
      while (!g.tv().swell) g.advance(10);
      fuse = g.now();
    });
    play(3, (g) => {
      g.advance(READY);
      const a = holder(g);
      const b = (a + 1) % 3;
      const air = a === 2 ? WRAP_MS : FLIGHT_MS;
      // The catch ends 200 ms after the fuse does.
      g.advance(fuse - g.now() - (HOLD_MS - 200) - air);
      act(g, a, 'right');
      g.advance(air);
      expect(holder(g)).toBe(b);
      act(g, b, 'right');
      expect(g.pad(b).big).toBe('Passing…');
      g.advance(HOLD_MS);
      expect(g.tv()).toMatchObject({ swell: true, flight: null });
      g.advance(LAG_MS + TICK);
      expect(g.tv()).toMatchObject({ phase: 'boom', boom: g.players[b]!.id });
    });
  });

  it('a deflection tapped in the air still counts when it arrives just after a spent bomb lands', () => {
    play(3, (g) => {
      g.advance(READY);
      const a = holder(g);
      const b = (a + 1) % 3;
      for (let i = 0; i < 400 && !g.tv().swell; i++) g.advance(50);
      act(g, a, 'right', g.now() - 50);
      const air = g.tv().flight!.landAt - g.now();
      g.advance(air + 100);
      expect(g.tv().phase).toBe('play'); // waiting for a tap still on its way
      act(g, b, 'shield', g.now() - 150);
      expect(g.tv().flight).toMatchObject({ to: g.players[a]!.id, bounced: true });
      g.advance(FLIGHT_MS + LAG_MS + TICK);
      expect(g.tv().boom).toBe(g.players[a]!.id);
    });
    play(3, (g) => {
      g.advance(READY);
      const a = holder(g);
      const b = (a + 1) % 3;
      for (let i = 0; i < 400 && !g.tv().swell; i++) g.advance(50);
      act(g, a, 'right', g.now() - 50);
      g.advance(g.tv().flight!.landAt - g.now() + 100);
      act(g, b, 'shield'); // tapped after it landed: too late
      g.advance(LAG_MS + TICK);
      expect(g.tv().boom).toBe(g.players[b]!.id);
    });
  });

  it('keeps everyone\'s points when a player who blew up leaves the room', () => {
    const g = play(4, (g) => {
      untilBoom(g);
      const first = g.tv().boom!;
      g.advance(BOOM_MS + TICK);
      g.leave(seatOf(g, first));
      untilBoom(g);
      const second = g.tv().boom!;
      g.advance(BOOM_MS + TICK);
      untilBoom(g);
      const third = g.tv().boom!;
      g.advance(2 * BOOM_MS);
      expect(g.scores).toMatchObject({ [second]: 1, [third]: 2, [g.tv().winner!]: 3 });
    });
    expect(g.scores).not.toBeNull();
  });

  it('ranks a player who left with the points they had', () => {
    const g = play(3, (g) => {
      untilBoom(g);
      const first = g.tv().boom!;
      g.advance(BOOM_MS + TICK);
      const gone = g.players.find(({ id }) => id !== first)!.id;
      g.leave(seatOf(g, gone));
      g.advance(2 * BOOM_MS);
      expect(g.left).toEqual({ [gone]: 1 });
    });
    expect(g.scores).not.toBeNull();
  });

  it('ranks whoever stays above the last player to leave', () => {
    play(2, (g) => {
      g.advance(READY);
      g.leave(0);
      g.advance(BOOM_MS + TICK);
      expect({ ...g.left, ...g.scores }).toEqual({ p1: 0, p2: 1 });
    });
    for (const during of ['play', 'boom']) {
      play(3, (g) => {
        untilBoom(g);
        const first = g.tv().boom!;
        if (during === 'play') g.advance(BOOM_MS + READY);
        const [gone, stays] = g.players.map(({ id }) => id).filter((id) => id !== first);
        g.leave(seatOf(g, gone));
        g.advance(2 * BOOM_MS);
        expect({ ...g.left, ...g.scores }).toEqual({ [first]: 0, [gone!]: 1, [stays!]: 2 });
      });
    }
  });

  it('counts a player who left as outlasted by whoever blows up after them', () => {
    play(4, (g) => {
      g.advance(READY);
      const gone = g.players[0]!.id;
      g.leave(0);
      untilBoom(g);
      const second = g.tv().boom!;
      g.advance(BOOM_MS + TICK);
      untilBoom(g);
      const third = g.tv().boom!;
      const winner = g.players.find(({ id }) => ![gone, second, third].includes(id))!.id;
      g.advance(2 * BOOM_MS);
      expect({ ...g.left, ...g.scores }).toEqual({ [gone]: 0, [second]: 1, [third]: 2, [winner]: 3 });
    });
  });

  it('plays down to one survivor and scores a point per player outlasted', () => {
    const g = play(4, (g) => {
      const order: string[] = [];
      for (let round = 1; round <= 3; round++) {
        expect(g.tv().round).toBe(round);
        untilBoom(g);
        order.push(g.tv().boom!);
        g.advance(BOOM_MS + TICK);
      }
      expect(g.tv().phase).toBe('done');
      const winner = g.tv().winner!;
      expect(order).not.toContain(winner);
      expect(g.scores).toBeNull();
      g.advance(BOOM_MS + TICK);
      expect(g.scores).toEqual({ [order[0]!]: 0, [order[1]!]: 1, [order[2]!]: 2, [winner]: 3 });
    });
    expect(g.scores).not.toBeNull();
  });

  it('hands the bomb on when its holder leaves, and ends when one player is left', () => {
    play(3, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      g.leave(a);
      const next = holder(g);
      expect(next).toBe((a + 1) % 3);
      expect(g.tv().seats).toHaveLength(2);
      g.leave(next);
      expect(g.tv().phase).toBe('done');
      g.advance(BOOM_MS + TICK);
      expect(Object.keys(g.scores!)).toEqual([g.tv().winner]);
    });
  });

  it('catches a bomb thrown at a player who leaves while it is in the air', () => {
    play(4, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      act(g, a, 'right');
      const b = (a + 1) % 4;
      g.leave(b);
      expect(holder(g)).toBe((b + 1) % 4);
      expect(g.tv().flight).toBeNull();
    });
  });

  it('keeps a swipe made while the bomb is flying at the player, and sends it once their hands are free', () => {
    play(4, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      act(g, a, 'right');
      const b = (a + 1) % 4;
      const flight = g.tv().flight!;
      act(g, b, 'left');
      act(g, b, 'right'); // the latest swipe wins
      g.advance(flight.landAt - flight.startAt + TICK);
      expect(holder(g)).toBe(b);
      expect(g.pad(b).big).toBe('Passing…');
      g.advance(HOLD_MS);
      expect(g.tv().flight).toMatchObject({ from: g.players[b]!.id, to: g.players[(b + 1) % 4]!.id });
    });
  });

  it('a swipe made at a bomb in the air is forgotten when a shield turns the bomb around', () => {
    play(4, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      act(g, a, 'right');
      const b = (a + 1) % 4;
      act(g, b, 'right');
      act(g, b, 'shield');
      g.advance(WRAP_MS + FLIGHT_MS + TICK);
      expect(holder(g)).toBe(a);
      // The bomb comes round to them again later: the old swipe is not waiting for it.
      g.advance(HOLD_MS);
      act(g, a, 'right');
      g.advance(WRAP_MS + HOLD_MS + TICK);
      expect(holder(g)).toBe(b);
      expect(g.pad(b).big).toBe('Pass it!');
    });
  });

  it('with two players standing, left and right are the same short throw', () => {
    play(2, (g) => {
      g.advance(READY + HOLD_MS);
      const times: number[] = [];
      for (const dir of ['left', 'right', 'left', 'right'] as const) {
        act(g, holder(g), dir);
        const flight = g.tv().flight!;
        times.push(flight.landAt - flight.startAt);
        g.advance(FLIGHT_MS + HOLD_MS + TICK);
        expect(g.tv().flight).toBeNull();
      }
      expect(times).toEqual([FLIGHT_MS, FLIGHT_MS, FLIGHT_MS, FLIGHT_MS]);
    });
  });

  it('gives whoever takes over a leaver\'s bomb time to pass it on, however little fuse was left', () => {
    play(4, (g) => {
      g.advance(READY);
      const a = holder(g);
      // Nobody passes: the holder walks out just before the fuse runs out.
      for (let i = 0; i < 4_000 && !g.tv().swell; i++) g.advance(10);
      expect(g.tv().swell).toBe(true);
      g.leave(a);
      const heir = holder(g);
      expect(heir).toBeGreaterThanOrEqual(0);
      expect(g.tv().swell).toBe(false);
      g.advance(HOLD_MS + TICK);
      expect(holder(g)).toBe(heir);
      act(g, heir, 'right');
      expect(g.tv().flight?.from).toBe(g.players[heir]!.id);
    });
  });
});

/** When each bomb of a round goes live and off, with nobody touching them. */
function blasts(g: Game): number[] {
  const live = g.tv().startsAt;
  const at = new Set<number>();
  for (let i = 0; i < 900 && g.tv().phase !== 'boom'; i++) {
    g.advance(TICK);
    for (const bomb of [g.tv(), g.tv().second]) if (bomb?.boom) at.add(bomb.boomAt - live);
  }
  return [...at];
}
/** Everyone with a bomb in hand or coming at them, once for each bomb. */
const owners = (g: Game) =>
  [g.tv(), g.tv().second].flatMap((bomb) => (bomb && !bomb.boom ? (bomb.flight?.to ?? bomb.holder ?? []) : []));

describe('levels', () => {
  it('starts on Classic: one bomb on today\'s fuse, and a round saved before there were levels goes on as one', () => {
    expect(LEVELS.map(({ name }) => name)).toEqual(['Classic', 'Short Fuse', 'Double Trouble']);
    const run = (level?: string) => {
      const seen: unknown[] = [];
      play(5, (g) => { while (!g.scores) { g.advance(200); seen.push(g.tv()); } }, 3, level);
      return seen;
    };
    expect(run('classic')).toEqual(run());
    play(4, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      const saved = JSON.parse(JSON.stringify(g.save()), (key, value) => (key === 'pace' || key === 'sky' ? undefined : value));
      playGame(passThePanic, saved, (old) => {
        old.advance(TICK);
        expect(old.tv()).toMatchObject({ sky: 'dusk', second: null, holder: g.players[a]!.id });
        old.input(a, { control: 'pass', value: a === 3 ? 'left' : 'right', at: old.now() });
        const { startAt, landAt } = old.tv().flight!;
        expect(landAt - startAt).toBe(FLIGHT_MS);
      }, { startAt: g.now() });
    });
  });

  it.each(['short-fuse', 'double-trouble'])('%s keeps a swipe made while the bomb is flying at the player', (level) => {
    const { holdMs } = LEVELS.find(({ id }) => id === level)!.is.pace;
    // Five, so that Double Trouble has both bombs out and still free hands to throw at.
    play(5, (g) => {
      g.advance(READY + holdMs);
      const a = owners(g)[0]!;
      act(g, seatOf(g, a), 'right');
      const flight = [g.tv(), g.tv().second].find((bomb) => bomb?.flight?.from === a)!.flight!;
      const b = seatOf(g, flight.to);
      act(g, b, 'right');
      // A landing between two ticks is seen on the next one.
      g.advance(flight.landAt - flight.startAt + 2 * TICK);
      expect(g.pad(b).big).toBe('Passing…');
      g.advance(holdMs);
      expect([g.tv(), g.tv().second].some((bomb) => bomb?.flight?.from === flight.to)).toBe(true);
    }, 1, level);
  });

  it.each(['short-fuse', 'double-trouble'])('%s: with two players standing, left and right are the same short throw', (level) => {
    const { holdMs, flightMs } = LEVELS.find(({ id }) => id === level)!.is.pace;
    play(2, (g) => {
      g.advance(READY + holdMs);
      const times: number[] = [];
      for (const dir of ['left', 'right'] as const) {
        act(g, holder(g), dir);
        const flight = g.tv().flight!;
        times.push(flight.landAt - flight.startAt);
        g.advance(flightMs + holdMs + TICK);
        expect(g.tv().flight).toBeNull();
      }
      expect(times).toEqual([flightMs, flightMs]);
    }, 1, level);
  });

  it('a bomb saved in the air before swipes at it were kept lands and is held as before', () => {
    play(4, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      act(g, a, 'right');
      const { to, startAt, landAt } = g.tv().flight!;
      const saved = JSON.parse(JSON.stringify(g.save()), (key, value) => (key === 'early' ? undefined : value));
      expect(JSON.stringify(saved)).not.toContain('early');
      playGame(passThePanic, saved, (old) => {
        const b = seatOf(g, to);
        old.advance(landAt - startAt + TICK);
        expect(old.tv()).toMatchObject({ holder: to, flight: null });
        old.advance(HOLD_MS);
        expect(old.tv()).toMatchObject({ holder: to, flight: null });
        expect(old.pad(b).big).toBe('Pass it!');
        old.input(b, { control: 'pass', value: 'right', at: old.now() });
        expect(old.tv().flight?.from).toBe(to);
      }, { startAt: g.now() });
    });
  });

  it('Short Fuse blows in half the time, and frees the hands and throws faster', () => {
    for (let seed = 1; seed <= 20; seed++) {
      let classic: number[] = [];
      play(4, (g) => { classic = blasts(g); }, seed);
      play(4, (g) => {
        const [short] = blasts(g);
        expect(Math.abs(short! - LAG_MS - (classic[0]! - LAG_MS) / 2)).toBeLessThanOrEqual(10);
      }, seed, 'short-fuse');
    }
    play(4, (g) => {
      g.advance(READY + 500);
      const a = holder(g);
      act(g, a, a === 3 ? 'left' : 'right');
      const { startAt, landAt } = g.tv().flight!;
      expect(landAt - startAt).toBe(380);
    }, 1, 'short-fuse');
  });

  it('Double Trouble has two bombs apart in time, in the hands of two players, until two are left', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const g = play(5, (g) => {
        expect(new Set(owners(g)).size).toBe(2);
        const at = blasts(g);
        expect(at).toHaveLength(2);
        expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(APART_MS);
        expect(g.tv().out).toHaveLength(2);
        g.advance(BOOM_MS + TICK);
        expect(new Set(owners(g)).size).toBe(2);
        blasts(g);
        expect(g.tv().phase).not.toBe('done');
        g.advance(3 * BOOM_MS);
      }, seed, 'double-trouble');
      expect(Object.values(g.scores!).sort()).toEqual([0, 1, 2, 3, 4]);
    }
    play(2, (g) => {
      expect(g.tv().second).toBeNull();
      expect(blasts(g)[0]).toBeLessThan(8_000);
    }, 1, 'double-trouble');
  });

  it('Double Trouble throws past whoever has their hands full, and names on the phone who it goes to', () => {
    // Three in a row and two bombs: only one of them ever has free hands.
    for (let seed = 1; seed <= 10; seed++) {
      play(3, (g) => {
        g.advance(READY + HOLD_MS);
        const [a] = owners(g);
        const free = g.players.find(({ id }) => !owners(g).includes(id))!;
        expect(g.pad(seatOf(g, a)).note).toBe(`← ${free.name} · ${free.name} →`);
        act(g, seatOf(g, a), 'left');
        expect(owners(g)).toContain(free.id);
        expect(new Set(owners(g)).size).toBe(2);
      }, seed, 'double-trouble');
    }
  });

  it('Double Trouble: a bomb deflected at a thrower who has the other one by now goes to the next free hands', () => {
    play(3, (g) => {
      g.advance(READY + HOLD_MS);
      const [a, b] = owners(g) as [string, string];
      const c = g.players.find(({ id }) => id !== a && id !== b)!.id;
      act(g, seatOf(g, a), 'right'); // to C, the only one free
      act(g, seatOf(g, b), 'right'); // to A, now free
      act(g, seatOf(g, c), 'shield');
      expect(owners(g).sort()).toEqual([a, c].sort());
      g.advance(WRAP_MS + TICK);
      expect(owners(g).sort()).toEqual([a, b].sort());
      expect(shield(g, seatOf(g, c))).toBe(false);
    }, 1, 'double-trouble');
  });

  it('Double Trouble never gives one player two bombs, loses one or blows both at once, whatever people do and whoever leaves', () => {
    const apart: number[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      let r = seed * 48271;
      const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
      const g = play(3 + (seed % 6), (g) => {
        const gone = new Set<number>();
        for (let i = 0; i < 3_000 && !g.scores; i++) {
          g.advance(100);
          if (g.scores) break;
          const who = Math.floor(rnd() * g.players.length);
          if (gone.has(who)) continue;
          if (rnd() < 0.004) { gone.add(who); g.leave(who); }
          else if (rnd() < 0.7) act(g, who, rnd() < 0.6 ? (rnd() < 0.5 ? 'left' : 'right') : 'shield', g.now() - Math.floor(rnd() * LAG_MS));
          if (g.scores) continue;
          // However late the first goes off, thrown and deflected past its fuse, the second leaves the TV time for it.
          const { boom, boomAt, second } = g.tv();
          if (boom && second?.boom) apart.push(Math.abs(second.boomAt - boomAt));
          if (!['ready', 'play'].includes(g.tv().phase)) continue;
          const had = owners(g);
          const standing = g.tv().seats.length - g.tv().out.length;
          expect(new Set(had).size).toBe(had.length);
          expect(had.length).toBeGreaterThan(0);
          expect(had.length).toBeLessThan(standing);
          for (const id of had) expect(g.tv().out).not.toContain(id);
        }
      }, seed, 'double-trouble');
      expect(g.scores).not.toBeNull();
    }
    expect(apart.length).toBeGreaterThan(0);
    expect(Math.min(...apart)).toBeGreaterThanOrEqual(APART_MS);
  });
});

describe('a phone that is gone', () => {
  /** Longer than the engine waits for a phone before its game plays on without it. */
  const GONE = 3_000 + 4 * TICK;
  const id = (g: Game, player: number) => g.players[player]!.id;

  it('is thrown past once it has been gone a while, and thrown to again when it is back', () => {
    play(4, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      const b = (a + 1) % 4;
      g.connection(b, false);
      g.advance(GONE);
      act(g, a, 'right');
      const c = (a + 2) % 4;
      expect(g.tv().flight?.to).toBe(id(g, c));
      g.advance(WRAP_MS + HOLD_MS + TICK);
      g.connection(b, true);
      act(g, c, 'left');
      expect(g.tv().flight?.to).toBe(id(g, b));
      expect(g.tv().seats).toHaveLength(4);
    });
  });

  it('keeps the bomb through a short drop, and hands it to the next player once it has been gone a while', () => {
    play(4, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      g.connection(a, false);
      g.advance(1_500);
      expect(holder(g)).toBe(a);
      g.connection(a, true);
      g.advance(GONE);
      expect(holder(g)).toBe(a);
      g.connection(a, false);
      g.advance(GONE);
      const heir = (a + 1) % 4;
      expect(holder(g)).toBe(heir);
      expect(g.tv().flight).toBeNull();
      // Nobody else throws: the bomb goes off on the player who is here, and the one asleep stays in.
      untilBoom(g);
      expect(g.tv().out).toEqual([id(g, heir)]);
    });
  });

  it('gives whoever takes the bomb over time to pass it on, however little fuse was left', () => {
    let blowsAt = 0;
    play(4, (g) => {
      const from = g.now();
      untilBoom(g);
      blowsAt = g.tv().boomAt - from;
    });
    play(4, (g) => {
      const a = holder(g);
      // The game stops waiting for the holder's phone a moment before the fuse runs out.
      g.advance(blowsAt - GONE);
      g.connection(a, false);
      g.advance(GONE);
      const heir = holder(g);
      expect(heir).toBe((a + 1) % 4);
      expect(g.tv().swell).toBe(false);
      g.advance(HOLD_MS + TICK);
      act(g, heir, 'right');
      expect(g.tv().flight?.from).toBe(id(g, heir));
      expect(g.tv().out).toEqual([]);
    });
  });

  it('takes over a bomb in the air to a player whose phone is gone', () => {
    play(4, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      const b = (a + 1) % 4;
      g.connection(b, false);
      // The throw leaves just before the game stops waiting for them.
      g.advance(GONE - TICK - FLIGHT_MS);
      act(g, a, 'right');
      expect(g.tv().flight?.to).toBe(id(g, b));
      g.advance(WRAP_MS + 2 * TICK);
      expect(holder(g)).toBe((b + 1) % 4);
    });
  });

  it('deals the next round to someone who is here', () => {
    for (let seed = 1; seed <= 12; seed++) {
      play(4, (g) => {
        g.connection(0, false);
        untilBoom(g);
        expect(g.tv().out).not.toContain(id(g, 0));
        g.advance(BOOM_MS + TICK);
        expect(g.tv().phase).toBe('ready');
        expect(holder(g)).toBeGreaterThan(0);
      }, seed);
    }
  });

  it('never wins by being asleep: with one player left who is here, the bomb goes to them as before', () => {
    play(2, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      const b = 1 - a;
      g.connection(b, false);
      g.advance(GONE);
      expect(holder(g)).toBe(a);
      act(g, a, 'right');
      g.advance(FLIGHT_MS + TICK);
      expect(holder(g)).toBe(b);
      untilBoom(g);
      g.advance(BOOM_MS + TICK);
      expect(g.tv().winner).toBe(id(g, a));
    });
  });

  it('plays a whole game around it: the player asleep outlasts nobody who was here to the end', () => {
    const g = play(5, (g) => {
      g.connection(2, false);
      for (let i = 0; i < 4_000 && !g.scores; i++) g.advance(100);
    }, 2);
    // The three who went out first did so with player 3 asleep in the row; the last one here then beats them.
    expect(g.scores![id(g, 2)]).toBe(3);
    expect(Math.max(...Object.values(g.scores!))).toBe(4);
  });

  it('Double Trouble plays one bomb while only two players are here, and nobody asleep ends up with it', () => {
    for (let seed = 1; seed <= 10; seed++) {
      play(3, (g) => {
        const asleep = seatOf(g, owners(g)[0]);
        g.connection(asleep, false);
        g.advance(READY + GONE);
        expect(owners(g)).toHaveLength(1);
        expect(owners(g)).not.toContain(id(g, asleep));
        const a = seatOf(g, owners(g)[0]);
        g.advance(HOLD_MS);
        act(g, a, 'right');
        expect(g.tv().flight ?? g.tv().second?.flight).toMatchObject({ from: id(g, a), to: g.players.find((p) => p.id !== id(g, a) && p.id !== id(g, asleep))!.id });
      }, seed, 'double-trouble');
    }
  });

  it('holds whatever phones come and go: nobody asleep keeps a bomb, and no bomb is stuck', () => {
    for (let seed = 1; seed <= 40; seed++) {
      let r = seed * 48271;
      const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
      const g = play(3 + (seed % 6), (g) => {
        const off = new Map<number, number>();
        for (let i = 0; i < 3_000 && !g.scores; i++) {
          g.advance(100);
          if (g.scores) break;
          if (g.tv().phase === 'play') {
            const standing = g.tv().seats.filter((seat) => !g.tv().out.includes(seat));
            const asleep = standing.filter((seat) => g.now() - (off.get(seatOf(g, seat)) ?? Infinity) > GONE + 100);
            const had = owners(g);
            expect(new Set(had).size).toBe(had.length);
            expect(had.length).toBeGreaterThan(0);
            // With every phone gone it is the room that dropped, and the round waits for it.
            if (standing.length - asleep.length > 1 && off.size < g.players.length) {
              expect(had.length).toBeLessThan(standing.length - asleep.length);
              for (const seat of asleep) expect(had).not.toContain(seat);
            }
          }
          const who = Math.floor(rnd() * g.players.length);
          if (rnd() < 0.02) {
            if (off.delete(who)) g.connection(who, true);
            else { off.set(who, g.now()); g.connection(who, false); }
          } else if (!off.has(who) && rnd() < 0.7) act(g, who, rnd() < 0.6 ? (rnd() < 0.5 ? 'left' : 'right') : 'shield');
        }
      }, seed, seed % 2 ? 'double-trouble' : 'classic');
      expect(g.scores).not.toBeNull();
    }
  });

  it('a game saved before games were told whose phone is gone plays on', () => {
    play(4, (g) => {
      g.advance(READY + HOLD_MS);
      const a = holder(g);
      const saved = JSON.parse(JSON.stringify(g.save()));
      delete saved.state.world.away;
      delete saved.state.gone;
      playGame(passThePanic, saved, (old) => {
        expect(() => old.pad(a)).not.toThrow();
        old.advance(TICK);
        old.input(a, { control: 'pass', value: 'right', at: old.now() });
        expect(old.tv().flight?.to).toBe(old.players[(a + 1) % 4]!.id);
      }, { startAt: g.now() });
    });
  });
});
