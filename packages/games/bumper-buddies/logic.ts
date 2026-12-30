import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';

export const ROUNDS = 3;
const READY_MS = 3_500;
/** The winner's lap of honour before the next round. */
const OVER_MS = 3_000;
export const TICK_MS = 50;
const SUBSTEPS = 5;
const DT = TICK_MS / SUBSTEPS / 1000;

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
/** Share of speed lost each second to the floor. */
const DRAG = 2.2;
/** Above 1: bumpers give back more than they take, which is what sends buddies flying. */
const BOUNCE = 1.25;
/** A touch slower than this is a nudge, not a bump. */
const BUMP_MIN = 0.35;
/** Whoever bumped a buddy this recently gets the credit when it falls. */
const CREDIT_MS = 4_000;
/**
 * A press or a release may be dated this far back, so one made in time on the phone still points
 * where the arrow pointed then when the internet delivers it late.
 */
export const GRACE_MS = 350;

/** The floor holds, then shrinks to a stool, then to nothing: every round ends. */
const HOLD_MS = 9_000;
const SHRINK_MS = 24_000;
const SMALL_R = 0.34;
const LAST_MS = 9_000;
const LAST_R = 0.04;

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

interface Buddy {
  x: number;
  y: number;
  vx: number;
  vy: number;
  base: number;
  spin: 1 | -1;
  /** Charging since this server time. */
  charge: number | null;
  /** Fell off at this server time. */
  out: number | null;
  /** The last buddy to bump this one, and when. */
  hitBy: string | null;
  hitAt: number;
}

/** A collision worth showing: when, where and how hard (closing speed). */
export type Bump = [at: number, x: number, y: number, speed: number];

interface State {
  ids: string[];
  phase: 'ready' | 'play' | 'over';
  round: number;
  /** When this round's play starts. */
  startsAt: number;
  /** When the phase after `over` begins. */
  nextAt: number;
  tickAt: number;
  buddies: Record<string, Buddy>;
  scores: Record<string, number>;
  /** Who was last standing this round; several when the last ones fell together. */
  winners: string[];
  /** How many buddies left the room during this round; they still count as outlasted. */
  gone: number;
  /** Who knocked whom off this round, newest last. */
  kos: Array<{ at: number; by: string | null; who: string }>;
  bumps: Bump[];
}

function startRound(s: State, ctx: Ctx): void {
  const now = ctx.now();
  s.phase = 'ready';
  s.round++;
  s.startsAt = now + READY_MS;
  s.winners = [];
  s.gone = 0;
  s.kos = [];
  s.bumps = [];
  // Everyone starts on a ring, in a different seat each round.
  const turn = ctx.rng() * 2 * Math.PI;
  s.buddies = Object.fromEntries(
    s.ids.map((id, i) => {
      const a = turn + (i / s.ids.length) * 2 * Math.PI;
      const buddy: Buddy = {
        x: Math.cos(a) * SPAWN_R,
        y: Math.sin(a) * SPAWN_R,
        vx: 0,
        vy: 0,
        base: ctx.rng() * 2 * Math.PI,
        spin: i % 2 ? -1 : 1,
        charge: null,
        out: null,
        hitBy: null,
        hitAt: 0,
      };
      return [id, buddy];
    }),
  );
  ctx.setTimer('go', READY_MS);
}

function launch(s: State, b: Buddy, at: number): void {
  if (b.charge === null) return;
  const speed = MIN_SPEED + (MAX_SPEED - MIN_SPEED) * powerOf(at - b.charge);
  const aim = aimAt(b, s.startsAt, at);
  b.charge = null;
  b.vx += Math.cos(aim) * speed;
  b.vy += Math.sin(aim) * speed;
  const fast = Math.hypot(b.vx, b.vy) / (MAX_SPEED * 1.2);
  if (fast > 1) {
    b.vx /= fast;
    b.vy /= fast;
  }
}

const standing = (s: State) => s.ids.filter((id) => s.buddies[id]!.out === null);

function physics(s: State, now: number): void {
  const live = standing(s).map((id) => [id, s.buddies[id]!] as const);
  const slow = Math.exp(-DRAG * DT);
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
      s.bumps.push([now, (a.x + b.x) / 2, (a.y + b.y) / 2, closing]);
    }
  }
}

/** Ends the round once at most one buddy is left; `fell` are those who went off in this tick. */
function settle(s: State, ctx: Ctx, fell: string[]): void {
  const left = standing(s);
  if (left.length > 1) return;
  const now = ctx.now();
  s.winners = left.length ? left : fell;
  for (const id of left) s.scores[id]! += s.ids.length + s.gone - 1;
  for (const b of Object.values(s.buddies)) b.charge = null;
  s.phase = 'over';
  ctx.clearTimer('tick');
  s.nextAt = ctx.setTimer('next', OVER_MS);
  s.tickAt = now;
}

function tick(s: State, ctx: Ctx): void {
  const now = ctx.now();
  // A stalled server catches up instead of slowing the game down.
  const ticks = Math.min(4, Math.max(1, Math.round((now - s.tickAt) / TICK_MS)));
  s.tickAt = now;
  for (const id of standing(s)) {
    const b = s.buddies[id]!;
    if (b.charge !== null && now - b.charge >= HOLD_MAX_MS) launch(s, b, b.charge + HOLD_MAX_MS);
  }
  for (let i = 0; i < ticks * SUBSTEPS; i++) physics(s, now);

  const floor = floorAt(now - s.startsAt);
  const before = s.ids.length + s.gone - standing(s).length;
  const fell = standing(s).filter((id) => Math.hypot(s.buddies[id]!.x, s.buddies[id]!.y) > floor);
  for (const id of fell) {
    const b = s.buddies[id]!;
    b.out = now;
    b.charge = null;
    // A point for everyone you outlasted, and one for whoever sent you off.
    s.scores[id]! += before;
    const by = b.hitBy && now - b.hitAt <= CREDIT_MS ? b.hitBy : null;
    if (by !== null && by in s.scores) s.scores[by]! += 1;
    s.kos.push({ at: now, by, who: id });
  }
  s.bumps = s.bumps.filter((bump) => now - bump[0] < 1_000);
  settle(s, ctx, fell);
  if (s.phase === 'play') ctx.setTimer('tick', TICK_MS);
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export const bumperBuddies = defineGame({
  id: 'bumper-buddies',
  name: 'Bumper Buddies',
  blurb: 'Your arrow never stops turning. Hold to charge, let go to ram. Last one on the float wins.',
  minPlayers: 2,
  maxPlayers: 8,
  /** The finger went down or came up, and when, on the server clock as the phone knows it. */
  input: z.object({ hold: z.boolean(), at: z.number().finite() }),

  init(ctx, players): State {
    const s: State = {
      ids: players.map((p) => p.id),
      phase: 'ready',
      round: 0,
      startsAt: 0,
      nextAt: 0,
      tickAt: ctx.now(),
      buddies: {},
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      winners: [],
      gone: 0,
      kos: [],
      bumps: [],
    };
    startRound(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    const b = s.buddies[playerId];
    if (!b || b.out !== null || s.phase === 'over') return;
    const now = ctx.now();
    // The phone's own time is trusted only within the grace window.
    const at = Math.min(now, Math.max(now - GRACE_MS, input.at));
    if (input.hold) {
      // A finger already down at "Bump!" starts charging right then.
      if (b.charge === null) b.charge = Math.max(at, s.startsAt);
    } else if (s.phase === 'play') {
      launch(s, b, Math.max(at, b.charge ?? at));
    } else {
      b.charge = null;
    }
  },

  onTimer(s, ctx, name) {
    if (name === 'go') {
      s.phase = 'play';
      s.tickAt = ctx.now();
      ctx.setTimer('tick', TICK_MS);
    } else if (name === 'tick') {
      if (s.phase === 'play') tick(s, ctx);
    } else if (name === 'next') {
      if (s.round >= ROUNDS || s.ids.length < 2) ctx.end(s.scores);
      else startRound(s, ctx);
    }
  },

  onLeave(s, ctx, playerId) {
    s.ids = s.ids.filter((id) => id !== playerId);
    delete s.buddies[playerId];
    delete s.scores[playerId];
    if (s.phase !== 'play') return;
    s.gone += 1;
    settle(s, ctx, []);
  },

  tvView: (s) => ({
    phase: s.phase,
    round: s.round,
    startsAt: s.startsAt,
    nextAt: s.nextAt,
    /** When the positions below were true. */
    at: s.tickAt,
    buddies: Object.fromEntries(
      Object.entries(s.buddies).map(([id, b]) => [
        id,
        { x: round3(b.x), y: round3(b.y), base: round3(b.base), spin: b.spin, charge: b.charge, out: b.out, hit: b.hitAt || null },
      ]),
    ),
    scores: s.scores,
    winners: s.winners,
    kos: s.kos,
    bumps: s.bumps.map(([at, x, y, speed]): Bump => [at, round3(x), round3(y), round3(speed)]),
  }),

  padView(s, playerId) {
    const b = s.buddies[playerId];
    return {
      phase: s.phase,
      round: s.round,
      startsAt: s.startsAt,
      base: b ? round3(b.base) : 0,
      spin: b?.spin ?? 1,
      charge: b?.charge ?? null,
      out: b ? b.out !== null : true,
      won: s.winners.includes(playerId),
      left: standing(s).length,
      score: s.scores[playerId] ?? 0,
    };
  },
});
