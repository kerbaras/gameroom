import { z } from 'zod';
import { defineGame, type Ctx, type Player } from '../../engine/game-sdk';
import {
  CHECKPOINTS, CHECKPOINT_R, CRATES, CRATE_R, LANDING_Y, POND, RAMP, RESPAWN, START_X, Surface, TRAFFIC_COUNT, TRAFFIC_R, WORLD_H, WORLD_W,
  surfaceAt, trafficAt,
} from './track';

export const TICK_MS = 50;
export const LAPS = 3;
const READY_MS = 4_000;
const RACE_MS = 120_000;
/** Lets the TV show the last car over the line before the results. */
const OUTRO_MS = 2_500;
/** A control change may be dated this far back: the race is replayed from then, so a slow link does not steer late. */
export const REWIND_MS = 400;

const CAR_R = 2.3;
const TOP_SPEED = 34;
const GRASS_SPEED = 13;
const REVERSE_SPEED = 9;
const ACCEL = 20;
const BRAKE = 46;
const DRAG = 9;
const TURN = 2.5;
/** How fast the wheel follows the thumb, per second. */
const WHEEL_RATE = 7;
/** A driver on their own has no one on the pedals: the car holds this share of full throttle. */
const SOLO_THROTTLE = 0.82;
/** Slower than this, a crate stops the car and the ramp drops it in the lagoon. */
export const SMASH_SPEED = 19;
export const JUMP_SPEED = 21;
const CRATE_BACK_MS = 9_000;
const SPLASH_MS = 1_600;
const HIT_MS = 600;
const PLACE_POINTS = [100, 70, 50, 40];
const CHECKPOINT_POINTS = 4;
const STUNT_POINTS = 10;

type Pedal = -1 | 0 | 1;
/** One control over time, oldest first: it was `v` from `at` on. */
type Log = Array<{ at: number; v: number }>;

/** Everything about a car that the race changes, flat so a copy is a snapshot. */
interface Motion {
  x: number;
  y: number;
  /** Heading in radians; 0 points right, a quarter turn points down the screen. */
  a: number;
  /** Speed along the heading; negative in reverse. */
  v: number;
  wheel: number;
  /** In the air until then. */
  airUntil: number;
  /** In the lagoon until then. */
  wetUntil: number;
  /** When it last hit something, for the TV. */
  hitAt: number;
  lap: number;
  /** The checkpoint it is heading for. */
  next: number;
  passed: number;
  /** The seats swap every lap. */
  swapped: boolean;
  /** Controls set before this are forgotten: the crew just changed seats. */
  freshFrom: number;
  finishedAt: number;
  stunts: number;
}

interface Car {
  id: string;
  /** Who started at the wheel, then who started on the pedals; one name when someone drives alone. */
  crew: string[];
  steer: Log;
  pedal: Log;
  m: Motion;
}

interface State {
  startsAt: number;
  endsAt: number;
  /** The race has been worked out up to here. */
  simAt: number;
  cars: Car[];
  names: Record<string, string>;
  /** When each crate is back in one piece. */
  crates: number[];
  /** The race as it stood at the start of each recent tick, oldest first. */
  past: Array<{ at: number; cars: Motion[]; crates: number[] }>;
  over: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round = (v: number) => Math.round(v * 100) / 100;

const valueAt = (log: Log, at: number, freshFrom: number): number => {
  let v = 0;
  for (const entry of log) {
    if (entry.at > at) break;
    v = entry.at >= freshFrom ? entry.v : 0;
  }
  return v;
};

function record(log: Log, at: number, v: number): void {
  const after = log.findIndex((entry) => entry.at > at);
  log.splice(after < 0 ? log.length : after, 0, { at, v });
}

const wheelOf = (car: Car) => car.crew[car.crew.length === 2 && car.m.swapped ? 1 : 0]!;
const pedalsOf = (car: Car) => (car.crew.length === 2 ? car.crew[car.m.swapped ? 0 : 1]! : null);

/** Shoves a car out of a round obstacle; true when they were touching. */
function bump(m: Motion, x: number, y: number, reach: number): boolean {
  const [dx, dy] = [m.x - x, m.y - y];
  const d = Math.hypot(dx, dy);
  if (d >= reach) return false;
  const [nx, ny] = d > 0.001 ? [dx / d, dy / d] : [-Math.cos(m.a), -Math.sin(m.a)];
  m.x = x + nx * reach;
  m.y = y + ny * reach;
  return true;
}

/** Marks a crash for the TV; a car held against something crashes once, not every tick. */
function hit(m: Motion, at: number): void {
  if (at - m.hitAt >= HIT_MS) m.hitAt = at;
}

/** Moves one car through `dt` seconds ending at `at`. */
function drive(car: Car, at: number, dt: number, crates: number[], raceMs: number): void {
  const m = car.m;
  if (m.finishedAt) {
    // Over the line: it rolls to a stop on its own.
    m.v = Math.max(0, m.v - DRAG * 2 * dt);
    m.x += Math.cos(m.a) * m.v * dt;
    m.y += Math.sin(m.a) * m.v * dt;
    return;
  }
  if (m.wetUntil) {
    if (at < m.wetUntil) return;
    Object.assign(m, { wetUntil: 0, x: RESPAWN[0], y: RESPAWN[1], a: -Math.PI / 2, v: 0, wheel: 0 });
  }
  const flying = at < m.airUntil;
  if (!flying) {
    const pedal = car.crew.length === 2 ? valueAt(car.pedal, at, m.freshFrom) : SOLO_THROTTLE;
    const want = valueAt(car.steer, at, m.freshFrom);
    m.wheel += clamp(want - m.wheel, -WHEEL_RATE * dt, WHEEL_RATE * dt);
    const grass = surfaceAt(m.x, m.y) === Surface.Grass;
    const top = (grass ? GRASS_SPEED : TOP_SPEED) * (pedal > 0 ? pedal : 1);
    if (pedal > 0 && m.v < top) m.v = Math.min(top, m.v + ACCEL * dt);
    else if (pedal < 0) m.v = Math.max(-REVERSE_SPEED, m.v - (m.v > 0 ? BRAKE : ACCEL) * dt);
    else m.v -= Math.sign(m.v) * Math.min(Math.abs(m.v), (grass || m.v > top ? DRAG * 4 : DRAG) * dt);
    // The wheel only bites while the car rolls, and backwards it swings the other way.
    m.a += m.wheel * TURN * clamp(m.v / 9, -1, 1) * dt;
  }
  const fromY = m.y;
  m.x += Math.cos(m.a) * m.v * dt;
  m.y += Math.sin(m.a) * m.v * dt;
  if (flying) return;
  m.airUntil = 0;

  if (m.x < CAR_R || m.x > WORLD_W - CAR_R || m.y < CAR_R || m.y > WORLD_H - CAR_R) {
    m.x = clamp(m.x, CAR_R, WORLD_W - CAR_R);
    m.y = clamp(m.y, CAR_R, WORLD_H - CAR_R);
    m.v *= 0.6;
  }
  // The ramp throws a fast car clear over the lagoon.
  if (m.x > RAMP.x0 && m.x < RAMP.x1 && fromY >= RAMP.y0 && m.y < RAMP.y0 && -Math.sin(m.a) * m.v >= JUMP_SPEED) {
    m.airUntil = at + ((m.y - LANDING_Y) / (-Math.sin(m.a) * m.v)) * 1000;
    m.stunts++;
    return;
  }
  if (surfaceAt(m.x, m.y) === Surface.Pond) {
    Object.assign(m, { wetUntil: at + SPLASH_MS, v: 0, x: clamp(m.x, POND.x - POND.rx + 2, POND.x + POND.rx - 2) });
    return;
  }
  CRATES.forEach(([x, y], i) => {
    if (at < crates[i]! || Math.hypot(m.x - x, m.y - y) >= CAR_R + CRATE_R) return;
    if (Math.abs(m.v) >= SMASH_SPEED) {
      crates[i] = at + CRATE_BACK_MS;
      m.v *= 0.8;
      m.stunts++;
    } else {
      bump(m, x, y, CAR_R + CRATE_R);
      m.v *= -0.3;
    }
    hit(m, at);
  });
  for (let i = 0; i < TRAFFIC_COUNT; i++) {
    const t = trafficAt(i, raceMs);
    if (!bump(m, t.x, t.y, CAR_R + TRAFFIC_R)) continue;
    // A truck does not give way: the car loses its speed against it and is knocked askew.
    m.v *= 0.3;
    m.a += Math.sin(m.a - t.a) >= 0 ? 0.45 : -0.45;
    hit(m, at);
  }
  const [cx, cy] = CHECKPOINTS[m.next]!;
  if (m.next !== 0 && Math.hypot(m.x - cx, m.y - cy) < CHECKPOINT_R) {
    m.passed++;
    m.next = (m.next + 1) % CHECKPOINTS.length;
  }
}

/** Counts a lap for a car that went over the painted line, driven or shoved, since it stood at `from`. */
function crossLine(car: Car, from: Motion, at: number): void {
  const m = car.m;
  if (m.next !== 0 || m.finishedAt || from.x >= START_X || m.x < START_X) return;
  // Where it met the line, not where the tick left it: a lap only counts on the tarmac.
  const y = from.y + ((m.y - from.y) * (START_X - from.x)) / (m.x - from.x);
  if (Math.abs(y - CHECKPOINTS[0]![1]) >= CHECKPOINT_R || surfaceAt(START_X, y) !== Surface.Road) return;
  m.passed++;
  m.next = 1;
  m.lap++;
  if (m.lap === LAPS) m.finishedAt = at;
  else if (car.crew.length === 2) Object.assign(m, { swapped: !m.swapped, freshFrom: at });
}

/** Works the race out for one tick, remembering how it stood before. */
function tick(s: State): void {
  s.past.push({ at: s.simAt, cars: s.cars.map((car) => ({ ...car.m })), crates: [...s.crates] });
  if (s.past.length > REWIND_MS / TICK_MS + 2) s.past.shift();
  s.simAt += TICK_MS;
  if (s.simAt <= s.startsAt) return;
  const dt = TICK_MS / 1000;
  for (const car of s.cars) drive(car, s.simAt, dt, s.crates, s.simAt - s.startsAt);
  for (let i = 0; i < s.cars.length; i++) {
    for (let j = i + 1; j < s.cars.length; j++) {
      const [a, b] = [s.cars[i]!.m, s.cars[j]!.m];
      const grounded = (m: Motion) => !m.wetUntil && s.simAt >= m.airUntil;
      if (!grounded(a) || !grounded(b) || Math.hypot(a.x - b.x, a.y - b.y) >= CAR_R * 2) continue;
      const [mx, my] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      bump(a, mx, my, CAR_R);
      bump(b, mx, my, CAR_R);
      // The faster car gives the slower one a shove.
      const shared = (a.v + b.v) / 2;
      a.v = shared * 0.8;
      b.v = shared * 0.8;
      hit(a, s.simAt);
      hit(b, s.simAt);
    }
  }
  const before = s.past.at(-1)!.cars;
  s.cars.forEach((car, i) => crossLine(car, before[i]!, s.simAt));
}

/** Replays the race from the tick that holds `at`, after a control changed in the past. */
function replayFrom(s: State, at: number): void {
  const until = s.simAt;
  let from = s.past.length - 1;
  while (from >= 0 && s.past[from]!.at > at) from--;
  if (from < 0) return;
  const snap = s.past[from]!;
  // A car that has left since then keeps no place in the snapshot.
  if (snap.cars.length !== s.cars.length) return;
  s.cars.forEach((car, i) => (car.m = { ...snap.cars[i]! }));
  s.crates = [...snap.crates];
  s.simAt = snap.at;
  s.past.length = from;
  while (s.simAt < until) tick(s);
}

/** Cars in race order: over the line first, then furthest round. */
function order(s: State): Car[] {
  const toNext = (m: Motion) => Math.hypot(m.x - CHECKPOINTS[m.next]![0], m.y - CHECKPOINTS[m.next]![1]);
  return [...s.cars].sort(
    (a, b) =>
      (a.m.finishedAt || Infinity) - (b.m.finishedAt || Infinity) || b.m.passed - a.m.passed || toNext(a.m) - toNext(b.m),
  );
}

function scores(s: State): Record<string, number> {
  const out: Record<string, number> = {};
  order(s).forEach((car, place) => {
    const points =
      (car.m.finishedAt ? PLACE_POINTS[place]! : car.m.passed * CHECKPOINT_POINTS) + car.m.stunts * STUNT_POINTS;
    for (const id of car.crew) out[id] = points;
  });
  return out;
}

export const licenseToCrash = defineGame({
  id: 'license-to-crash',
  name: 'License to Crash',
  blurb: 'Two to a car: one steers, one has the pedals. Three laps, and the seats swap every lap.',
  minPlayers: 2,
  maxPlayers: 8,
  /** A control and when it changed, on the server clock as the phone knows it. */
  input: z.object({
    steer: z.number().min(-1).max(1).optional(),
    pedal: z.union([z.literal(-1), z.literal(0), z.literal(1)]).optional(),
    at: z.number().finite(),
  }),

  init(ctx, players): State {
    const now = ctx.now();
    // Neighbours in the lobby share a car; an odd player out drives alone.
    const crews: Player[][] = [];
    for (let i = 0; i < players.length; i += 2) crews.push(players.slice(i, i + 2));
    // A lone driver rolls off on a fixed throttle, so that car takes the front of the grid: nobody sits still ahead of it.
    const alone = crews.findIndex((crew) => crew.length < 2);
    const slot = (i: number) => (alone < 0 ? i : i === alone ? 0 : i + 1);
    ctx.setTimer('tick', TICK_MS);
    return {
      startsAt: now + READY_MS,
      endsAt: now + READY_MS + RACE_MS,
      simAt: now,
      crates: CRATES.map(() => 0),
      past: [],
      over: false,
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      cars: crews.map((crew, i) => ({
        id: crew[0]!.id,
        crew: crew.map((p) => p.id),
        steer: [],
        pedal: [],
        m: {
          x: START_X - 8 - slot(i) * 14, y: CHECKPOINTS[0]![1], a: 0, v: 0, wheel: 0, airUntil: 0, wetUntil: 0, hitAt: 0,
          lap: 0, next: 1, passed: 0, swapped: false, freshFrom: 0, finishedAt: 0, stunts: 0,
        },
      })),
    };
  },

  onInput(s, ctx, playerId, input) {
    const car = s.cars.find((c) => c.crew.includes(playerId));
    if (!car) return;
    const now = ctx.now();
    const at = clamp(input.at, Math.max(now - REWIND_MS, car.m.freshFrom), now);
    // Over the line the controls are dead, but one made before it still counts.
    if (car.m.finishedAt && at >= car.m.finishedAt) return;
    let changed = false;
    if (input.steer !== undefined && wheelOf(car) === playerId) {
      record(car.steer, at, input.steer);
      changed = true;
    }
    if (input.pedal !== undefined && pedalsOf(car) === playerId) {
      record(car.pedal, at, input.pedal);
      changed = true;
    }
    if (changed && at < s.simAt) replayFrom(s, at);
  },

  onTimer(s, ctx, name) {
    if (name === 'end') return ctx.end(scores(s));
    if (name !== 'tick' || s.over) return;
    const now = ctx.now();
    // A timer that fired late is made up for, within reason.
    for (let i = 0; i < 6 && s.simAt + TICK_MS <= now; i++) tick(s);
    if (s.simAt + TICK_MS <= now) s.simAt = now - (now % TICK_MS);
    for (const car of s.cars) {
      for (const log of [car.steer, car.pedal]) while (log.length > 1 && log[1]!.at <= now - 2 * REWIND_MS) log.shift();
    }
    if (now >= s.endsAt || s.cars.every((car) => car.m.finishedAt)) {
      s.over = true;
      ctx.setTimer('end', OUTRO_MS);
    } else ctx.setTimer('tick', TICK_MS);
  },

  onLeave(s, ctx, playerId) {
    const car = s.cars.find((c) => c.crew.includes(playerId));
    if (!car) return;
    // Whoever is left takes the wheel; the car keeps rolling on its own throttle.
    car.crew = car.crew.filter((id) => id !== playerId);
    car.m.freshFrom = ctx.now();
    if (!car.crew.length) s.cars = s.cars.filter((c) => c !== car);
    s.past = [];
    if (!s.cars.length) ctx.end({});
  },

  tvView: (s) => {
    const places = order(s);
    return {
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      at: s.simAt,
      over: s.over,
      crates: s.crates.map((back) => s.simAt >= back),
      cars: s.cars.map((car) => ({
        id: car.id,
        wheel: wheelOf(car),
        pedals: pedalsOf(car),
        x: round(car.m.x),
        y: round(car.m.y),
        a: round(car.m.a),
        v: round(car.m.v),
        turn: round(car.m.wheel),
        air: car.m.airUntil > s.simAt ? car.m.airUntil : 0,
        wet: car.m.wetUntil > s.simAt,
        hitAt: car.m.hitAt,
        lap: car.m.lap,
        place: places.indexOf(car) + 1,
        done: car.m.finishedAt > 0,
      })),
    };
  },

  padView: (s, playerId) => {
    const car = s.cars.find((c) => c.crew.includes(playerId));
    if (!car) return null;
    const role = car.crew.length < 2 ? ('solo' as const) : wheelOf(car) === playerId ? ('wheel' as const) : ('pedals' as const);
    return {
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      over: s.over,
      role,
      /** Who shares the car, by name. */
      mate: s.names[car.crew.find((id) => id !== playerId) ?? ''] ?? null,
      /** Changes each time the seats swap, so the phone drops what it was holding. */
      seatFrom: car.m.freshFrom,
      lap: Math.min(LAPS, car.m.lap + 1),
      place: order(s).indexOf(car) + 1,
      cars: s.cars.length,
      done: car.m.finishedAt > 0,
      wet: car.m.wetUntil > s.simAt,
      // What the server holds, so the phone can tell when a change did not arrive.
      steer: valueAt(car.steer, Infinity, car.m.freshFrom),
      pedal: valueAt(car.pedal, Infinity, car.m.freshFrom) as Pedal,
    };
  },
});
