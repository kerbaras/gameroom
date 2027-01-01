import { game, tap, walk, type EngineCtx, type World } from '@tapup/engine';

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
const READY_MS = 5_000;
export const WAVES = 3;
export const WAVE_MS = 24_000;
/** Between waves the sky clears and everybody moves one seat along. */
export const SWAP_MS = 4_000;
const CYCLE_MS = WAVE_MS + SWAP_MS;
/** Lift-off ms at which the last wave ends. */
export const PLAY_MS = (WAVES - 1) * CYCLE_MS + WAVE_MS;
const OUTRO_MS = 2_500;

/** A press may be dated this far back, so one made in time counts even when a stall on the wifi delivers it late. */
export const GRACE_MS = 1_500;
/** The rest of the crew takes over the station of a player whose phone has been away this long. */
export const AWAY_MS = 3_000;
/** Nobody can have seen something on the TV and moved a thumb for it sooner than this. */
const REACT_MS = 200;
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
export const BOUNDS = { x0: 1.9, x1: 10, y0: 1.5, y1: 7.1 };
/** Half the hull, for bumping into things. */
const HULL = { x: 1.25, y: 0.5 };
/** The cannon's pivot, from the ship's middle. */
export const PIVOT = { x: 1.3, y: -0.1 };
export const BARREL = 0.52;
/** The lowest a foe goes. */
const FLOOR = 7.5;

export type Station = 'lift' | 'strafe' | 'aim' | 'fire' | 'steer' | 'gun';
/** Who does what in a crew of each size. A crew of one flies; its cannon points ahead and fires by itself. */
const LAYOUTS: Record<number, Station[]> = {
  1: ['steer'],
  2: ['steer', 'gun'],
  3: ['lift', 'strafe', 'gun'],
  4: ['lift', 'strafe', 'aim', 'fire'],
};
export const JOBS: Record<Station, string> = {
  lift: 'Up & Down',
  strafe: 'Left & Right',
  aim: 'Aim',
  fire: 'Fire',
  steer: 'Pilot',
  gun: 'Gunner',
};

export const KINDS = ['bug', 'tank', 'dart', 'rock', 'star', 'boss'] as const;
export type Kind = (typeof KINDS)[number];
const BUG = 0, TANK = 1, DART = 2, ROCK = 3, STAR = 4, BOSS_KIND = 5;
export const RADIUS = [0.45, 0.75, 0.4, 0.8, 0.4, 1.5];
/** The Wave label covers the right end of the sky down to here. */
export const LABEL_Y = 1.15;
/** How far above its middle each foe is drawn, by kind, force fields and all. */
export const TALL = [0.75, 1, 0.35, 1.25, 0.45, 2];
/** The highest each foe goes: no part of it behind the Wave label. */
const CEILING = TALL.map((tall) => LABEL_Y + tall);
/** What popping each is worth. Every bolt that lands on the boss scores too, so each crew is paid for its own share of it. */
export const POINTS = [10, 30, 20, 0, 25, 100];
export const BOSS_HIT = 5;

/** A sector to fly: what comes at the ships in each wave, how fast, and how much it takes. */
export interface Sector {
  /** Out of 100, by wave: bugs, tanks, darts, rocks, stars. */
  mix: number[][];
  /** Ms between two foes, by wave, for one ship. */
  gapMs: number[];
  /** Bolts a tank takes. */
  tank: number;
  /** Whether the last wave brings the boss. */
  boss?: boolean;
}

const RAIDERS = {
  mix: [
    [46, 18, 10, 14, 12],
    [30, 23, 24, 12, 11],
    [22, 26, 30, 11, 11],
  ],
  gapMs: [900, 700, 560],
  tank: 5,
};
export const SECTORS = {
  patrol: {
    mix: [
      [58, 10, 0, 17, 15],
      [38, 17, 18, 15, 12],
      [28, 20, 25, 15, 12],
    ],
    gapMs: [1_050, 820, 640],
    tank: 3,
  },
  raiders: RAIDERS,
  mothership: { ...RAIDERS, boss: true },
} satisfies Record<string, Sector>;
export type SectorId = keyof typeof SECTORS;

export const LEVELS: Array<{ id: SectorId; name: string; is: SectorId }> = [
  { id: 'patrol', name: 'Patrol', is: 'patrol' },
  { id: 'raiders', name: 'Raider Belt', is: 'raiders' },
  { id: 'mothership', name: 'Mothership', is: 'mothership' },
];

/** A flight from before there were sectors flew the Patrol. */
export const sectorOf = (id?: SectorId): Sector => SECTORS[id ?? 'patrol'];

/** The boss comes this long into the last wave, flies in to `x`, and holds there, drifting up and down between `y0` and `y1`. */
export const BOSS = { afterMs: 3_000, x: 13, y0: LABEL_Y + TALL[BOSS_KIND]!, y1: 5.9, speed: 1.6, drift: 1.1, shotMs: 2_200 };
/** Bolts the boss takes, for each ship in the sky. */
export const BOSS_HP = 30;
/** While the boss is in the sky the rest come this much slower. */
const BOSS_LULL = 1.6;

/** Something in the sky that is not a ship: `k` indexes KINDS. */
export interface Foe {
  id: number;
  k: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  /** The ships a rock has bumped into: it flies on through them, and costs each of them once. */
  bumped?: number[];
}
export interface Bolt { id: number; x: number; y: number; vx: number; vy: number; s: number }
/** Something that just happened, for the TV to flash: a foe popped, a ship was hit, a bolt sparked, a star was caught. */
export interface Flash { id: number; k: 'pop' | 'hit' | 'spark' | 'star'; x: number; y: number; pts: number; t: number }

interface Pose { x: number; y: number; a: number }
type Way = keyof Pose;
/** A thumb pressing or lifting: the way it wants, when it moved, when the server heard, and when the ship does it. */
interface Turn { v: number; made: number; got: number; at: number }
export interface Ship {
  id: number;
  x: number;
  y: number;
  /** Radians from straight ahead; positive points down the screen. */
  a: number;
  /** The way its crew is moving it: -1, 0 or 1 along or around each. */
  hold: Record<Way, number>;
  /** Along each way, the last thing a thumb did that the ship is flying, and after it those still to be flown. Absent on a flight from before it was kept. */
  turns?: Partial<Record<Way, Turn[]>>;
  /** When to fire the taps of a gunner whose aim is still to be flown. */
  shots?: number[];
  /** Where the ship was at the end of each recent step, newest first: far enough back to cover the grace window. */
  trail: Pose[];
  score: number;
  hits: number;
  /** Lift-off ms of the last hit and the last shot; -1 for none. */
  hitAt: number;
  firedAt: number;
  triggerAt: number;
}

interface Sky {
  /** Absent on a flight from before there were sectors. */
  sector?: SectorId;
  /** On the last wave of a sector with a boss: the lift-off ms it is due at, then its id and when it next fires, while it lives. */
  boss?: { due: number; id?: number };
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
/** Which ship a player is aboard. Their seat is their place among its crew. */
interface Pilot {
  ship: number;
  /** The lift-off ms their phone went away at, below zero in the countdown, until it is back. */
  awayAt?: number;
}
type Flight = World<Sky, Pilot>;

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

/** Moves a ship for `ms` at the speeds its crew is holding. The TV runs this too, between views. */
export function moveShip(ship: { x: number; y: number; a: number }, dx: number, dy: number, rot: number, ms: number): void {
  ship.x = clamp(ship.x + dx * SHIP_SPEED * (ms / 1000), BOUNDS.x0, BOUNDS.x1);
  ship.y = clamp(ship.y + dy * SHIP_SPEED * (ms / 1000), BOUNDS.y0, BOUNDS.y1);
  ship.a = clamp(ship.a + rot * TURN_SPEED * (ms / 1000), -AIM_MAX, AIM_MAX);
}

/** Moves a foe for `ms`; it bounces off the top and bottom of the sky, and the boss off the ends of its beat. The TV runs this too. */
export function moveFoe(foe: { y: number; x: number; vx: number; vy: number; k?: number }, ms: number): void {
  const boss = foe.k === BOSS_KIND;
  foe.x += foe.vx * (ms / 1000);
  foe.y += foe.vy * (ms / 1000);
  const [min, max] = boss ? [BOSS.y0, BOSS.y1] : [CEILING[foe.k ?? BUG]!, FLOOR];
  if ((foe.y < min && foe.vy < 0) || (foe.y > max && foe.vy > 0)) foe.vy = -foe.vy;
  // It has flown in: from here it holds its place across the sky.
  if (boss && foe.vx < 0 && foe.x <= BOSS.x) [foe.x, foe.vx] = [BOSS.x, 0];
}

const inSky = (b: Bolt) => b.x < SKY_W + 0.5 && b.x > -0.5 && b.y > -0.5 && b.y < SKY_H + 0.5;

function flash(s: Sky, k: Flash['k'], x: number, y: number, pts = 0): void {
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
function strike(s: Sky, bolt: Bolt, flownMs: number, agoMs = 0): boolean {
  const [ago, flown] = [agoMs / 1000, flownMs / 1000];
  let [foe, first] = [undefined as Foe | undefined, -1];
  for (const f of s.foes) {
    // One further out than where they all come from had not come yet.
    if (f.k === STAR || f.hp <= 0 || f.x - f.vx * ago > SKY_W + Math.max(1, RADIUS[f.k]!)) continue;
    // The bolt as the foe sees it: where it is now, and how far it has just come.
    const back = passedWithin(bolt.x - (f.x - f.vx * ago), bolt.y - (f.y - f.vy * ago), (bolt.vx - f.vx) * flown, (bolt.vy - f.vy) * flown, RADIUS[f.k]! + 0.2);
    if (back > first) [foe, first] = [f, back];
  }
  if (!foe) return false;
  foe.hp--;
  const ship = s.ships.find(({ id }) => id === bolt.s);
  const paid = foe.k === BOSS_KIND ? BOSS_HIT : 0;
  if (ship) ship.score += paid;
  if (foe.hp > 0) flash(s, 'spark', foe.x - RADIUS[foe.k]! * 0.7, bolt.y, paid);
  else {
    if (ship) ship.score += POINTS[foe.k]!;
    flash(s, 'pop', foe.x, foe.y, POINTS[foe.k]! + paid);
    // Something that big goes up all over.
    if (foe.k === BOSS_KIND) for (const [dx, dy] of [[-0.9, -0.7], [0.8, -0.5], [-0.5, 0.8], [0.7, 0.9]]) flash(s, 'pop', foe.x + dx!, foe.y + dy!);
  }
  return true;
}

/**
 * Fires the cannon. A shot the internet delivered `lateMs` late leaves from where the ship and the
 * cannon were when the thumb came down, and flies the time it lost before anyone sees it.
 */
function shoot(s: Sky, ship: Ship, lateMs = 0): void {
  const then = ship.trail[Math.min(ship.trail.length - 1, Math.round(lateMs / STEP_MS))] ?? ship;
  const [cos, sin] = [Math.cos(then.a), Math.sin(then.a)];
  const bolt: Bolt = {
    id: s.nextId++,
    x: then.x + PIVOT.x + cos * BARREL,
    y: then.y + PIVOT.y + sin * BARREL,
    vx: cos * BOLT_SPEED,
    vy: sin * BOLT_SPEED,
    s: ship.id,
  };
  ship.firedAt = s.t;
  if (strike(s, bolt, 0, lateMs)) return;
  for (let ago = lateMs; ago > 0; ago -= STEP_MS) {
    const ms = Math.min(STEP_MS, ago);
    bolt.x += (bolt.vx * ms) / 1000;
    bolt.y += (bolt.vy * ms) / 1000;
    if (strike(s, bolt, ms, ago - ms) || !inSky(bolt)) return;
  }
  s.bolts.push(bolt);
}

/** Sets a foe flying straight at where one of the ships is now. */
function aim(s: Sky, rng: () => number, foe: Foe): void {
  const target = s.ships[Math.floor(rng() * s.ships.length)]!;
  const [dx, dy] = [target.x - foe.x, target.y - foe.y];
  const far = Math.hypot(dx, dy);
  [foe.vx, foe.vy] = [(dx / far) * 4.6, (dy / far) * 4.6];
}

/** The boss comes once, into the last wave, and once it has flown in it fires a dart from its nose every so often while it lives. */
function command(s: Sky, rng: () => number): void {
  const { boss } = s;
  if (!boss || s.t < boss.due) return;
  if (boss.id === undefined) {
    boss.id = s.nextId++;
    s.foes.push({ id: boss.id, k: BOSS_KIND, x: SKY_W + RADIUS[BOSS_KIND]!, y: (BOSS.y0 + BOSS.y1) / 2, vx: -BOSS.speed, vy: BOSS.drift, hp: BOSS_HP * s.ships.length });
  } else {
    const it = s.foes.find(({ id }) => id === boss.id);
    if (!it) return void delete s.boss;
    if (it.vx === 0) {
      const dart: Foe = { id: s.nextId++, k: DART, x: it.x - RADIUS[BOSS_KIND]!, y: it.y, vx: 0, vy: 0, hp: 1 };
      aim(s, rng, dart);
      s.foes.push(dart);
    }
  }
  boss.due = s.t + BOSS.shotMs;
}

function spawn(s: Sky, rng: () => number): void {
  let roll = rng() * 100;
  const sector = sectorOf(s.sector);
  const k = sector.mix[s.wave]!.findIndex((share) => (roll -= share) < 0);
  const between = (lo: number, hi: number) => lo + rng() * (hi - lo);
  const foe: Foe = { id: s.nextId++, k, x: SKY_W + 1, y: between(CEILING[k]!, 7), vx: 0, vy: 0, hp: k === TANK ? sector.tank : k === ROCK ? Infinity : 1 };
  if (k === BUG) [foe.vx, foe.vy] = [-between(1.9, 2.7), between(-0.9, 0.9)];
  else if (k === TANK) [foe.vx, foe.vy] = [-between(1.0, 1.3), between(-0.3, 0.3)];
  else if (k === ROCK) [foe.vx, foe.vy] = [-between(1.6, 2.3), between(-0.35, 0.35)];
  else if (k === STAR) [foe.vx, foe.vy] = [-2.1, 0];
  else aim(s, rng, foe);
  s.foes.push(foe);
}

/** The players aboard a ship, in seat order. */
const aboard = ({ bodies }: Flight, ship: Ship) => Object.keys(bodies).filter((id) => bodies[id]!.ship === ship.id);
/** Those of them who work its stations: not one whose phone has been away for a while, unless they all have. */
const crewOf = (world: Flight, ship: Ship) => {
  const all = aboard(world, ship);
  const here = all.filter((id) => world.map.t - (world.bodies[id]!.awayAt ?? Infinity) < AWAY_MS);
  return here.length ? here : all;
};

function step(world: Flight, rng: () => number): void {
  const s = world.map;
  // Every crew has left: nothing to aim at and nobody watching.
  if (!s.ships.length) return;
  const { wave, phase } = timeline(s.t);
  if (wave !== s.wave || phase === 'over') {
    // The wave is over: the sky clears and nobody is holding anything in their new seat. One alone keeps theirs.
    for (const foe of s.foes) if (foe.x < SKY_W) flash(s, foe.k === STAR ? 'spark' : 'pop', foe.x, foe.y);
    s.foes = [];
    s.bolts = [];
    for (const ship of s.ships) if (phase === 'over' || crewOf(world, ship).length > 1) letGo(ship);
    s.wave = wave;
    s.nextSpawn = s.t + SWAP_MS + 600;
    if (sectorOf(s.sector).boss && wave === WAVES - 1 && phase !== 'over') s.boss = { due: s.t + SWAP_MS + BOSS.afterMs };
  }
  for (const ship of s.ships) {
    fly(ship, s.t);
    while (ship.shots?.length && ship.shots[0]! <= s.t) {
      ship.shots.shift();
      shoot(s, ship);
    }
    moveShip(ship, ship.hold.x, ship.hold.y, ship.hold.a, STEP_MS);
    if (crewOf(world, ship).length === 1 && phase === 'play') {
      ship.a = 0;
      if (s.t - ship.firedAt >= AUTO_FIRE_MS) shoot(s, ship);
    }
    ship.trail.unshift({ x: ship.x, y: ship.y, a: ship.a });
    ship.trail.length = Math.min(ship.trail.length, TRAIL);
  }
  if (phase === 'play' && s.t >= s.nextSpawn) {
    spawn(s, rng);
    const lull = s.foes.some((foe) => foe.k === BOSS_KIND) ? BOSS_LULL : 1;
    s.nextSpawn = s.t + (sectorOf(s.sector).gapMs[s.wave]! * lull) / Math.sqrt(s.ships.length);
  }
  if (phase === 'play') command(s, rng);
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
      } else if (!foe.bumped?.includes(ship.id) && (ship.hitAt < 0 || s.t - ship.hitAt >= SHIELD_MS)) {
        if (foe.k === ROCK) (foe.bumped ??= []).push(ship.id);
        else foe.hp = 0;
        ship.hitAt = s.t;
        ship.hits++;
        const cost = Math.min(HIT_COST, ship.score);
        ship.score -= cost;
        flash(s, 'hit', ship.x, ship.y, -cost);
      }
    }
  }
  s.foes = s.foes.filter((f) => f.hp > 0 && f.x > -1.5 && f.x < SKY_W + 2);
  s.bolts = s.bolts.filter(inSky);
  s.flashes = s.flashes.filter((f) => s.t - f.t < 1_200);
  s.t += STEP_MS;
}

const shipOf = (world: Flight, pilot: Pilot) => world.map.ships.find(({ id }) => id === pilot.ship)!;
const jobOf = (world: Flight, pilot: Pilot, wave: number) => {
  const ship = shipOf(world, pilot);
  let crew = crewOf(world, ship);
  // Somebody else has their station: their phone, which nobody is looking at, keeps the one they would come back to.
  if (!crew.some((id) => world.bodies[id] === pilot)) crew = aboard(world, ship);
  return stationOf(crew.length, crew.findIndex((id) => world.bodies[id] === pilot), wave);
};
/** The sky is simulated in whole steps, so only the part of an input's delay it has already flown needs making up. */
const lateBy = (sky: Sky, { madeAt }: EngineCtx) => Math.max(0, sky.t - madeAt);

/** The part of the game a thumb moved in. One that moved just as a wave ended was still playing that wave. */
const waveOf = (ctx: EngineCtx) => timeline(ctx.madeAt - 1);

/** Lets go of everything a ship's crew was holding. */
function letGo(ship: Ship): void {
  ship.hold = { x: 0, y: 0, a: 0 };
  ship.turns = {};
  ship.shots = [];
}

/**
 * Moves a ship along or around `way`, from where the TV shows it: it never makes up for the internet with a jump.
 * What a thumb did before anyone could have seen its last move is flown after that one, for as long as it was held, so
 * a stall delays a hold and does not shorten it. Anything later was done watching the ship, and counts at once.
 */
function turn(world: Flight, pilot: Pilot, way: Way, v: number, ctx: EngineCtx): void {
  const ship = shipOf(world, pilot);
  const { t } = world.map;
  const { phase, until } = waveOf(ctx);
  // The wave ended while this was on its way, and the seat is somebody else's now.
  if (phase === 'play' && t >= until && crewOf(world, ship).length > 1) return;
  const turns = ((ship.turns ??= {})[way] ??= []);
  const before = turns.at(-1);
  // A phone says again and again what its thumb is doing: that is not another move.
  if ((before?.v ?? ship.hold[way]) === v) return;
  const blind = !!before && ctx.madeAt < before.got + REACT_MS;
  if (!blind) turns.length = 0;
  turns.push({ v, made: ctx.madeAt, got: ctx.t, at: blind ? Math.max(t, before.at + (before.v ? ctx.madeAt - before.made : 0)) : t });
  fly(ship, t);
}

/** Has a ship do what its crew's thumbs did, as far as that is due. */
function fly(ship: Ship, t: number): void {
  for (const [way, turns] of Object.entries(ship.turns ?? {}) as Array<[Way, Turn[]]>) {
    while (turns.length > 1 && turns[1]!.at <= t) turns.shift();
    if (turns[0]) ship.hold[way] = turns[0].v;
  }
}

export const starCrew = game({
  id: 'star-crew',
  name: 'Star Crew',
  blurb: 'One starship, one job each: steer, aim and fire together. Seats swap every wave.',
  players: [2, 8],
})
  .levels(LEVELS)
  .world((id) => ({
    map: (_rng, players): Sky => {
      const sizes = crewSizes(players);
      return {
        sector: id,
        t: 0,
        wave: 0,
        nextSpawn: 800,
        nextId: 1,
        ships: sizes.map((_, id): Ship => ({
          id,
          x: 3.2,
          y: sizes.length === 1 ? 4.3 : 2.9 + id * 2.8,
          a: 0,
          hold: { x: 0, y: 0, a: 0 },
          trail: [],
          score: 0,
          hits: 0,
          hitAt: -1,
          firedAt: -1,
          triggerAt: -1,
        })),
        foes: [],
        bolts: [],
        flashes: [],
      };
    },
    spawn: (index, count, _sky, _before, { connected }): Pilot => ({
      ship: index < crewSizes(count)[0]! ? 0 : 1,
      ...(connected ? {} : { awayAt: -READY_MS }),
    }),
    leave(world, playerId) {
      const ship = shipOf(world, world.bodies[playerId]!);
      const working = crewOf(world, ship).includes(playerId);
      delete world.bodies[playerId];
      // The seats close up, so whatever the crew was holding no longer belongs to the same hands.
      if (working) letGo(ship);
      if (aboard(world, ship).length) return;
      const sky = world.map;
      for (const dx of [-0.9, 0.1, 1]) flash(sky, 'pop', ship.x + dx, ship.y);
      sky.ships = sky.ships.filter((other) => other !== ship);
      sky.bolts = sky.bolts.filter((bolt) => bolt.s !== ship.id);
    },
    away(pilot, _world, { t }) {
      pilot.awayAt = t;
    },
    back(pilot) {
      delete pilot.awayAt;
    },
    physics: { stepMs: STEP_MS, step: (world, _t, rng) => step(world, rng) },
  }))
  .round({
    readyMs: READY_MS,
    playMs: PLAY_MS,
    outroMs: OUTRO_MS,
    lateMs: GRACE_MS,
    score: (pilot, world) => shipOf(world, pilot).score,
    team: (pilot) => pilot.ship,
    over: ({ map }) => !map.ships.length,
  })
  // Up on the phone is up in the sky, where y runs down and the cannon turns down.
  .control('climb', walk('y', 'Hold the top to climb, the bottom to dive'), (pilot, up, world, ctx) => turn(world, pilot, 'y', 0 - Math.sign(up), ctx))
  .control('strafe', walk('x', 'Hold a side to fly that way'), (pilot, side, world, ctx) => turn(world, pilot, 'x', Math.sign(side), ctx))
  .control('aim', walk('y', 'Hold the top or bottom to aim'), (pilot, up, world, ctx) => turn(world, pilot, 'a', 0 - Math.sign(up), ctx))
  .control('fire', tap('Tap to shoot'), (pilot, _, world, ctx) => {
    const ship = shipOf(world, pilot);
    const { phase, until } = waveOf(ctx);
    // Taps can overtake each other; each one still counts, as long as the cannon had cooled between the two thumbs.
    if (phase !== 'play' || world.map.t >= until || (ship.triggerAt >= 0 && Math.abs(ctx.madeAt - ship.triggerAt) < FIRE_GAP_MS)) return;
    ship.triggerAt = ctx.madeAt;
    // A gunner who turned the cannon in the same stall fires once it has turned as far as it had for them.
    const aim = jobOf(world, pilot, world.map.wave) === 'gun' ? ship.turns?.a?.filter(({ made }) => made <= ctx.madeAt).at(-1) : undefined;
    const turning = aim && (aim.v || aim.at > world.map.t) && ctx.madeAt < aim.got + REACT_MS;
    const due = turning ? aim.at + ctx.madeAt - aim.made : 0;
    if (due > world.map.t && due < until) ship.shots = [...(ship.shots ?? []), due].sort((a, b) => a - b);
    else shoot(world.map, ship, lateBy(world.map, ctx));
  })
  .seats({
    lift: ['climb'],
    strafe: ['strafe'],
    aim: ['aim'],
    fire: ['fire'],
    steer: ['climb', 'strafe'],
    gun: ['aim', 'fire'],
  } satisfies Record<Station, string[]>)
  .build({
    tv: (world, { startsAt, endsAt }) => {
      const { t, ships, foes, bolts, flashes, sector } = world.map;
      return {
        sector,
        startsAt,
        endsAt,
        t,
        ships: ships.map((ship) => ({
          id: ship.id,
          x: round(ship.x),
          y: round(ship.y),
          a: round(ship.a),
          dx: ship.hold.x,
          dy: ship.hold.y,
          rot: ship.hold.a,
          /** When a hold that a stall delivered late is over, or the next one begins: no view leaves at that moment. */
          till: Object.values(ship.turns ?? {}).reduce<number | undefined>((soonest, [, next]) => (next && next.at < (soonest ?? Infinity) ? next.at : soonest), undefined),
          score: ship.score,
          hitAt: ship.hitAt,
          firedAt: ship.firedAt,
          crew: crewOf(world, ship),
          /** Aboard, but with their station in other hands until their phone is back. */
          away: aboard(world, ship).filter((id) => !crewOf(world, ship).includes(id)),
        })),
        foes: foes.map((f) => [f.id, f.k, round(f.x), round(f.y), round(f.vx), round(f.vy), f.hp === Infinity ? 0 : f.hp]),
        bolts: bolts.map((b) => [b.id, round(b.x), round(b.y), round(b.vx), round(b.vy), b.s]),
        flashes,
      };
    },
    phone(pilot, world, { t }) {
      const { phase, until } = timeline(t);
      // The seats swap with the sky, so a thumb down as the wave turns is not let go of again.
      const { wave } = world.map;
      const seat = jobOf(world, pilot, wave);
      const swapping = phase === 'swap';
      const next = wave + 1 < WAVES && until - t < 5_000 ? jobOf(world, pilot, wave + 1) : seat;
      return {
        seat,
        big: JOBS[seat],
        note: swapping ? 'New seat!' : next !== seat ? `Next seat: ${JOBS[next]}` : `Wave ${wave + 1}/${WAVES}`,
        buzz: swapping,
      };
    },
  });
