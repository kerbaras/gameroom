import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';
import { COLS, LEVELS, PARSED, ROWS, type Parsed } from './levels';

/**
 * Peak Pals: a co-op platformer. Every level has one key and one door; the level is cleared when
 * everybody has walked through the door, and nobody can get there alone.
 *
 * The server runs the whole world in fixed steps and the TV draws what it is sent. A phone only
 * says which way its player is walking and how many times it has jumped, so a message that is
 * late, repeated or out of order cannot move anyone twice, and says when the thumb moved, so a stop
 * that arrives late still lands where the player let go. Nothing in the world kills or traps:
 * water puts you back on the last ground you stood on, a jump pressed a moment early or late still
 * counts, and a player through the door can hop back out to help.
 */

export const TICK_MS = 50;
/** Physics steps per tick; short steps keep the jump height close to the formula. */
const SUBSTEPS = 2;
const DT = TICK_MS / SUBSTEPS / 1000;
const WALK = 6; // tiles per second
const PUSH = 2.6;
const JUMP = 13.5;
const GRAVITY = 36;
const MAX_FALL = 18;
/** A jump pressed this long before landing still happens on landing. */
const JUMP_BUFFER_MS = 220;
/** A jump pressed this long after walking off an edge still happens. */
const COYOTE_MS = 140;
/** The most lateness a walk message is forgiven. */
const MAX_LAG_MS = 300;
/** How far a walk always gets to keep, in tiles, so a quick tap still goes somewhere. */
const TAP = 0.5;
export const PLAYER_W = 0.7;
export const PLAYER_H = 0.9;
export const CRATE_PUSHERS = 2;
const EPS = 1e-6;
const TOUCH = 0.08;

export const GAME_MS = 300_000;
const CLEAR_MS = 2_800;
export const COIN_POINTS = 10;
export const LEVEL_POINTS = 50;

interface Body {
  /** Centre. */
  x: number;
  /** Feet. */
  y: number;
  vy: number;
}

interface Pal extends Body {
  dir: -1 | 0 | 1;
  facing: -1 | 1;
  /** When the thumb moved to `dir`, by the phone's reading of the server clock. */
  dirAt: number;
  /** How far the player has walked under their own steam since then, in tiles. */
  run: number;
  /** The last moments of that walk, oldest first: when, and how far. */
  trail: Array<[at: number, dx: number]>;
  /** How many jumps the phone has asked for so far. */
  jumps: number;
  jumpAt: number;
  groundAt: number;
  ground: boolean;
  /** What the feet are on: a player id, 'crate', or null for the level itself. */
  on: string | null;
  /** Through the door. */
  inside: boolean;
  /** Where water puts this player back. */
  safe: [number, number];
  coins: number;
}

interface State {
  level: number;
  phase: 'play' | 'clear';
  /** When the clear banner ends. */
  until: number;
  /** Whether the level just cleared was the last one. */
  summit: boolean;
  endsAt: number;
  cleared: number;
  tickAt: number;
  pals: Record<string, Pal>;
  /** Index into the level's coins of each one still there. */
  coins: number[];
  holder: string | null;
  doorOpen: boolean;
  gateOpen: boolean;
  crate: Body | null;
  /** How many players are pushing the crate the same way. */
  pushing: number;
}

interface Rect {
  l: number;
  t: number;
  r: number;
  b: number;
  id: string | null;
}

const palRect = (p: Body, id: string): Rect => ({ l: p.x - PLAYER_W / 2, t: p.y - PLAYER_H, r: p.x + PLAYER_W / 2, b: p.y, id });
const crateRect = (c: Body): Rect => ({ l: c.x - 0.5, t: c.y - 1, r: c.x + 0.5, b: c.y, id: 'crate' });
const cellRect = (x: number, y: number): Rect => ({ l: x, t: y, r: x + 1, b: y + 1, id: null });
const overlaps = (a: Rect, b: Rect) => a.l < b.r - EPS && a.r > b.l + EPS && a.t < b.b - EPS && a.b > b.t + EPS;

function solidAt(map: Parsed, gateOpen: boolean, x: number, y: number): boolean {
  if (x < 0 || x >= COLS || y >= ROWS) return true;
  if (y < 0) return false;
  if (map.solid[y]![x]) return true;
  return !gateOpen && map.gates.some(([gx, gy]) => gx === x && gy === y);
}

/** The solid tiles around a rectangle. */
function tilesNear(map: Parsed, gateOpen: boolean, r: Rect): Rect[] {
  const out: Rect[] = [];
  for (let y = Math.floor(r.t) - 1; y <= Math.floor(r.b) + 1; y++) {
    for (let x = Math.floor(r.l) - 1; x <= Math.floor(r.r) + 1; x++) {
      if (solidAt(map, gateOpen, x, y)) out.push(cellRect(x, y));
    }
  }
  return out;
}

/**
 * How far `r` can travel along one axis before it meets something. Things it already overlaps are
 * let go of rather than fought, so two players put on the same spot simply walk apart.
 */
function sweep(r: Rect, by: number, axis: 'x' | 'y', obstacles: Rect[]): { by: number; hit: Rect | null } {
  let hit: Rect | null = null;
  for (const o of obstacles) {
    if (overlaps(r, o)) continue;
    const across = axis === 'x' ? r.t < o.b - EPS && r.b > o.t + EPS : r.l < o.r - EPS && r.r > o.l + EPS;
    if (!across) continue;
    const gap = axis === 'x' ? (by > 0 ? o.l - r.r : r.l - o.r) : by > 0 ? o.t - r.b : r.t - o.b;
    if (gap < -EPS) continue;
    const room = Math.max(0, gap);
    if (room < Math.abs(by)) {
      by = Math.sign(by) * room;
      hit = o;
    }
  }
  return { by, hit };
}

function startLevel(s: State, ctx: Ctx, level: number): void {
  const map = PARSED[level]!;
  s.level = level;
  s.phase = 'play';
  s.coins = map.coins.map((_, i) => i);
  s.holder = null;
  s.doorOpen = false;
  s.gateOpen = false;
  s.pushing = 0;
  s.crate = map.crate ? { x: map.crate[0] + 0.5, y: map.crate[1] + 1, vy: 0 } : null;
  Object.values(s.pals).forEach((p, i) => {
    const at: [number, number] = [map.spawn[0] + 0.5 + i * 0.9, map.spawn[1] + 1];
    Object.assign(p, { x: at[0], y: at[1], vy: 0, facing: 1, ground: true, on: null, inside: false, safe: at, run: 0, trail: [], jumpAt: -Infinity, groundAt: ctx.now() });
  });
  s.tickAt = ctx.now();
  ctx.setTimer('tick', TICK_MS);
}

/** Which way the crate is being pushed, and by how many. A push counts through a line of players. */
function crateShove(s: State, crate: Body): { dir: -1 | 0 | 1; count: number } {
  const counts = { [-1]: 0, [1]: 0 };
  for (const dir of [-1, 1] as const) {
    const line: Rect[] = [crateRect(crate)];
    const waiting = Object.entries(s.pals).filter(([, p]) => !p.inside && p.dir === dir);
    for (let found = true; found; ) {
      found = false;
      for (const entry of waiting) {
        const r = palRect(entry[1], entry[0]);
        const touching = line.some(
          (o) => r.t < o.b - EPS && r.b > o.t + EPS && Math.abs(dir > 0 ? o.l - r.r : r.l - o.r) <= TOUCH,
        );
        if (!touching) continue;
        line.push(r);
        waiting.splice(waiting.indexOf(entry), 1);
        counts[dir]++;
        found = true;
        break;
      }
    }
  }
  const dir = counts[1] >= CRATE_PUSHERS && !counts[-1] ? 1 : counts[-1] >= CRATE_PUSHERS && !counts[1] ? -1 : 0;
  return { dir, count: Math.max(counts[1], counts[-1]) };
}

function step(s: State, now: number): void {
  const map = PARSED[s.level]!;
  const active = Object.entries(s.pals).filter(([, p]) => !p.inside);
  const bodies = (): Rect[] => [...active.map(([id, p]) => palRect(p, id)), ...(s.crate ? [crateRect(s.crate)] : [])];

  // A gate stays open while a plate is held down, and never closes on someone standing in it.
  const everything = bodies();
  const pressed = map.plates.some(([x, y]) => everything.some((r) => overlaps(r, { l: x + 0.1, t: y + 0.5, r: x + 0.9, b: y + 1, id: null })));
  const inGate = map.gates.some(([x, y]) => everything.some((r) => overlaps(r, cellRect(x, y))));
  s.gateOpen = pressed || (s.gateOpen && inGate);

  /** How far each body moved sideways this step, for whoever stands on it. */
  const moved: Record<string, number> = {};

  if (s.crate) {
    const crate = s.crate;
    const shove = crateShove(s, crate);
    s.pushing = shove.count;
    const riders = new Set(active.filter(([, p]) => p.on === 'crate').map(([id]) => id));
    const others = active.filter(([id]) => !riders.has(id)).map(([id, p]) => palRect(p, id));
    let r = crateRect(crate);
    const dx = sweep(r, shove.dir * PUSH * DT, 'x', [...tilesNear(map, s.gateOpen, r), ...others]).by;
    crate.x += dx;
    moved.crate = dx;
    crate.vy = Math.min(MAX_FALL, crate.vy + GRAVITY * DT);
    r = crateRect(crate);
    const fall = sweep(r, crate.vy * DT, 'y', [...tilesNear(map, s.gateOpen, r), ...others]);
    crate.y += fall.by;
    if (fall.hit) crate.vy = 0;
    if (map.water.some(([x, y]) => overlaps(crateRect(crate), { l: x, t: y + 0.5, r: x + 1, b: y + 1, id: null }))) {
      // Back where it started, dropped in from above.
      Object.assign(crate, { x: map.crate![0] + 0.5, y: -1, vy: 0 });
    }
  }

  // Lowest first, so whoever is being stood on has moved before the one standing on them.
  for (const [id, p] of [...active].sort((a, b) => b[1].y - a[1].y)) {
    const solids = () => {
      const r = palRect(p, id);
      return [...tilesNear(map, s.gateOpen, r), ...bodies().filter((o) => o.id !== id)];
    };
    if (p.dir) p.facing = p.dir;
    const carry = p.on ? (moved[p.on] ?? 0) : 0;
    const dx = sweep(palRect(p, id), p.dir * WALK * DT + carry, 'x', solids()).by;
    p.x += dx;
    if (dx !== carry) {
      p.run += dx - carry;
      p.trail.push([now, dx - carry]);
      while (p.trail[0]![0] < now - 2 * MAX_LAG_MS) p.trail.shift();
    }
    moved[id] = dx;

    if (now - p.jumpAt <= JUMP_BUFFER_MS && (p.ground || now - p.groundAt <= COYOTE_MS)) {
      p.vy = -JUMP;
      p.jumpAt = -Infinity;
      p.groundAt = -Infinity;
      p.ground = false;
    }
    p.vy = Math.min(MAX_FALL, p.vy + GRAVITY * DT);
    const fall = sweep(palRect(p, id), p.vy * DT, 'y', solids());
    p.y += fall.by;
    p.ground = !!fall.hit && p.vy > 0;
    if (fall.hit) p.vy = 0;
    p.on = p.ground ? fall.hit!.id : null;
    if (p.ground) {
      p.groundAt = now;
      const under = (x: number) => !!map.solid[Math.round(p.y)]?.[Math.floor(x)];
      if (!p.on && under(p.x - PLAYER_W / 2) && under(p.x + PLAYER_W / 2)) p.safe = [p.x, p.y];
    }

    const me = palRect(p, id);
    if (map.water.some(([x, y]) => overlaps(me, { l: x, t: y + 0.5, r: x + 1, b: y + 1, id: null }))) {
      Object.assign(p, { x: p.safe[0], y: p.safe[1], vy: 0, run: 0, trail: [] });
      continue;
    }
    s.coins = s.coins.filter((i) => {
      const [x, y] = map.coins[i]!;
      if (!overlaps(me, { l: x + 0.2, t: y + 0.2, r: x + 0.8, b: y + 0.8, id: null })) return true;
      p.coins++;
      return false;
    });
    if (!s.holder && !s.doorOpen && overlaps(me, cellRect(map.key[0], map.key[1]))) s.holder = id;
    const atDoor = overlaps(me, { l: map.door[0] + 0.25, t: map.door[1], r: map.door[0] + 0.75, b: map.door[1] + 1, id: null });
    if (atDoor && s.holder === id) {
      s.holder = null;
      s.doorOpen = true;
    }
    if (atDoor && s.doorOpen && p.ground) p.inside = true;
  }
}

/**
 * Takes back the walking done since the thumb moved. The message was `lag` on its way and the TV
 * picture the player was steering by was about as old again, so they meant to stop a round trip
 * ago. A walk always keeps its first `TAP`.
 */
function unwalk(s: State, id: string, now: number, lag: number): void {
  if (s.phase !== 'play') return;
  const p = s.pals[id]!;
  const since = now - 2 * Math.min(lag, MAX_LAG_MS);
  const late = p.trail.reduce((sum, [at, dx]) => (at > since ? sum + dx : sum), 0);
  const back = Math.sign(late) * Math.min(Math.abs(late), Math.max(0, Math.abs(p.run) - TAP));
  if (Math.abs(back) <= EPS) return;
  // Walking on is what took them through the door, so they are back outside it.
  p.inside = false;
  shift(s, id, -back);
}

/** Slides a player sideways as far as there is room, along with anyone standing on them. */
function shift(s: State, id: string, by: number): void {
  const p = s.pals[id]!;
  const r = palRect(p, id);
  const others = Object.entries(s.pals).filter(([o, pal]) => o !== id && !pal.inside);
  const solids = [...tilesNear(PARSED[s.level]!, s.gateOpen, { ...r, l: Math.min(r.l, r.l + by), r: Math.max(r.r, r.r + by) }), ...others.map(([o, pal]) => palRect(pal, o)), ...(s.crate ? [crateRect(s.crate)] : [])];
  const dx = sweep(r, by, 'x', solids).by;
  p.x += dx;
  for (const [o, pal] of others) if (pal.on === id) shift(s, o, dx);
}

const scores = (s: State) =>
  Object.fromEntries(Object.entries(s.pals).map(([id, p]) => [id, p.coins * COIN_POINTS + s.cleared * LEVEL_POINTS]));

/** Moves on once everyone still playing is through the door. */
function checkCleared(s: State, ctx: Ctx): void {
  const pals = Object.values(s.pals);
  if (s.phase !== 'play' || !pals.length || !pals.every((p) => p.inside)) return;
  s.phase = 'clear';
  s.cleared++;
  s.summit = s.level + 1 === LEVELS.length;
  s.until = ctx.setTimer('next', CLEAR_MS);
  ctx.clearTimer('tick');
}

const round = (v: number) => Math.round(v * 100) / 100;

export const peakPals = defineGame({
  id: 'peak-pals',
  name: 'Peak Pals',
  blurb: 'Climb together: one key, one door, and nobody gets there alone.',
  minPlayers: 2,
  maxPlayers: 8,
  /** Which way the player is walking, since when by the server clock, and how many jumps they have asked for since the game began. */
  input: z.object({ dir: z.union([z.literal(-1), z.literal(0), z.literal(1)]), jumps: z.number().int().min(0), at: z.number().finite() }),

  init(ctx, players): State {
    const s: State = {
      level: 0,
      phase: 'play',
      until: 0,
      summit: false,
      endsAt: ctx.setTimer('time', GAME_MS),
      cleared: 0,
      tickAt: ctx.now(),
      pals: Object.fromEntries(
        players.map((p) => [
          p.id,
          { x: 0, y: 0, vy: 0, dir: 0, dirAt: 0, run: 0, trail: [], facing: 1, jumps: 0, jumpAt: -Infinity, groundAt: 0, ground: true, on: null, inside: false, safe: [0, 0], coins: 0 } satisfies Pal,
        ]),
      ),
      coins: [],
      holder: null,
      doorOpen: false,
      gateOpen: false,
      crate: null,
      pushing: 0,
    };
    startLevel(s, ctx, 0);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    const p = s.pals[playerId];
    if (!p) return;
    const now = ctx.now();
    const at = Math.min(input.at, now);
    // A walk message older than the last one acted on has been overtaken.
    if (at >= p.dirAt) {
      p.dirAt = at;
      if (input.dir !== p.dir) {
        unwalk(s, playerId, now, now - at);
        Object.assign(p, { dir: input.dir, run: 0, trail: [] });
      }
    }
    if (input.jumps <= p.jumps) return;
    p.jumps = input.jumps;
    if (!p.inside) p.jumpAt = now;
    else if (s.phase === 'play') {
      // A jump hops back out of the door, for when a friend still needs a hand.
      const [x, y] = PARSED[s.level]!.door;
      Object.assign(p, { inside: false, x: x + 0.5, y: y + 1, vy: -JUMP, run: 0, trail: [], ground: false, on: null, groundAt: -Infinity });
    }
  },

  onTimer(s, ctx, name) {
    if (name === 'time') ctx.end(scores(s));
    else if (name === 'next') {
      if (s.level + 1 < LEVELS.length) startLevel(s, ctx, s.level + 1);
      else ctx.end(scores(s));
    } else if (name === 'tick' && s.phase === 'play') {
      // A timer that fired late is made up for, within reason.
      const now = ctx.now();
      const ticks = Math.min(4, Math.max(1, Math.round((now - s.tickAt) / TICK_MS)));
      s.tickAt = now;
      for (let i = 0; i < ticks * SUBSTEPS; i++) step(s, now);
      ctx.setTimer('tick', TICK_MS);
      checkCleared(s, ctx);
    }
  },

  onLeave(s, ctx, playerId) {
    delete s.pals[playerId];
    if (s.holder === playerId) s.holder = null;
    for (const p of Object.values(s.pals)) if (p.on === playerId) p.on = null;
    // Every level takes two, so one player left on their own is the end of the climb.
    checkCleared(s, ctx);
    if (Object.keys(s.pals).length < 2) ctx.end(scores(s));
  },

  tvView: (s) => ({
    level: s.level,
    phase: s.phase,
    until: s.until,
    summit: s.summit,
    endsAt: s.endsAt,
    cleared: s.cleared,
    coins: s.coins,
    holder: s.holder,
    doorOpen: s.doorOpen,
    gateOpen: s.gateOpen,
    crate: s.crate ? ([round(s.crate.x), round(s.crate.y)] as [number, number]) : null,
    pushing: s.pushing,
    pals: Object.fromEntries(
      Object.entries(s.pals).map(([id, p]) => [
        id,
        { x: round(p.x), y: round(p.y), facing: p.facing, pose: p.inside ? 'inside' : !p.ground ? 'jump' : p.dir ? 'walk' : 'idle', coins: p.coins } as const,
      ]),
    ),
  }),

  padView: (s, playerId) => {
    const p = s.pals[playerId];
    return {
      level: s.level,
      phase: s.phase,
      endsAt: s.endsAt,
      dir: p?.dir ?? 0,
      jumps: p?.jumps ?? 0,
      coins: p?.coins ?? 0,
      inside: !!p?.inside,
      hasKey: s.holder === playerId,
      keyTaken: s.holder !== null,
      doorOpen: s.doorOpen,
    };
  },
});
