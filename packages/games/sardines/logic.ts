import { z } from 'zod';
import type { Avatar } from '@tapup/engine/avatar';
import { defineGame, type Ctx, type Player } from '@tapup/engine/game-sdk';

/**
 * Sardines: hide and seek backwards. One player hides in a dark vault that only their phone shows;
 * everyone else walks the TV with a tiny flashlight. Whoever steps on the hiding spot squeezes in
 * and goes dark too, so the last one searching is alone.
 */
export const COLS = 20;
export const ROWS = 11;
export const STEP_MS = 170;
export const HIDE_MS = 12_000;
export const SEEK_MS = 50_000;
export const REVEAL_MS = 4_500;
export const MAX_ROUNDS = 4;
/** How far a flashlight shows the hiding spot, in tiles. */
export const LIGHT = 1.6;
/** What the hider earns for each seeker who never finds them. */
export const HIDDEN_POINTS = 2;

export const DIRS = ['up', 'right', 'down', 'left'] as const;
export type Dir = (typeof DIRS)[number];
export const GOES = [...DIRS, 'stop'] as const;
export type Go = (typeof GOES)[number];
export type Phase = 'hide' | 'seek' | 'reveal';

const STEP: Record<Dir, [dx: number, dy: number]> = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };

export interface Spot {
  x: number;
  y: number;
}

export interface Walker extends Spot {
  /** The tile this step started on, and when: screens glide between the two. */
  fromX: number;
  fromY: number;
  movedAt: number;
  /** The way they are walking, and the turn they asked for that a wall has put off so far. */
  dir: Dir | null;
  want: Dir | null;
}

interface State {
  /** Who hides in which round. */
  order: string[];
  round: number;
  phase: Phase;
  endsAt: number;
  /** One string per row, `#` for floor. */
  grid: string[];
  home: Spot;
  hider: string;
  walkers: Record<string, Walker>;
  /** How each player looks, for the phones that draw the vault: a phone is told about its own player only. */
  looks: Record<string, { avatar: Avatar; color: string }>;
  /** Seekers who squeezed in, first first. */
  found: string[];
  scores: Record<string, number>;
  /** What this round has paid each player so far. */
  gained: Record<string, number>;
}

export const isFloor = (grid: string[], x: number, y: number): boolean => grid[y]?.[x] === '#';

/** Six rooms on a three by two grid, joined in a ring with one shortcut, like the sprite kit's vault. */
export function vault(rng: () => number): { grid: string[]; rooms: Spot[] } {
  const int = (n: number) => Math.floor(rng() * n);
  const cells = Array.from({ length: ROWS }, () => Array<boolean>(COLS).fill(false));
  const rooms: Spot[] = [];
  for (const [gx, gy] of [[0, 0], [1, 0], [2, 0], [2, 1], [1, 1], [0, 1]] as const) {
    const x = gx * 6 + 1 + int(2);
    const y = gy * 5 + 1;
    const w = 4 + int(2);
    const h = 3 + int(2);
    for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) cells[v]![u] = true;
    rooms.push({ x: x + 1 + int(2), y: y + 1 + int(h - 1) });
  }
  const join = (a: Spot, b: Spot) => {
    let { x, y } = a;
    while (x !== b.x) cells[y]![(x += Math.sign(b.x - x))] = true;
    while (y !== b.y) cells[(y += Math.sign(b.y - y))]![x] = true;
  };
  for (let i = 0; i < rooms.length; i++) join(rooms[i]!, rooms[(i + 1) % rooms.length]!);
  join(rooms[1]!, rooms[4]!);
  return { grid: cells.map((row) => row.map((floor) => (floor ? '#' : '.')).join('')), rooms };
}

const seekers = (s: State): string[] => Object.keys(s.walkers).filter((id) => id !== s.hider);
const searching = (s: State): string[] => seekers(s).filter((id) => !s.found.includes(id));

/** Asked through a function: `reveal` changes the phase behind the compiler's back. */
const revealed = (s: State): boolean => s.phase === 'reveal';

function step(s: State, walker: Walker, now: number): void {
  const open = (dir: Dir | null): dir is Dir => !!dir && isFloor(s.grid, walker.x + STEP[dir][0], walker.y + STEP[dir][1]);
  if (open(walker.want)) {
    walker.dir = walker.want;
    walker.want = null;
  }
  if (!open(walker.dir)) {
    walker.dir = null;
    return;
  }
  walker.fromX = walker.x;
  walker.fromY = walker.y;
  walker.x += STEP[walker.dir][0];
  walker.y += STEP[walker.dir][1];
  walker.movedAt = now;
}

function startRound(s: State, ctx: Ctx): void {
  const { grid, rooms } = vault(ctx.rng);
  s.grid = grid;
  s.home = rooms[Math.floor(ctx.rng() * rooms.length)]!;
  s.phase = 'hide';
  s.endsAt = ctx.now() + HIDE_MS;
  s.found = [];
  s.gained = {};
  for (const walker of Object.values(s.walkers)) {
    Object.assign(walker, { x: s.home.x, y: s.home.y, fromX: s.home.x, fromY: s.home.y, movedAt: 0, dir: null, want: null });
  }
  ctx.setTimer('tick', STEP_MS);
}

function pay(s: State, playerId: string, points: number): void {
  if (!points) return;
  s.scores[playerId] = (s.scores[playerId] ?? 0) + points;
  s.gained[playerId] = (s.gained[playerId] ?? 0) + points;
}

function reveal(s: State, ctx: Ctx): void {
  if (s.walkers[s.hider]) pay(s, s.hider, HIDDEN_POINTS * searching(s).length);
  s.phase = 'reveal';
  s.endsAt = ctx.now() + REVEAL_MS;
  ctx.clearTimer('tick');
  ctx.setTimer('next', REVEAL_MS);
}

/** Squeezes in every seeker standing on the hiding spot. The earlier you find it, the more it pays; a tie pays the same. */
function squeeze(s: State, ctx: Ctx): void {
  const spot = s.walkers[s.hider]!;
  const points = searching(s).length;
  for (const id of searching(s)) {
    const walker = s.walkers[id]!;
    if (walker.x !== spot.x || walker.y !== spot.y) continue;
    pay(s, id, points);
    s.found.push(id);
    walker.dir = walker.want = null;
  }
  if (!searching(s).length) reveal(s, ctx);
}

function next(s: State, ctx: Ctx): void {
  const playing = Object.keys(s.walkers);
  for (s.round++; s.round < s.order.length && !s.walkers[s.order[s.round]!]; s.round++);
  if (playing.length < 2 || s.round >= s.order.length) {
    ctx.end(Object.fromEntries(playing.map((id) => [id, s.scores[id] ?? 0])));
    return;
  }
  s.hider = s.order[s.round]!;
  startRound(s, ctx);
}

export const sardines = defineGame({
  id: 'sardines',
  name: 'Sardines',
  blurb: 'One hides in the dark, the rest search by flashlight. Find them and squeeze in.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.object({ go: z.enum(GOES) }),

  init(ctx, players: Player[]): State {
    const ids = players.map((p) => p.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(ctx.rng() * (i + 1));
      [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    }
    const order = ids.slice(0, MAX_ROUNDS);
    const s: State = {
      order,
      round: 0,
      phase: 'hide',
      endsAt: 0,
      grid: [],
      home: { x: 0, y: 0 },
      hider: order[0]!,
      walkers: Object.fromEntries(players.map((p) => [p.id, { x: 0, y: 0, fromX: 0, fromY: 0, movedAt: 0, dir: null, want: null }])),
      looks: Object.fromEntries(players.map((p) => [p.id, { avatar: p.avatar, color: p.color }])),
      found: [],
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      gained: {},
    };
    startRound(s, ctx);
    return s;
  },

  onInput(s, _ctx, playerId, { go }) {
    const walker = s.walkers[playerId];
    const walking = s.phase === 'hide' ? playerId === s.hider : s.phase === 'seek' && searching(s).includes(playerId);
    if (!walker || !walking) return;
    if (go === 'stop') walker.dir = walker.want = null;
    else walker.want = go;
  },

  onTimer(s, ctx, name) {
    if (name === 'next') return next(s, ctx);
    if (name !== 'tick' || s.phase === 'reveal') return;
    const now = ctx.now();
    if (s.phase === 'hide') {
      const hider = s.walkers[s.hider]!;
      if (now >= s.endsAt) {
        hider.dir = hider.want = null;
        s.phase = 'seek';
        s.endsAt = now + SEEK_MS;
        // A hider who never left the lamp is found by everyone at once.
        squeeze(s, ctx);
      } else step(s, hider, now);
    } else if (now >= s.endsAt) {
      reveal(s, ctx);
    } else {
      for (const id of searching(s)) step(s, s.walkers[id]!, now);
      squeeze(s, ctx);
    }
    if (!revealed(s)) ctx.setTimer('tick', STEP_MS);
  },

  onConnection(s, _ctx, playerId, connected) {
    const walker = s.walkers[playerId];
    // A phone that dropped cannot tap to stop, so its player stands still until it is back.
    if (walker && !connected) walker.dir = walker.want = null;
  },

  onLeave(s, ctx, playerId) {
    delete s.walkers[playerId];
    s.found = s.found.filter((id) => id !== playerId);
    if (s.phase === 'reveal') return;
    if (playerId === s.hider || !searching(s).length) reveal(s, ctx);
  },

  tvView: (s) => {
    const spot = s.walkers[s.hider];
    const lights = s.phase === 'hide' ? [] : searching(s);
    // The hiding spot stays off the TV until a flashlight is on it.
    const spotted =
      !!spot && (s.phase === 'reveal' || lights.some((id) => Math.hypot(s.walkers[id]!.x - spot.x, s.walkers[id]!.y - spot.y) <= LIGHT));
    return {
      round: s.round,
      rounds: s.order.length,
      phase: s.phase,
      endsAt: s.endsAt,
      grid: s.grid,
      home: s.home,
      hider: s.hider,
      found: s.found,
      /** Where each seeker still searching is. */
      lights: Object.fromEntries(seekers(s).filter((id) => !s.found.includes(id)).map((id) => [id, s.walkers[id]!])),
      pile: spotted ? { x: spot.x, y: spot.y } : null,
      scores: s.scores,
      gained: s.gained,
    };
  },

  padView: (s, playerId) => {
    const me = s.walkers[playerId];
    const hiding = playerId === s.hider;
    const inside = hiding || s.found.includes(playerId);
    const spot = s.walkers[s.hider];
    return {
      round: s.round,
      phase: s.phase,
      endsAt: s.endsAt,
      role: hiding ? ('hider' as const) : inside ? ('squeezed' as const) : ('seeker' as const),
      hider: s.hider,
      dir: me?.dir ?? null,
      want: me?.want ?? null,
      score: s.scores[playerId] ?? 0,
      gained: s.gained[playerId] ?? 0,
      left: searching(s).length,
      /** The lit map, for those in on the secret only. */
      map:
        (inside || s.phase === 'reveal') && spot
          ? { grid: s.grid, home: s.home, spot, found: s.found, looks: s.looks, lights: Object.fromEntries(searching(s).map((id) => [id, s.walkers[id]!])) }
          : null,
    };
  },
});
