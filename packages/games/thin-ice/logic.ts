import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';

export const ROUNDS = 3;
const READY_MS = 4_500;
/** The launch card covers the first second or so of the first round. */
const NEXT_READY_MS = 3_200;
/** Lets the TV show the last splash and the points before the ice freezes over again. */
const OUTRO_MS = 3_600;
/** Shortest time between two hops of one skater. */
export const HOP_MS = 240;
/** Standing still this long cracks the tile once more. */
export const STAND_MS = 1_800;
/** Cracks a tile takes before it starts to break up. */
export const CRACKS = 3;
/** From the last crack until the tile is gone. */
export const BREAK_MS = 900;
/**
 * A move may be dated this far back, and a tile drops its skater this long after it is gone: a hop made in
 * time on the phone counts even when the internet delivers it late.
 */
export const LAG_MS = 350;
/** Falls this close together look like one to the room, so they count as a tie. */
const TIE_MS = 50;
export const STOMP_MS = 3_000;
/** The spring thaw: after this long the ice goes on its own, outside in, so a round always ends. */
export const THAW_AFTER_MS = 20_000;
const THAW_GAP_MS = [650, 260] as const;
const THROW_FIRST_MS = 1_500;
export const THROW_MS = 4_000;
export const BALL_MS = 900;

export const GOES = ['left', 'right', 'up', 'down', 'tap'] as const;
export type Go = (typeof GOES)[number];
export type Dir = Exclude<Go, 'tap'>;
const STEP: Record<Dir, [dx: number, dy: number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

export interface Tile {
  cracks: number;
  /** Server ms at which the tile is gone; 0 while it still holds. */
  goneAt: number;
}

/** The last thing a skater did or had done to them; the TV animates it once per `n`. */
export interface Move {
  n: number;
  /** `teeter` is a hop with nowhere to land. */
  kind: 'none' | 'hop' | 'leap' | 'shoved' | 'teeter';
  dir: Dir;
}

export interface Skater {
  x: number;
  y: number;
  move: Move;
  /** Server ms of the last stomp; 0 before the first. */
  stompAt: number;
  /** When the skater went through the ice; 0 while dry. */
  fellAt: number;
  /** Knocked in by another skater rather than let down by the ice. */
  shoved: boolean;
  /** From when a skater in the water may throw the next snowball. */
  throwAt: number;
  score: number;
  /** Points from the round being shown, set when it ends. */
  won: number;
}

export interface Ball {
  n: number;
  by: string;
  x: number;
  y: number;
  landAt: number;
}

interface State {
  round: number;
  startsAt: number;
  /** When the ice starts to go by itself. */
  thawAt: number;
  /** When the round was decided; 0 while it is on. */
  overAt: number;
  cols: number;
  rows: number;
  tiles: Tile[];
  skaters: Record<string, Skater>;
  /** Per skater: when they last hopped, and a swipe that came during the hop. */
  hops: Record<string, { at: number; next: Dir | null }>;
  balls: Ball[];
  thrown: number;
}

type Timers = Pick<Ctx, 'now' | 'setTimer' | 'clearTimer'>;

/** The rink for a number of players: about nine tiles each, never cramped. */
export function rinkFor(players: number): { cols: number; rows: number } {
  if (players <= 2) return { cols: 7, rows: 5 };
  if (players <= 4) return { cols: 8, rows: 5 };
  if (players <= 6) return { cols: 9, rows: 6 };
  return { cols: 10, rows: 6 };
}

/** Starting tiles, evenly round the ring one in from the edge. */
export function spawns(count: number, cols: number, rows: number): Array<{ x: number; y: number }> {
  const ring: Array<{ x: number; y: number }> = [];
  for (let x = 1; x < cols - 1; x++) ring.push({ x, y: 1 });
  for (let y = 2; y < rows - 1; y++) ring.push({ x: cols - 2, y });
  for (let x = cols - 3; x >= 1; x--) ring.push({ x, y: rows - 2 });
  for (let y = rows - 3; y >= 2; y--) ring.push({ x: 1, y });
  return Array.from({ length: count }, (_, i) => ring[Math.floor((i * ring.length) / count)]!);
}

const tileAt = (s: State, x: number, y: number): Tile | undefined =>
  x < 0 || y < 0 || x >= s.cols || y >= s.rows ? undefined : s.tiles[y * s.cols + x];
const holds = (tile: Tile | undefined, at: number): boolean => !!tile && (tile.goneAt === 0 || at <= tile.goneAt);
const dry = (s: State): Array<[string, Skater]> => Object.entries(s.skaters).filter(([, k]) => k.fellAt === 0);
const skaterOn = (s: State, x: number, y: number) => dry(s).find(([, k]) => k.x === x && k.y === y);

function freeze(s: State, ctx: Ctx, readyMs: number): void {
  const ids = Object.keys(s.skaters);
  Object.assign(s, rinkFor(ids.length));
  s.tiles = Array.from({ length: s.cols * s.rows }, () => ({ cracks: 0, goneAt: 0 }));
  s.startsAt = ctx.now() + readyMs;
  s.thawAt = s.startsAt + THAW_AFTER_MS;
  s.overAt = 0;
  s.balls = [];
  s.hops = {};
  const places = spawns(ids.length, s.cols, s.rows);
  // Everyone moves along one place a round, so nobody keeps the same corner.
  ids.forEach((id, i) => {
    const k = s.skaters[id]!;
    Object.assign(k, places[(i + s.round) % ids.length], { stompAt: 0, fellAt: 0, shoved: false, throwAt: 0, won: 0 });
    k.move = { n: k.move.n + 1, kind: 'none', dir: 'down' };
    s.hops[id] = { at: 0, next: null };
    ctx.setTimer(`stand:${id}`, readyMs + STAND_MS);
  });
  ctx.setTimer('thaw', readyMs + THAW_AFTER_MS);
}

function breakUp(s: State, ctx: Timers, i: number): void {
  const tile = s.tiles[i]!;
  if (tile.goneAt) return;
  tile.cracks = CRACKS;
  tile.goneAt = ctx.now() + BREAK_MS;
  ctx.setTimer(`gone:${i}`, BREAK_MS + LAG_MS);
}

function crack(s: State, ctx: Timers, x: number, y: number): void {
  const tile = tileAt(s, x, y);
  if (!tile || tile.goneAt) return;
  if (++tile.cracks >= CRACKS) breakUp(s, ctx, y * s.cols + x);
}

/** Ends the round once at most one skater is dry: a point for every player each one outlasted. */
function settle(s: State, ctx: Timers): void {
  if (s.overAt || dry(s).length > 1) return;
  s.overAt = ctx.now();
  const all = Object.values(s.skaters);
  const until = (k: Skater) => k.fellAt || Infinity;
  for (const k of all) {
    k.won = all.filter((other) => until(other) < until(k)).length;
    k.score += k.won;
  }
  ctx.clearTimer('thaw');
  for (const [id, k] of Object.entries(s.skaters)) {
    ctx.clearTimer(`stand:${id}`);
    ctx.clearTimer(`hop:${id}`);
    const tile = tileAt(s, k.x, k.y);
    // Whoever is left keeps the ice under their feet.
    if (!k.fellAt && tile?.goneAt) Object.assign(tile, { cracks: CRACKS - 1, goneAt: 0 });
  }
  ctx.setTimer('next', OUTRO_MS);
}

function splash(ctx: Timers, id: string, k: Skater, shoved: boolean, now = ctx.now()): void {
  k.fellAt = now;
  k.shoved = shoved;
  k.throwAt = k.fellAt + THROW_FIRST_MS;
  ctx.clearTimer(`stand:${id}`);
  ctx.clearTimer(`hop:${id}`);
}

function land(s: State, ctx: Timers, id: string, k: Skater, x: number, y: number): void {
  k.x = x;
  k.y = y;
  crack(s, ctx, x, y);
  ctx.setTimer(`stand:${id}`, STAND_MS);
}

/** Pushes whoever stands on a tile one along, and whoever is there one further. Over open water they fall in. */
function shove(s: State, ctx: Timers, x: number, y: number, dir: Dir, at: number): void {
  const hit = skaterOn(s, x, y);
  if (!hit) return;
  const [id, k] = hit;
  const [dx, dy] = STEP[dir];
  k.move = { n: k.move.n + 1, kind: 'shoved', dir };
  if (!holds(tileAt(s, x + dx, y + dy), at)) {
    k.x = x + dx;
    k.y = y + dy;
    return splash(ctx, id, k, true);
  }
  shove(s, ctx, x + dx, y + dy, dir, at);
  land(s, ctx, id, k, x + dx, y + dy);
}

/** A hop to the next tile, or a leap over a hole one tile wide. */
function hop(s: State, ctx: Timers, id: string, k: Skater, dir: Dir, at: number): void {
  const [dx, dy] = STEP[dir];
  const reach = [1, 2].find((n) => holds(tileAt(s, k.x + dx * n, k.y + dy * n), at));
  s.hops[id] = { at, next: null };
  k.move = { n: k.move.n + 1, kind: reach === 1 ? 'hop' : reach === 2 ? 'leap' : 'teeter', dir };
  if (!reach) return;
  const [x, y] = [k.x + dx * reach, k.y + dy * reach];
  shove(s, ctx, x, y, dir, at);
  land(s, ctx, id, k, x, y);
  settle(s, ctx);
}

/** Someone in the water lobs a snowball at the tile of a dry skater or right next to one. */
function lob(s: State, ctx: Ctx, id: string, k: Skater): void {
  const now = ctx.now();
  const near = dry(s)
    .flatMap(([, d]) => [[0, 0], ...Object.values(STEP)].map(([dx, dy]) => ({ x: d.x + dx!, y: d.y + dy! })))
    .filter(({ x, y }) => tileAt(s, x, y)?.goneAt === 0);
  const target = near[Math.floor(ctx.rng() * near.length)];
  if (!target) return;
  k.throwAt = now + THROW_MS;
  const n = ++s.thrown;
  s.balls.push({ n, by: id, ...target, landAt: ctx.setTimer(`ball:${n}`, BALL_MS) });
}

/** Breaks one of the tiles farthest from the middle, then waits a little less for the next. */
function thaw(s: State, ctx: Ctx): void {
  const [cx, cy] = [(s.cols - 1) / 2, (s.rows - 1) / 2];
  const far = s.tiles
    .map((tile, i) => ({ tile, i, d: Math.max(Math.abs((i % s.cols) - cx) / cx, Math.abs(Math.floor(i / s.cols) - cy) / cy) }))
    .filter(({ tile }) => tile.goneAt === 0)
    .sort((a, b) => b.d - a.d);
  if (!far.length) return;
  const rim = far.filter(({ d }) => d > far[0]!.d - 0.2);
  breakUp(s, ctx, rim[Math.floor(ctx.rng() * rim.length)]!.i);
  const [slow, fast] = THAW_GAP_MS;
  ctx.setTimer('thaw', Math.max(fast, slow - (ctx.now() - s.thawAt) / 25));
}

export const thinIce = defineGame({
  id: 'thin-ice',
  name: 'Thin Ice',
  blurb: 'Swipe to hop, tap to stomp. Every step cracks the ice. Stay dry.',
  minPlayers: 2,
  maxPlayers: 8,
  /** `at` is the phone's reading of the server clock when the finger moved. */
  input: z.object({ go: z.enum(GOES), at: z.number().finite() }),

  init(ctx, players): State {
    const s: State = {
      round: 1, startsAt: 0, thawAt: 0, overAt: 0, cols: 0, rows: 0, tiles: [], hops: {}, balls: [], thrown: 0,
      skaters: Object.fromEntries(
        players.map((p): [string, Skater] => [
          p.id,
          { x: 0, y: 0, move: { n: 0, kind: 'none', dir: 'down' }, stompAt: 0, fellAt: 0, shoved: false, throwAt: 0, score: 0, won: 0 },
        ]),
      ),
    };
    freeze(s, ctx, READY_MS);
    return s;
  },

  onInput(s, ctx, playerId, { go, at }) {
    const k = s.skaters[playerId];
    const now = ctx.now();
    if (!k || s.overAt || now < s.startsAt) return;
    if (k.fellAt) {
      if (go === 'tap' && now >= k.throwAt) lob(s, ctx, playerId, k);
      return;
    }
    const t = Math.min(now, Math.max(now - LAG_MS, s.startsAt, at));
    // The tile was already gone when the finger moved: too late, the fall is on its way.
    if (!holds(tileAt(s, k.x, k.y), t)) return;
    if (go === 'tap') {
      if (k.stompAt && now < k.stompAt + STOMP_MS) return;
      k.stompAt = now;
      for (const [dx, dy] of Object.values(STEP)) crack(s, ctx, k.x + dx, k.y + dy);
      return;
    }
    const mine = s.hops[playerId]!;
    const free = mine.at + HOP_MS;
    if (t >= free) return hop(s, ctx, playerId, k, go, t);
    // Swiped mid-hop: it goes off as this one lands, unless a newer swipe replaces it.
    mine.next = go;
    ctx.setTimer(`hop:${playerId}`, Math.max(0, free - now));
  },

  onTimer(s, ctx, name) {
    if (name === 'next') {
      if (s.round === ROUNDS || Object.keys(s.skaters).length < 2) return ctx.end(Object.fromEntries(Object.entries(s.skaters).map(([id, k]) => [id, k.score])));
      s.round++;
      // Tiles still breaking up belong to the old ice.
      s.tiles.forEach((_, i) => ctx.clearTimer(`gone:${i}`));
      for (const ball of s.balls) ctx.clearTimer(`ball:${ball.n}`);
      return freeze(s, ctx, NEXT_READY_MS);
    }
    if (name === 'thaw') return thaw(s, ctx);
    const [what, id] = name.split(':') as [string, string];
    if (what === 'gone') {
      if (s.overAt) return;
      const due = s.tiles[Number(id)]!.goneAt;
      const goneAt = (k: Skater) => tileAt(s, k.x, k.y)?.goneAt || Infinity;
      if (!dry(s).some(([, k]) => goneAt(k) <= due)) return;
      const now = ctx.now();
      for (const [who, k] of dry(s)) if (goneAt(k) <= due + TIE_MS) splash(ctx, who, k, false, now);
      return settle(s, ctx);
    }
    if (what === 'ball') {
      const ball = s.balls.find((b) => b.n === Number(id))!;
      s.balls = s.balls.filter((b) => b !== ball);
      if (!s.overAt) crack(s, ctx, ball.x, ball.y);
      return;
    }
    const k = s.skaters[id];
    if (!k || k.fellAt || s.overAt) return;
    if (what === 'stand') {
      crack(s, ctx, k.x, k.y);
      ctx.setTimer(name, STAND_MS);
    } else if (what === 'hop') {
      const next = s.hops[id]!.next;
      if (next && holds(tileAt(s, k.x, k.y), ctx.now())) hop(s, ctx, id, k, next, ctx.now());
    }
  },

  onLeave(s, ctx, playerId) {
    delete s.skaters[playerId];
    ctx.clearTimer(`stand:${playerId}`);
    ctx.clearTimer(`hop:${playerId}`);
    settle(s, ctx);
  },

  tvView: (s) => ({
    round: s.round,
    startsAt: s.startsAt,
    thawAt: s.thawAt,
    overAt: s.overAt,
    cols: s.cols,
    rows: s.rows,
    tiles: s.tiles.map((tile): [cracks: number, goneAt: number] => [tile.cracks, tile.goneAt]),
    skaters: s.skaters,
    balls: s.balls,
  }),
  padView: (s, playerId) => {
    const k = s.skaters[playerId];
    const tile = k && !k.fellAt ? tileAt(s, k.x, k.y) : undefined;
    return {
      round: s.round,
      startsAt: s.startsAt,
      overAt: s.overAt,
      /** Cracks under this skater's feet. */
      cracks: tile?.cracks ?? 0,
      breaking: !!tile?.goneAt,
      move: k?.move ?? null,
      stompAt: k?.stompAt ?? 0,
      fellAt: k?.fellAt ?? 0,
      throwAt: k?.throwAt ?? 0,
      won: k?.won ?? 0,
      score: k?.score ?? 0,
      left: dry(s).length,
    };
  },
});
