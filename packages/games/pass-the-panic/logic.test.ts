import { describe, expect, it } from 'vitest';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { BOOM_MS, CATCH_MS, FLIGHT_MS, HOLD_MS, LAG_MS, WRAP_MS, fuseFor, neighbour, passThePanic, type Dir } from './logic';

type Game = Played<ControlInput, ReturnType<typeof passThePanic.tvView>, PhoneView>;

/** How often the engine moves the world on by itself. */
const TICK = 50;
/** To just after the first bomb goes live. */
const READY = 4_000 + TICK;
const play = (players: number, script: (g: Game) => void, seed = 1) => playGame(passThePanic, players, script, { seed });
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
});
