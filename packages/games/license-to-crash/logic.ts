import { AWAY_MS, game, hold, walk } from '@tapup/engine';
import { CHECKPOINT_R, CRATE_R, START_X, Surface, TRACKS, TRAFFIC_R, WORLD_H, WORLD_W, trackOf, type Track } from './track';

export const TICK_MS = 50;
export const LAPS = 3;
const READY_MS = 4_000;
export const RACE_MS = 120_000;
/** Lets the TV show the last car over the line before the results. */
const OUTRO_MS = 2_500;
/** A control change may be dated this far back: the race is replayed from then, so a slow link does not steer late. */
export const REWIND_MS = 400;

const CAR_R = 2.3;
/** How near its place gets to the sides, the top and the bottom of the screen: a car and its crew are drawn wider and taller than the car bumps. */
const EDGE = { x: 7, top: 6, bottom: CAR_R };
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
/** How long the phone shouts about a seat swap. */
const SWAP_MS = 2_500;
const PLACE_POINTS = [100, 70, 50, 40];
/** What a lap is worth to a car that does not finish, shared between the circuit's checkpoints. */
const LAP_POINTS = 16;
const STUNT_POINTS = 10;

/** One control over time, oldest first: it was `v` from `at` on. */
type Log = Array<{ at: number; v: number }>;

/** Everything about a car that the race changes, flat so a copy is a snapshot. Times are ms since the start. */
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
  id: number;
  /** Who started at the wheel, then who started on the pedals, by `Driver.id`; one when someone drives alone. */
  crew: number[];
  /** Those of the crew who drive it, in the same order, when a phone that has been away for a while leaves one out; not on a race saved before that. */
  hands?: number[];
  steer: Log;
  gas: Log;
  brake: Log;
  m: Motion;
}

interface Race {
  /** The `Track.id` of the circuit it is run on. */
  track: string;
  /** The race has been worked out up to here. */
  at: number;
  cars: Car[];
  /** When each crate is back in one piece. */
  crates: number[];
  /** The race as it stood at the start of each recent tick, oldest first. */
  past: Array<{ at: number; cars: Motion[]; crates: number[] }>;
}

interface Driver {
  /** Their place in the lobby. */
  id: number;
  /** The `Car.id` they are in. */
  car: number;
  /** When their phone went away, on the race clock. */
  awayAt?: number;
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

const handsOf = (car: Car) => car.hands ?? car.crew;
const wheelOf = (car: Car) => handsOf(car)[handsOf(car).length === 2 && car.m.swapped ? 1 : 0]!;
const carOf = (race: Race, driver: Driver) => race.cars.find((car) => car.id === driver.car)!;
const seatOf = (car: Car, { id }: Driver) => (handsOf(car).length < 2 ? 'solo' : wheelOf(car) === id ? 'wheel' : 'pedals');
/** Brake wins when both pedals are down. */
const pedalAt = ({ gas, brake, m }: Car, at: number) => (valueAt(brake, at, m.freshFrom) ? -1 : valueAt(gas, at, m.freshFrom));

/** Hands each car to those of its crew whose phones are here at `t`; a mate left on their own drives it as a lone driver does. */
function crewCars(race: Race, drivers: Driver[], t: number): void {
  for (const car of race.cars) {
    const here = car.crew.filter((id) => t - (drivers.find((driver) => driver.id === id)?.awayAt ?? Infinity) < AWAY_MS);
    // With both away nobody can take over, and the seats stay as they are.
    const hands = here.length ? here : car.crew;
    if (hands.length === handsOf(car).length && hands.every((id, i) => id === handsOf(car)[i])) continue;
    const wheel = wheelOf(car);
    car.hands = hands;
    // A wheel in new hands starts straight.
    if (wheelOf(car) !== wheel) car.m.freshFrom = Math.max(0, t);
    // The race cannot be replayed from before it changed.
    race.past = [];
  }
}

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
function drive(car: Car, at: number, dt: number, crates: number[], track: Track): void {
  const { jump } = track;
  const m = car.m;
  if (m.finishedAt) {
    // Over the line: it rolls to a stop on its own.
    m.v = Math.max(0, m.v - DRAG * 2 * dt);
    m.x += Math.cos(m.a) * m.v * dt;
    m.y += Math.sin(m.a) * m.v * dt;
    return;
  }
  if (m.wetUntil && jump) {
    if (at < m.wetUntil) return;
    Object.assign(m, { wetUntil: 0, x: jump.respawn[0], y: jump.respawn[1], a: -Math.PI / 2, v: 0, wheel: 0 });
  }
  const flying = at < m.airUntil;
  if (!flying) {
    const pedal = handsOf(car).length === 2 ? pedalAt(car, at) : SOLO_THROTTLE;
    const want = valueAt(car.steer, at, m.freshFrom);
    m.wheel += clamp(want - m.wheel, -WHEEL_RATE * dt, WHEEL_RATE * dt);
    const grass = track.surfaceAt(m.x, m.y) === Surface.Grass;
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

  const [x, y] = [clamp(m.x, EDGE.x, WORLD_W - EDGE.x), clamp(m.y, EDGE.top, WORLD_H - EDGE.bottom)];
  if (m.x !== x || m.y !== y) {
    Object.assign(m, { x, y });
    m.v *= 0.6;
  }
  // The ramp throws a fast car clear over the lagoon.
  if (jump) {
    const { ramp, pond } = jump;
    if (m.x > ramp.x0 && m.x < ramp.x1 && fromY >= ramp.y0 && m.y < ramp.y0 && -Math.sin(m.a) * m.v >= JUMP_SPEED) {
      m.airUntil = at + ((m.y - jump.landingY) / (-Math.sin(m.a) * m.v)) * 1000;
      m.stunts++;
      return;
    }
    if (track.surfaceAt(m.x, m.y) === Surface.Pond) {
      Object.assign(m, { wetUntil: at + SPLASH_MS, v: 0, x: clamp(m.x, pond.x - pond.rx + 2, pond.x + pond.rx - 2) });
      return;
    }
  }
  track.crates.forEach(([x, y], i) => {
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
  for (let i = 0; i < track.trafficCount; i++) {
    const t = track.trafficAt(i, at);
    if (!bump(m, t.x, t.y, CAR_R + TRAFFIC_R)) continue;
    // A truck does not give way: the car loses its speed against it and is knocked askew.
    m.v *= 0.3;
    m.a += Math.sin(m.a - t.a) >= 0 ? 0.45 : -0.45;
    hit(m, at);
  }
  const [cx, cy] = track.checkpoints[m.next]!;
  if (m.next !== 0 && Math.hypot(m.x - cx, m.y - cy) < CHECKPOINT_R) {
    m.passed++;
    m.next = (m.next + 1) % track.checkpoints.length;
  }
}

/** Counts a lap for a car that went over the painted line, driven or shoved, since it stood at `from`. */
function crossLine(car: Car, from: Motion, at: number, track: Track): void {
  const m = car.m;
  if (m.next !== 0 || m.finishedAt || from.x >= START_X || m.x < START_X) return;
  // Where it met the line, not where the tick left it: a lap only counts on the tarmac.
  const y = from.y + ((m.y - from.y) * (START_X - from.x)) / (m.x - from.x);
  if (Math.abs(y - track.checkpoints[0]![1]) >= CHECKPOINT_R || track.surfaceAt(START_X, y) !== Surface.Road) return;
  m.passed++;
  m.next = 1;
  m.lap++;
  if (m.lap === LAPS) m.finishedAt = at;
  else if (handsOf(car).length === 2) Object.assign(m, { swapped: !m.swapped, freshFrom: at });
}

/** Works the race out for one tick, remembering how it stood before. */
function tick(race: Race): void {
  race.past.push({ at: race.at, cars: race.cars.map((car) => ({ ...car.m })), crates: [...race.crates] });
  if (race.past.length > REWIND_MS / TICK_MS + 2) race.past.shift();
  const track = trackOf(race.track);
  const at = (race.at += TICK_MS);
  for (const car of race.cars) drive(car, at, TICK_MS / 1000, race.crates, track);
  const grounded = (m: Motion) => !m.wetUntil && at >= m.airUntil;
  race.cars.forEach(({ m: a }, i) => {
    for (const { m: b } of race.cars.slice(i + 1)) {
      if (!grounded(a) || !grounded(b) || Math.hypot(a.x - b.x, a.y - b.y) >= CAR_R * 2) continue;
      const [mx, my] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      bump(a, mx, my, CAR_R);
      bump(b, mx, my, CAR_R);
      // The faster car gives the slower one a shove.
      a.v = b.v = ((a.v + b.v) / 2) * 0.8;
      hit(a, at);
      hit(b, at);
    }
  });
  const before = race.past.at(-1)!.cars;
  race.cars.forEach((car, i) => crossLine(car, before[i]!, at, track));
}

/** Replays the race from the tick that holds `at`, after a control changed in the past. */
function replayFrom(race: Race, at: number): void {
  const until = race.at;
  let from = race.past.length - 1;
  while (from >= 0 && race.past[from]!.at > at) from--;
  if (from < 0) return;
  const snap = race.past[from]!;
  race.cars.forEach((car, i) => (car.m = { ...snap.cars[i]! }));
  race.crates = [...snap.crates];
  race.at = snap.at;
  race.past.length = from;
  while (race.at < until) tick(race);
}

/** Moves a control of the driver's car, as of when the phone says. */
function set(driver: Driver, control: 'steer' | 'gas' | 'brake', v: number, race: Race, madeAt: number): void {
  const car = carOf(race, driver);
  const at = Math.max(madeAt, car.m.freshFrom);
  // Over the line the controls are dead, but one made before it still counts.
  if ((car.m.finishedAt && at >= car.m.finishedAt) || valueAt(car[control], Infinity, car.m.freshFrom) === v) return;
  // In time order: the last driver's release can get here after the next one's press.
  car[control].push({ at, v });
  car[control].sort((a, b) => a.at - b.at);
  if (at < race.at) replayFrom(race, at);
}

/** Cars in race order: over the line first, then furthest round. */
function order({ cars, track }: Race): Car[] {
  const { toGo, checkpoints } = trackOf(track);
  // Cars over the line in the same tick keep the places, and so the points, they have always had: nearest the next checkpoint first.
  const left = new Map(
    cars.map(({ m }) => [m, m.finishedAt ? Math.hypot(m.x - checkpoints[m.next]![0], m.y - checkpoints[m.next]![1]) : toGo(m.x, m.y, m.next)]),
  );
  return [...cars].sort(
    (a, b) =>
      (a.m.finishedAt || Infinity) - (b.m.finishedAt || Infinity) || b.m.passed - a.m.passed || left.get(a.m)! - left.get(b.m)!,
  );
}

const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;

function noteFor(car: Car, seat: ReturnType<typeof seatOf>, place: number, swapping: boolean): string {
  if (car.m.finishedAt) return `Finished ${ordinal(place)}!`;
  if (swapping) return 'Swap seats!';
  if (car.m.wetUntil) return 'Splash! Fishing you out…';
  if (seat === 'solo') return 'The car keeps its own speed';
  return seat === 'wheel' ? 'Your mate has the pedals. Shout!' : 'Your mate steers. Shout!';
}

export const licenseToCrash = game({
  id: 'license-to-crash',
  name: 'License to Crash',
  blurb: 'Two to a car: one steers, one has the pedals. Three laps, and the seats swap every lap.',
  players: [2, 8],
})
  .levels(TRACKS.map((track) => ({ id: track.id, name: track.name, is: track })))
  .world((track) => ({
    map(_rng, players): Race {
      // Neighbours in the lobby share a car; an odd player out drives alone.
      const cars = Math.ceil(players / 2);
      // A lone driver rolls off on a fixed throttle, so that car takes the front of the grid: nobody sits still ahead of it.
      const slot = (i: number) => (players % 2 ? (i + 1) % cars : i);
      return {
        track: track.id,
        at: 0,
        crates: track.crates.map(() => 0),
        past: [],
        cars: Array.from({ length: cars }, (_, i) => ({
          id: i,
          crew: [2 * i, 2 * i + 1].filter((id) => id < players),
          steer: [],
          gas: [],
          brake: [],
          m: {
            x: START_X - 8 - slot(i) * 14, y: track.checkpoints[0]![1], a: 0, v: 0, wheel: 0, airUntil: 0, wetUntil: 0, hitAt: 0,
            lap: 0, next: 1, passed: 0, swapped: false, freshFrom: 0, finishedAt: 0, stunts: 0,
          },
        })),
      };
    },
    // A phone that is away as the game begins has been away since before the lights.
    spawn: (index, _count, _race, _before, { connected }): Driver => ({ id: index, car: Math.floor(index / 2), ...(connected ? {} : { awayAt: -READY_MS }) }),
    away(driver, _world, { t }) {
      driver.awayAt = t;
    },
    back(driver) {
      delete driver.awayAt;
    },
    leave({ map, bodies }, playerId, { t }) {
      const driver = bodies[playerId]!;
      const car = carOf(map, driver);
      // Whoever is left takes the wheel; the car keeps rolling on its own throttle.
      car.crew = car.hands = car.crew.filter((id) => id !== driver.id);
      car.m.freshFrom = Math.max(0, t);
      if (!car.crew.length) map.cars = map.cars.filter((c) => c !== car);
      // The race cannot be replayed from before it changed.
      map.past = [];
      delete bodies[playerId];
    },
    physics: {
      stepMs: TICK_MS,
      viewMs: TICK_MS,
      step({ map, bodies }, t) {
        if (t >= RACE_MS) return;
        crewCars(map, Object.values(bodies), t);
        tick(map);
        for (const car of map.cars) {
          for (const log of [car.steer, car.gas, car.brake]) while (log.length > 1 && log[1]!.at <= t - 2 * REWIND_MS) log.shift();
        }
      },
    },
  }))
  .round({
    readyMs: READY_MS,
    playMs: RACE_MS,
    outroMs: OUTRO_MS,
    lateMs: REWIND_MS,
    over: ({ map }) => map.cars.every((car) => car.m.finishedAt),
    score(driver, { map }) {
      const { m } = carOf(map, driver);
      const place = order(map).findIndex((car) => car.id === driver.car);
      return (m.finishedAt ? PLACE_POINTS[place]! : Math.round((m.passed / trackOf(map.track).checkpoints.length) * LAP_POINTS)) + m.stunts * STUNT_POINTS;
    },
  })
  .control('steer', walk('x', 'Hold a side to steer'), (driver, way, { map }, { madeAt }) => set(driver, 'steer', way, map, madeAt))
  .control('brake', hold('Brake', 'Braking'), (driver, down, { map }, { madeAt }) => set(driver, 'brake', +down, map, madeAt))
  .control('gas', hold('Gas', 'Flooring it!'), (driver, down, { map }, { madeAt }) => set(driver, 'gas', +down, map, madeAt))
  .seats({ wheel: ['steer'], pedals: ['brake', 'gas'], solo: ['steer'] })
  .build({
    tv({ map, bodies }, clock) {
      const places = order(map);
      const playerOf = (id: number | null) => Object.keys(bodies).find((player) => bodies[player]!.id === id) ?? null;
      return {
        ...clock,
        track: trackOf(map.track).id,
        crates: map.crates.map((back) => map.at >= back),
        cars: map.cars.map((car) => ({
          id: car.id,
          /** Whose colour the car has. */
          owner: playerOf(car.crew[0]!)!,
          wheel: playerOf(wheelOf(car))!,
          /** Their mate, who keeps the seat on the TV while their phone is away. */
          pedals: playerOf(car.crew.find((id) => id !== wheelOf(car)) ?? null),
          x: round(car.m.x),
          y: round(car.m.y),
          a: round(car.m.a),
          v: round(car.m.v),
          air: car.m.airUntil > map.at,
          wet: car.m.wetUntil > map.at,
          hitAt: car.m.hitAt,
          lap: car.m.lap,
          place: places.indexOf(car) + 1,
          done: car.m.finishedAt > 0,
        })),
      };
    },
    phone(driver, { map }) {
      const car = carOf(map, driver);
      const { freshFrom, lap, finishedAt } = car.m;
      const place = order(map).indexOf(car) + 1;
      const swapping = freshFrom > 0 && map.at - freshFrom < SWAP_MS;
      const seat = seatOf(car, driver);
      return {
        seat,
        big: `Lap ${Math.min(LAPS, lap + 1)}/${LAPS}`,
        note: noteFor(car, seat, place, swapping),
        buzz: swapping,
        done: finishedAt > 0,
      };
    },
  });
