import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';

/**
 * Star Crew: the room flies one starship together, and nobody flies it alone. Each player works one
 * station (up and down, left and right, the cannon's aim, the trigger) and the seats rotate every
 * wave. From five players on there are two ships, each with its own crew and its own score.
 *
 * The sky is 16 wide and 9 tall, x to the right and y down. Time is ms since lift-off, simulated in
 * fixed steps; the TV moves everything on from the last view at the speeds it was sent, so it draws
 * every frame without waiting for the server.
 */

export const SKY_W = 16;
export const SKY_H = 9;
export const STEP_MS = 50;
const TICK_MS = 100;
const READY_MS = 5_000;
export const WAVES = 3;
export const WAVE_MS = 24_000;
/** Between waves the sky clears and everybody moves one seat along. */
export const SWAP_MS = 4_000;
const CYCLE_MS = WAVE_MS + SWAP_MS;
/** Lift-off ms at which the last wave ends. */
export const PLAY_MS = (WAVES - 1) * CYCLE_MS + WAVE_MS;
const OUTRO_MS = 2_500;

/** A press may be dated this far back, so one made in time counts even when the internet delivers it late. */
export const GRACE_MS = 350;
/** A hold the phone has stopped confirming ends by itself: a phone that dropped mid-hold cannot pin the ship to a wall. */
export const HOLD_KEEP_MS = 1_500;

const TRAIL = Math.ceil(GRACE_MS / STEP_MS) + 1;

export const SHIP_SPEED = 4.2; // per second, each axis
export const TURN_SPEED = 1.9; // radians per second
export const AIM_MAX = 1.35; // radians either side of straight ahead
const BOLT_SPEED = 15;
export const FIRE_GAP_MS = 160;
const AUTO_FIRE_MS = 450;
/** A ship that was just hit cannot be hit again for this long. */
export const SHIELD_MS = 1_500;
const HIT_COST = 20;
/** Where a ship may fly: clear of the edges and of the crew strip along the bottom. */
export const BOUNDS = { x0: 1.6, x1: 10, y0: 1.5, y1: 7.1 };
/** Half the hull, for bumping into things. */
const HULL = { x: 1.25, y: 0.5 };
/** The cannon's pivot, from the ship's middle. */
export const PIVOT = { x: 1.3, y: -0.1 };
export const BARREL = 0.52;
const FOE_Y = { min: 0.7, max: 7.5 };

export type Station = 'lift' | 'strafe' | 'aim' | 'fire' | 'steer' | 'gun';
/** Who does what in a crew of each size. A crew of one flies; its cannon points ahead and fires by itself. */
const LAYOUTS: Record<number, Station[]> = {
  1: ['steer'],
  2: ['steer', 'gun'],
  3: ['lift', 'strafe', 'gun'],
  4: ['lift', 'strafe', 'aim', 'fire'],
};
type Control = 'x' | 'y' | 'rot' | 'fire';
const CONTROLS: Record<Station, Control[]> = {
  lift: ['y'],
  strafe: ['x'],
  aim: ['rot'],
  fire: ['fire'],
  steer: ['x', 'y'],
  gun: ['rot', 'fire'],
};

export const KINDS = ['bug', 'tank', 'dart', 'rock', 'star'] as const;
export type Kind = (typeof KINDS)[number];
const BUG = 0, TANK = 1, DART = 2, ROCK = 3, STAR = 4;
export const RADIUS = [0.45, 0.75, 0.4, 0.8, 0.4];
export const POINTS = [10, 30, 20, 0, 25];
const HP = [1, 3, 1, Infinity, 1];
/** Out of 100, by wave: bugs, tanks, darts, rocks, stars. */
const MIX = [
  [58, 10, 0, 17, 15],
  [38, 17, 18, 15, 12],
  [28, 20, 25, 15, 12],
];
const SPAWN_GAP_MS = [1_050, 820, 640];

/** Something in the sky that is not a ship: `k` indexes KINDS. */
export interface Foe { id: number; k: number; x: number; y: number; vx: number; vy: number; hp: number }
export interface Bolt { id: number; x: number; y: number; vx: number; vy: number; s: number }
/** Something that just happened, for the TV to flash: a foe popped, a ship was hit, a bolt sparked, a star was caught. */
export interface Flash { id: number; k: 'pop' | 'hit' | 'spark' | 'star'; x: number; y: number; pts: number; t: number }

/** A direction held, and the phone's time for the newest word on it. */
interface Hold { v: number; at: number; until: number }
interface Pose { x: number; y: number; a: number }
const AXIS = { x: 'x', y: 'y', rot: 'a' } as const;
export interface Ship {
  x: number;
  y: number;
  /** Radians from straight ahead; positive points down the screen. */
  a: number;
  hold: Record<'x' | 'y' | 'rot', Hold>;
  /** Where the ship was at the end of each recent step, newest first: far enough back to cover the grace window. */
  trail: Pose[];
  score: number;
  hits: number;
  /** Lift-off ms of the last hit and the last shot; -1 for none. */
  hitAt: number;
  firedAt: number;
  triggerAt: number;
  /** Player ids in seat order. */
  crew: string[];
}

interface State {
  startsAt: number;
  endsAt: number;
  /** Lift-off ms simulated so far; a multiple of STEP_MS. */
  t: number;
  wave: number;
  nextSpawn: number;
  nextId: number;
  ships: Ship[];
  foes: Foe[];
  bolts: Bolt[];
  flashes: Flash[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 100) / 100;

/** Where the game is at lift-off ms `t`: which wave's seats apply, whether the ship can be flown, and when that changes. */
export function timeline(t: number): { wave: number; phase: 'ready' | 'play' | 'swap' | 'over'; until: number } {
  if (t < 0) return { wave: 0, phase: 'ready', until: 0 };
  if (t >= PLAY_MS) return { wave: WAVES - 1, phase: 'over', until: PLAY_MS + OUTRO_MS };
  const wave = Math.floor(t / CYCLE_MS);
  const into = t - wave * CYCLE_MS;
  if (into < WAVE_MS) return { wave, phase: 'play', until: wave * CYCLE_MS + WAVE_MS };
  return { wave: wave + 1, phase: 'swap', until: (wave + 1) * CYCLE_MS };
}

/** The station of the player in `seat` of a crew of `size` during `wave`: everybody moves one seat along each wave. */
export const stationOf = (size: number, seat: number, wave: number): Station =>
  LAYOUTS[Math.min(4, size)]![(seat + wave) % Math.min(4, size)]!;

/** Crew sizes for a room: one ship up to four players, two ships from five. */
export function crewSizes(players: number): number[] {
  if (players <= 4) return [players];
  const first = Math.ceil(players / 2);
  return [first, players - first];
}

const newHold = (): Hold => ({ v: 0, at: -1, until: 0 });
/** Stops whatever the crew is holding. The holds keep their times, so a stale press still cannot follow. */
const letGo = (ship: Ship) => {
  for (const hold of Object.values(ship.hold)) hold.v = 0;
};

/** Moves a ship for `ms` at the speeds its crew is holding. The TV runs this too, between views. */
export function moveShip(ship: { x: number; y: number; a: number }, dx: number, dy: number, rot: number, ms: number): void {
  ship.x = clamp(ship.x + dx * SHIP_SPEED * (ms / 1000), BOUNDS.x0, BOUNDS.x1);
  ship.y = clamp(ship.y + dy * SHIP_SPEED * (ms / 1000), BOUNDS.y0, BOUNDS.y1);
  ship.a = clamp(ship.a + rot * TURN_SPEED * (ms / 1000), -AIM_MAX, AIM_MAX);
}

/** Moves a foe for `ms`; it bounces off the top and bottom of the sky. */
export function moveFoe(foe: { y: number; x: number; vx: number; vy: number }, ms: number): void {
  foe.x += foe.vx * (ms / 1000);
  foe.y += foe.vy * (ms / 1000);
  if ((foe.y < FOE_Y.min && foe.vy < 0) || (foe.y > FOE_Y.max && foe.vy > 0)) foe.vy = -foe.vy;
}

function flash(s: State, k: Flash['k'], x: number, y: number, pts = 0): void {
  s.flashes.push({ id: s.nextId++, k, x: round(x), y: round(y), pts, t: s.t });
}

/**
 * How far back along its flight something now at (x, y), having just come (dx, dy), first came within
 * `r` of the origin: 0 for only now, 1 for where it set off. -1 if it never did.
 */
export function passedWithin(x: number, y: number, dx: number, dy: number, r: number): number {
  const [far, along, out] = [dx * dx + dy * dy, x * dx + y * dy, x * x + y * y - r * r];
  if (!far) return out <= 0 ? 0 : -1;
  const root = along * along - far * out;
  if (root < 0) return -1;
  const [left, entered] = [(along - Math.sqrt(root)) / far, (along + Math.sqrt(root)) / far];
  return left > 1 || entered < 0 ? -1 : Math.min(1, entered);
}

/**
 * A bolt that has reached a foe is spent, and the foe is hurt. Both have just flown for `flownMs`, and
 * the whole of that flight counts, so a fast bolt cannot jump over a foe between two steps: of the foes
 * on its way it hits the one it came to first. `agoMs` looks that far into the past, for a shot the
 * internet delivered late.
 */
function strike(s: State, bolt: Bolt, flownMs: number, agoMs = 0): boolean {
  const [ago, flown] = [agoMs / 1000, flownMs / 1000];
  let [foe, first] = [undefined as Foe | undefined, -1];
  for (const f of s.foes) {
    if (f.k === STAR || f.hp <= 0) continue;
    // The bolt as the foe sees it: where it is now, and how far it has just come.
    const back = passedWithin(bolt.x - (f.x - f.vx * ago), bolt.y - (f.y - f.vy * ago), (bolt.vx - f.vx) * flown, (bolt.vy - f.vy) * flown, RADIUS[f.k]! + 0.2);
    if (back > first) [foe, first] = [f, back];
  }
  if (!foe) return false;
  foe.hp--;
  const ship = s.ships[bolt.s];
  if (foe.hp > 0) flash(s, 'spark', foe.x - RADIUS[foe.k]! * 0.7, bolt.y);
  else {
    if (ship) ship.score += POINTS[foe.k]!;
    flash(s, 'pop', foe.x, foe.y, POINTS[foe.k]);
  }
  return true;
}

/**
 * Fires the cannon. A shot the internet delivered `lateMs` late leaves from where the ship and the
 * cannon were when the thumb came down, and flies the time it lost before anyone sees it.
 */
function shoot(s: State, ship: Ship, lateMs = 0): void {
  const then = ship.trail[Math.min(ship.trail.length - 1, Math.round(lateMs / STEP_MS))] ?? ship;
  const [cos, sin] = [Math.cos(then.a), Math.sin(then.a)];
  const bolt: Bolt = {
    id: s.nextId++,
    x: then.x + PIVOT.x + cos * BARREL,
    y: then.y + PIVOT.y + sin * BARREL,
    vx: cos * BOLT_SPEED,
    vy: sin * BOLT_SPEED,
    s: s.ships.indexOf(ship),
  };
  ship.firedAt = s.t;
  if (strike(s, bolt, 0, lateMs)) return;
  for (let ago = lateMs; ago > 0; ago -= STEP_MS) {
    const ms = Math.min(STEP_MS, ago);
    bolt.x += (bolt.vx * ms) / 1000;
    bolt.y += (bolt.vy * ms) / 1000;
    if (strike(s, bolt, ms, ago - ms)) return;
  }
  s.bolts.push(bolt);
}

function spawn(s: State, ctx: Ctx): void {
  let roll = ctx.rng() * 100;
  const k = MIX[s.wave]!.findIndex((share) => (roll -= share) < 0);
  const between = (lo: number, hi: number) => lo + ctx.rng() * (hi - lo);
  const foe: Foe = { id: s.nextId++, k, x: SKY_W + 1, y: between(1.2, 7), vx: 0, vy: 0, hp: HP[k]! };
  if (k === BUG) [foe.vx, foe.vy] = [-between(1.9, 2.7), between(-0.9, 0.9)];
  else if (k === TANK) [foe.vx, foe.vy] = [-between(1.0, 1.3), between(-0.3, 0.3)];
  else if (k === ROCK) [foe.vx, foe.vy] = [-between(1.6, 2.3), between(-0.35, 0.35)];
  else if (k === STAR) [foe.vx, foe.vy] = [-2.1, 0];
  else {
    // A dart flies straight at where a ship is now.
    const target = s.ships[Math.floor(ctx.rng() * s.ships.length)]!;
    const [dx, dy] = [target.x - foe.x, target.y - foe.y];
    const far = Math.hypot(dx, dy);
    [foe.vx, foe.vy] = [(dx / far) * 4.6, (dy / far) * 4.6];
  }
  s.foes.push(foe);
}

function step(s: State, ctx: Ctx): void {
  const { wave, phase } = timeline(s.t);
  const now = s.startsAt + s.t;
  if (wave !== s.wave || phase === 'over') {
    // The wave is over: the sky clears and nobody is holding anything in their new seat.
    for (const foe of s.foes) if (foe.k !== STAR && foe.x < SKY_W) flash(s, 'pop', foe.x, foe.y);
    s.foes = [];
    s.bolts = [];
    for (const ship of s.ships) letGo(ship);
    s.wave = wave;
    s.nextSpawn = s.t + SWAP_MS + 600;
  }
  for (const ship of s.ships) {
    for (const hold of Object.values(ship.hold)) if (hold.v && now >= hold.until) hold.v = 0;
    moveShip(ship, ship.hold.x.v, ship.hold.y.v, ship.hold.rot.v, STEP_MS);
    if (ship.crew.length === 1 && phase === 'play') {
      ship.a = 0;
      if (s.t - ship.firedAt >= AUTO_FIRE_MS) shoot(s, ship);
    }
    ship.trail.unshift({ x: ship.x, y: ship.y, a: ship.a });
    ship.trail.length = Math.min(ship.trail.length, TRAIL);
  }
  if (phase === 'play' && s.t >= s.nextSpawn) {
    spawn(s, ctx);
    s.nextSpawn = s.t + SPAWN_GAP_MS[s.wave]! / Math.sqrt(s.ships.length);
  }
  for (const foe of s.foes) moveFoe(foe, STEP_MS);
  for (const bolt of s.bolts) {
    bolt.x += (bolt.vx * STEP_MS) / 1000;
    bolt.y += (bolt.vy * STEP_MS) / 1000;
  }

  for (const bolt of s.bolts) if (strike(s, bolt, STEP_MS)) bolt.x = Infinity;
  for (const ship of s.ships) {
    for (const foe of s.foes) {
      const r = RADIUS[foe.k]!;
      if (foe.hp <= 0 || ((foe.x - ship.x) / (HULL.x + r)) ** 2 + ((foe.y - ship.y) / (HULL.y + r)) ** 2 > 1) continue;
      if (foe.k === STAR) {
        foe.hp = 0;
        ship.score += POINTS[STAR]!;
        flash(s, 'star', foe.x, foe.y, POINTS[STAR]);
      } else if (ship.hitAt < 0 || s.t - ship.hitAt >= SHIELD_MS) {
        if (foe.k !== ROCK) foe.hp = 0;
        ship.hitAt = s.t;
        ship.hits++;
        const cost = Math.min(HIT_COST, ship.score);
        ship.score -= cost;
        flash(s, 'hit', ship.x, ship.y, -cost);
      }
    }
  }
  s.foes = s.foes.filter((f) => f.hp > 0 && f.x > -1.5 && f.x < SKY_W + 2);
  s.bolts = s.bolts.filter((b) => b.x < SKY_W + 0.5 && b.x > -0.5 && b.y > -0.5 && b.y < SKY_H + 0.5);
  s.flashes = s.flashes.filter((f) => s.t - f.t < 1_200);
  s.t += STEP_MS;
}

/** Brings the sky up to the server clock. */
function fly(s: State, ctx: Ctx): void {
  const until = Math.min(ctx.now() - s.startsAt, PLAY_MS + OUTRO_MS);
  while (s.t + STEP_MS <= until) step(s, ctx);
}

const seatOf = (s: State, playerId: string) => {
  for (const ship of s.ships) {
    const seat = ship.crew.indexOf(playerId);
    if (seat >= 0) return { ship, seat };
  }
  return null;
};

export const starCrew = defineGame({
  id: 'star-crew',
  name: 'Star Crew',
  blurb: 'One starship, one job each: steer, aim and fire together. Seats swap every wave.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.object({
    c: z.enum(['x', 'y', 'rot', 'fire']),
    /** The direction held: -1, 0 or 1. A shot sends 1. */
    v: z.number().int().min(-1).max(1),
    /** Server ms when the finger moved, as the phone reckons it. */
    at: z.number().int().nonnegative(),
  }),

  init(ctx, players): State {
    const startsAt = ctx.now() + READY_MS;
    ctx.setTimer('tick', READY_MS + TICK_MS);
    const sizes = crewSizes(players.length);
    let seated = 0;
    return {
      startsAt,
      endsAt: ctx.setTimer('end', READY_MS + PLAY_MS + OUTRO_MS),
      t: 0,
      wave: 0,
      nextSpawn: 800,
      nextId: 1,
      ships: sizes.map((size, i): Ship => ({
        x: 3.2,
        y: sizes.length === 1 ? 4.3 : 2.9 + i * 2.8,
        a: 0,
        hold: { x: newHold(), y: newHold(), rot: newHold() },
        trail: [],
        score: 0,
        hits: 0,
        hitAt: -1,
        firedAt: -1,
        triggerAt: -1,
        crew: players.slice(seated, (seated += size)).map((p) => p.id),
      })),
      foes: [],
      bolts: [],
      flashes: [],
    };
  },

  onInput(s, ctx, playerId, input) {
    const mine = seatOf(s, playerId);
    if (!mine) return;
    const { ship, seat } = mine;
    fly(s, ctx);
    const now = ctx.now();
    // The phone's own time is trusted only within the grace window.
    const at = Math.min(now, Math.max(now - GRACE_MS, input.at));
    // What counts is the seat the player was in when the thumb moved, not when the word of it arrived.
    const { wave, phase, until } = timeline(at - s.startsAt);
    if (phase !== 'play' || !CONTROLS[stationOf(ship.crew.length, seat, wave)].includes(input.c)) return;
    /** The wave ended while this was on its way: the sky is clear and the holds are already let go. */
    const ended = s.t >= until;
    // The sky is simulated in whole steps, so only the part of the delay it has already flown needs making up.
    const late = Math.max(0, s.startsAt + s.t - at);
    if (input.c === 'fire') {
      // Taps can overtake each other; each one still counts, as long as the cannon had cooled between the two thumbs.
      if (ended || input.v !== 1 || (ship.triggerAt >= 0 && Math.abs(at - ship.triggerAt) < FIRE_GAP_MS)) return;
      ship.triggerAt = at;
      shoot(s, ship, late);
      return;
    }
    const hold = ship.hold[input.c];
    // A release can overtake its press on the way here; the phone's clock says which is newer.
    if (input.at <= hold.at) return;
    hold.at = input.at;
    if (!ended) {
      hold.until = now + HOLD_KEEP_MS;
      if (hold.v === input.v) return;
      hold.v = input.v;
    }
    // The ship has already flown on at the old speed since the finger moved: fly those steps again at the new one.
    const axis = AXIS[input.c];
    for (let i = Math.min(ship.trail.length - 1, Math.round(late / STEP_MS)) - 1; i >= 0; i--) {
      const pose = { ...ship.trail[i + 1]! };
      const v = s.t - (i + 1) * STEP_MS < until ? input.v : 0;
      moveShip(pose, input.c === 'x' ? v : 0, input.c === 'y' ? v : 0, input.c === 'rot' ? v : 0, STEP_MS);
      ship.trail[i]![axis] = pose[axis];
      ship[axis] = pose[axis];
    }
  },

  onTimer(s, ctx, name) {
    fly(s, ctx);
    if (name === 'tick') ctx.setTimer('tick', TICK_MS);
    else if (name === 'end') {
      ctx.end(Object.fromEntries(s.ships.flatMap((ship) => ship.crew.map((id) => [id, ship.score]))));
    }
  },

  onLeave(s, ctx, playerId) {
    const mine = seatOf(s, playerId);
    if (!mine) return;
    const { ship } = mine;
    ship.crew = ship.crew.filter((id) => id !== playerId);
    // The seats close up, so whatever the crew was holding no longer belongs to the same hands.
    letGo(ship);
    if (ship.crew.length > 0) return;
    const gone = s.ships.indexOf(ship);
    s.ships.splice(gone, 1);
    s.bolts = s.bolts.filter((b) => b.s !== gone);
    for (const bolt of s.bolts) if (bolt.s > gone) bolt.s--;
    if (s.ships.length === 0) ctx.end({});
  },

  tvView: (s) => ({
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    t: s.t,
    ships: s.ships.map((ship) => ({
      x: round(ship.x),
      y: round(ship.y),
      a: round(ship.a),
      dx: ship.hold.x.v,
      dy: ship.hold.y.v,
      rot: ship.hold.rot.v,
      score: ship.score,
      hitAt: ship.hitAt,
      firedAt: ship.firedAt,
      crew: ship.crew,
    })),
    foes: s.foes.map((f) => [f.id, f.k, round(f.x), round(f.y), round(f.vx), round(f.vy), f.hp === Infinity ? 0 : f.hp]),
    bolts: s.bolts.map((b) => [b.id, round(b.x), round(b.y), round(b.vx), round(b.vy), b.s]),
    flashes: s.flashes,
  }),

  padView: (s, playerId) => {
    const mine = seatOf(s, playerId);
    const size = mine?.ship.crew.length ?? 1;
    return {
      startsAt: s.startsAt,
      /** This player's station in each wave. */
      seats: Array.from({ length: WAVES }, (_, wave) => stationOf(size, mine?.seat ?? 0, wave)),
      ship: mine ? s.ships.indexOf(mine.ship) : 0,
      ships: s.ships.length,
      score: mine?.ship.score ?? 0,
      hits: mine?.ship.hits ?? 0,
    };
  },
});
