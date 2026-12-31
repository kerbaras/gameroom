import { game, hold, type World } from '@tapup/engine';

export const ROUNDS = 3;
const READY_MS = 3_500;
/** The winner's lap of honour before the next round. */
const OVER_MS = 3_000;
/** How often the TV gets the buddies' new places; it glides between them. */
export const TICK_MS = 50;
const STEP_MS = 10;
const DT = STEP_MS / 1000;

/** Lengths are in arenas: the floor starts as a disc of radius 1 around (0, 0). */
export const BUDDY_R = 0.13;
const SPAWN_R = 0.62;
/** One full turn of the arrow. */
export const SPIN_MS = 2_200;
/** Holding this long is a full charge. */
export const CHARGE_MS = 1_100;
/** A buddy held this long launches itself, so a lost "let go" never leaves anyone stuck. */
export const HOLD_MAX_MS = 2_600;
const MIN_SPEED = 0.75;
const MAX_SPEED = 2.5;
/** A level is a float: how much it slows a slide, and how wide the hole in its middle is. */
interface Rink {
  /** Share of speed lost each second to the floor. */
  drag: number;
  /** The radius of the hole in the middle, as a share of the floor's own: it closes as the floor shrinks. */
  hole: number;
}

export const LEVELS: Array<{ id: string; name: string; is: Rink }> = [
  { id: 'float', name: 'Float', is: { drag: 2.2, hole: 0 } },
  // Ice hardly slows anyone: a ram carries both buddies more than twice as far.
  { id: 'ice', name: 'Ice Floe', is: { drag: 0.9, hole: 0 } },
  // A ring: a way off the float is never far, on either side.
  { id: 'donut', name: 'Donut', is: { drag: 2.2, hole: 0.3 } },
];
/** Above 1: bumpers give back more than they take, which is what sends buddies flying. */
const BOUNCE = 1.25;
/** A touch slower than this is a nudge, not a bump. */
const BUMP_MIN = 0.35;
/** Whoever bumped a buddy this recently gets the credit when it falls. */
const CREDIT_MS = 4_000;
/** The floor holds, then shrinks to a stool, then to nothing: every round ends. */
const HOLD_MS = 9_000;
const SHRINK_MS = 24_000;
const SMALL_R = 0.34;
const LAST_MS = 9_000;
const LAST_R = 0.04;
/** Past the floor's last moment: nobody can still be standing. */
const CAP_MS = HOLD_MS + SHRINK_MS + LAST_MS + 60_000;

/** The floor's radius `ms` into a round. */
export function floorAt(ms: number): number {
  if (ms <= HOLD_MS) return 1;
  if (ms <= HOLD_MS + SHRINK_MS) return 1 - ((ms - HOLD_MS) / SHRINK_MS) * (1 - SMALL_R);
  return Math.max(LAST_R, SMALL_R - ((ms - HOLD_MS - SHRINK_MS) / LAST_MS) * (SMALL_R - LAST_R));
}

/** Where a buddy's arrow points (radians, 0 is right, growing clockwise on screen) at server time `at`. */
export const aimAt = (b: { base: number; spin: number }, startsAt: number, at: number): number =>
  b.base + (b.spin * (at - startsAt) * 2 * Math.PI) / SPIN_MS;

/** 0..1: how hard a launch is after holding for `ms`. */
export const powerOf = (ms: number): number => Math.min(1, Math.max(0, ms / CHARGE_MS));

/** Every time in here is in ms since the round started. */
interface Buddy {
  x: number;
  y: number;
  vx: number;
  vy: number;
  base: number;
  spin: 1 | -1;
  /** Charging since. */
  charge: number | null;
  /** Fell off at. */
  out: number | null;
  /** The last buddy to bump this one, and when. */
  hitBy: string | null;
  hitAt: number;
  /** This round's points. */
  score: number;
}

/** A collision worth showing: when, where and how hard (closing speed). */
export type Bump = [at: number, x: number, y: number, speed: number];

/** The float, and what has happened on it this round. */
interface Float {
  /** Where the ring everyone starts on begins, so seats differ each round. */
  turn: number;
  /** Where each seat's arrow starts. */
  aims: number[];
  /** Who was last standing; several when the last ones fell together. Empty until the round is decided. */
  winners: string[];
  /** The last ones fell together. It stays a tie when one of them then leaves. */
  tie: boolean;
  decidedAt: number | null;
  /** How many buddies left the room during play; they still count as outlasted. */
  gone: number;
  /** The level's float, for the TV to draw. A round begun before floats had levels has neither: it is the first one. */
  ice?: boolean;
  hole?: number;
  /** Who knocked whom off, newest last. */
  kos: Array<{ at: number; by: string | null; who: string }>;
  bumps: Bump[];
}

type Arena = World<Float, Buddy>;

function launch(b: Buddy, at: number): void {
  if (b.charge === null) return;
  const speed = MIN_SPEED + (MAX_SPEED - MIN_SPEED) * powerOf(at - b.charge);
  const aim = aimAt(b, 0, at);
  b.charge = null;
  // A launch on top of a slide never ends faster than the quicker of the two, so tapping cannot outrun a full charge.
  const most = Math.max(speed, Math.hypot(b.vx, b.vy));
  b.vx += Math.cos(aim) * speed;
  b.vy += Math.sin(aim) * speed;
  const fast = Math.hypot(b.vx, b.vy) / most;
  if (fast > 1) {
    b.vx /= fast;
    b.vy /= fast;
  }
}

const standing = ({ bodies }: Arena) => Object.entries(bodies).filter(([, b]) => b.out === null);

function move(arena: Arena, now: number, drag: number): void {
  const live = standing(arena);
  const slow = Math.exp(-drag * DT);
  for (const [, b] of live) {
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    b.vx *= slow;
    b.vy *= slow;
  }
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const [aId, a] = live[i]!;
      const [bId, b] = live[j]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const gap = Math.hypot(dx, dy);
      if (gap >= 2 * BUDDY_R) continue;
      // Two buddies on one spot part along a fixed line.
      const nx = gap > 1e-6 ? dx / gap : 1;
      const ny = gap > 1e-6 ? dy / gap : 0;
      const overlap = (2 * BUDDY_R - gap) / 2;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;
      const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (closing <= 0) continue;
      const push = ((1 + BOUNCE) / 2) * closing;
      a.vx -= nx * push;
      a.vy -= ny * push;
      b.vx += nx * push;
      b.vy += ny * push;
      if (closing < BUMP_MIN) continue;
      a.hitBy = bId;
      b.hitBy = aId;
      a.hitAt = b.hitAt = now;
      arena.map.bumps.push([now, (a.x + b.x) / 2, (a.y + b.y) / 2, closing]);
    }
  }
}

/** Decides the round once at most one buddy is left; `fell` are those who went off in this step. */
function settle(arena: Arena, now: number, fell: string[]): void {
  const { map, bodies } = arena;
  const left = standing(arena);
  if (left.length > 1) return;
  map.winners = left.length ? left.map(([id]) => id) : fell;
  map.tie = map.winners.length > 1;
  map.decidedAt = now;
  for (const [, b] of left) {
    b.score += Object.keys(bodies).length + map.gone - 1;
    b.charge = null;
  }
}

function step(arena: Arena, t: number, rink: Rink): void {
  const { map, bodies } = arena;
  // The float holds still for the winner's lap of honour.
  if (map.decidedAt !== null) return;
  const now = t + STEP_MS;
  for (const [, b] of standing(arena)) if (b.charge !== null && now - b.charge >= HOLD_MAX_MS) launch(b, b.charge + HOLD_MAX_MS);
  move(arena, now, rink.drag);

  const floor = floorAt(now);
  const live = standing(arena);
  const before = Object.keys(bodies).length + map.gone - live.length;
  const fell = live.filter(([, b]) => {
    const far = Math.hypot(b.x, b.y);
    return far > floor || far < floor * rink.hole;
  });
  for (const [id, b] of fell) {
    b.out = now;
    b.charge = null;
    // A point for everyone you outlasted, and one for whoever sent you off.
    b.score += before;
    const by = b.hitBy && b.hitBy in bodies && now - b.hitAt <= CREDIT_MS ? b.hitBy : null;
    if (by !== null) bodies[by]!.score += 1;
    map.kos.push({ at: now, by, who: id });
  }
  map.bumps = map.bumps.filter((bump) => now - bump[0] < 1_000);
  settle(arena, now, fell.map(([id]) => id));
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export const bumperBuddies = game({
  id: 'bumper-buddies',
  name: 'Bumper Buddies',
  blurb: 'Your arrow never stops turning. Hold to charge, let go to ram. Last one on the float wins.',
  players: [2, 8],
})
  .levels(LEVELS)
  .world((rink) => ({
    map: (rng): Float => ({
      turn: rng() * 2 * Math.PI,
      aims: Array.from({ length: 8 }, () => rng() * 2 * Math.PI),
      winners: [],
      tie: false,
      decidedAt: null,
      gone: 0,
      ice: rink.drag < LEVELS[0]!.is.drag,
      hole: rink.hole,
      kos: [],
      bumps: [],
    }),
    spawn(i, count, { turn, aims }): Buddy {
      const a = turn + (i / count) * 2 * Math.PI;
      return {
        x: Math.cos(a) * SPAWN_R,
        y: Math.sin(a) * SPAWN_R,
        vx: 0,
        vy: 0,
        base: aims[i]!,
        spin: i % 2 ? -1 : 1,
        charge: null,
        out: null,
        hitBy: null,
        hitAt: 0,
        score: 0,
      };
    },
    leave(arena, playerId, { t }) {
      const { map } = arena;
      delete arena.bodies[playerId];
      // Nobody on the TV is named after a player who is no longer in the room.
      map.winners = map.winners.filter((id) => id !== playerId);
      map.kos = map.kos.filter((ko) => ko.who !== playerId).map((ko) => (ko.by === playerId ? { ...ko, by: null } : ko));
      if (map.decidedAt !== null) return;
      map.gone++;
      // During the countdown the round is decided on its first step.
      if (t >= 0) settle(arena, t, []);
    },
    physics: { stepMs: STEP_MS, viewMs: TICK_MS, step: (arena, t) => step(arena, t, rink) },
  }))
  .round({ count: ROUNDS, readyMs: READY_MS, playMs: CAP_MS, outroMs: OVER_MS, score: (b) => b.score, over: ({ map }) => map.decidedAt !== null })
  .control('charge', hold('Hold to charge', 'Let go to ram', { fullMs: CHARGE_MS, mostMs: HOLD_MAX_MS }), (b, held, { map }, { t, madeAt }) => {
    if (b.out !== null || map.decidedAt !== null) return;
    // Dated when the phone made it, so a late one still points where the arrow pointed then.
    if (held) {
      // A finger already down at "Bump!" starts charging right then.
      b.charge ??= Math.max(madeAt, 0);
    } else if (madeAt < 0) {
      b.charge = null;
    } else {
      launch(b, Math.max(madeAt, b.charge ?? madeAt));
    }
  })
  .build({
    tv({ map, bodies }, { startsAt, t, round }, scores) {
      const time = (at: number | null) => (at === null ? null : startsAt + at);
      return {
        phase: map.decidedAt !== null ? ('over' as const) : t > 0 ? ('play' as const) : ('ready' as const),
        round,
        startsAt,
        /** When the positions below were true. */
        at: startsAt + (map.decidedAt ?? t),
        buddies: Object.fromEntries(
          Object.entries(bodies).map(([id, b]) => [
            id,
            { x: round3(b.x), y: round3(b.y), base: round3(b.base), spin: b.spin, charge: time(b.charge), out: time(b.out), hit: b.hitAt ? time(b.hitAt) : null },
          ]),
        ),
        scores,
        ice: map.ice ?? false,
        /** The radius of the hole in the float, as a share of the float's. */
        hole: map.hole ?? 0,
        winners: map.winners,
        tie: map.tie,
        kos: map.kos.map((ko) => ({ ...ko, at: startsAt + ko.at })),
        bumps: map.bumps.map(([at, x, y, speed]): Bump => [startsAt + at, round3(x), round3(y), round3(speed)]),
      };
    },
    phone(b, { map, bodies }) {
      const won = map.winners.some((id) => bodies[id] === b);
      if (won && map.tie) return { big: 'Tie!', done: true, buzz: true };
      if (b.out !== null) return { big: 'Splash!', note: 'You are out', done: true, buzz: true };
      return won ? { big: 'You won!' } : {};
    },
  });
