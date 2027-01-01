import { game, tap, walk, type World } from '@tapup/engine';
import { CHAPTERS, COLS, PARSED, ROWS, chapterOf, type Parsed } from './levels';

/**
 * Peak Pals: a co-op platformer. Every level has one key and one door; the level is cleared when
 * everybody has walked through the door, and nobody can get there alone.
 *
 * The server runs the whole world in fixed steps and the TV draws what it is sent. A walk is dated
 * by the phone, so a stop that arrives late still lands where the player let go. Nothing in the
 * world kills or traps:
 * water puts you back on the last ground you stood on, a jump pressed a moment early or late still
 * counts, and a player through the door can hop back out to help.
 */

export const TICK_MS = 50;
/** Short steps keep the jump height close to the formula. */
const STEP_MS = TICK_MS / 2;
const DT = STEP_MS / 1000;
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
  /** How far the player has walked under their own steam since `dir` last changed, in tiles. */
  run: number;
  /** The last moments of that walk, oldest first: when, and how far. */
  trail: Array<[at: number, dx: number]>;
  jumpAt: number;
  groundAt: number;
  ground: boolean;
  /** What the feet are on: a player id, 'crate', or null for the level itself. */
  on: string | null;
  /** Through the door. */
  inside: boolean;
  /** Their phone dropped, and they have not played since: nobody waits for them. */
  away: boolean;
  /** When the thumb went down on the walk that is on, by the phone's clock. */
  since: number;
  /** Where water puts this player back. */
  safe: [number, number];
  coins: number;
}

/** The climb, in ms since it began. */
interface Climb {
  level: number;
  phase: 'play' | 'clear' | 'over';
  /** When the clear banner ends. */
  until: number;
  /** Whether the level just cleared was the last one. */
  summit: boolean;
  cleared: number;
  /** Index into the level's coins of each one still there. */
  coins: number[];
  holder: string | null;
  doorOpen: boolean;
  gateOpen: boolean;
  crate: Body | null;
  /** How many players are pushing the crate the same way. */
  pushing: number;
  /** The coins of the players who left: the team keeps them. A climb saved before they were kept has none. */
  gone?: number;
}

type State = World<Climb, Pal>;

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

const waterRect = (x: number, y: number): Rect => ({ l: x, t: y + 0.5, r: x + 1, b: y + 1, id: null });
const plateRect = (x: number, y: number): Rect => ({ l: x + 0.1, t: y + 0.5, r: x + 0.9, b: y + 1, id: null });

/** Everyone outside the door, and the crate. */
const bodyRects = ({ map, bodies }: State): Rect[] => [
  ...Object.entries(bodies).flatMap(([id, p]) => (p.inside ? [] : [palRect(p, id)])),
  ...(map.crate ? [crateRect(map.crate)] : []),
];

/** Index into the level's plates of each one with somebody or the crate on it. */
const pressedPlates = (s: State): number[] => {
  const rects = bodyRects(s);
  return PARSED[s.map.level]!.plates.flatMap(([x, y], i) => (rects.some((r) => overlaps(r, plateRect(x, y))) ? [i] : []));
};

/** How far to either side a player is moved to find room. */
const REACH = 6;
const NUDGE = 0.1;

/**
 * The nearest place to (`x`, `y`) where player `id` has both feet on the level and is inside nothing: not a friend,
 * the crate or a closed gate. The level runs left to right, so of two places as near, the one further back wins.
 */
function roomNear(s: State, id: string, x: number, y: number): number {
  const map = PARSED[s.map.level]!;
  const others = bodyRects(s).filter((r) => r.id !== id);
  const floor = (at: number) => !!map.solid[Math.round(y)]?.[Math.floor(at)];
  // A side is searched as far as the ground runs on unbroken: not over a pit, and not past a wall or a closed gate.
  const open = { [-1]: true, [0]: true, [1]: true };
  for (let n = 0; n <= REACH / NUDGE; n++) {
    for (const side of n ? ([-1, 1] as const) : ([0] as const)) {
      if (!open[side]) continue;
      const at = x + side * n * NUDGE;
      const r = palRect({ x: at, y, vy: 0 }, id);
      const walled = tilesNear(map, s.map.gateOpen, r).some((o) => overlaps(r, o));
      if (!floor(r.l + EPS) || !floor(r.r - EPS) || walled) {
        if (n) open[side] = false;
        continue;
      }
      if (!others.some((o) => overlaps(r, o))) return at;
    }
  }
  return x;
}

/** Everything about a level that starts over with it. */
function fresh(level: number) {
  const { coins, crate } = PARSED[level]!;
  return {
    level,
    phase: 'play' as const,
    coins: coins.map((_, i) => i),
    holder: null,
    doorOpen: false,
    gateOpen: false,
    pushing: 0,
    crate: crate ? { x: crate[0] + 0.5, y: crate[1] + 1, vy: 0 } : null,
  };
}

function arrive(level: number, index: number, t: number) {
  const { spawn } = PARSED[level]!;
  const at: [number, number] = [spawn[0] + 0.5 + index * 0.9, spawn[1] + 1];
  return { x: at[0], y: at[1], vy: 0, facing: 1 as const, ground: true, on: null, inside: false, safe: at, run: 0, trail: [], since: 0, jumpAt: -Infinity, groundAt: t };
}

/** Which way the crate is being pushed, and by how many. A push counts through a line of players. */
function crateShove(bodies: State['bodies'], crate: Body): { dir: -1 | 0 | 1; count: number } {
  const counts = { [-1]: 0, [1]: 0 };
  for (const dir of [-1, 1] as const) {
    const line: Rect[] = [crateRect(crate)];
    const waiting = Object.entries(bodies).filter(([, p]) => !p.inside && p.dir === dir);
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

function move(s: State, now: number): void {
  const climb = s.map;
  const map = PARSED[climb.level]!;
  const active = Object.entries(s.bodies).filter(([, p]) => !p.inside);
  const bodies = (): Rect[] => [...active.map(([id, p]) => palRect(p, id)), ...(climb.crate ? [crateRect(climb.crate)] : [])];

  // A gate stays open while a plate is held down, and never closes on someone standing in it.
  const everything = bodies();
  const inGate = map.gates.some(([x, y]) => everything.some((r) => overlaps(r, cellRect(x, y))));
  climb.gateOpen = pressedPlates(s).length > 0 || (climb.gateOpen && inGate);
  // The key goes back to where it lay when the phone of whoever carries it drops.
  if (climb.holder && s.bodies[climb.holder]!.away) climb.holder = null;

  /** How far each body moved sideways this step, for whoever stands on it. */
  const moved: Record<string, number> = {};

  if (climb.crate) {
    const crate = climb.crate;
    const shove = crateShove(s.bodies, crate);
    climb.pushing = shove.count;
    const riders = new Set(active.filter(([, p]) => p.on === 'crate').map(([id]) => id));
    const others = active.filter(([id]) => !riders.has(id)).map(([id, p]) => palRect(p, id));
    let r = crateRect(crate);
    const dx = sweep(r, shove.dir * PUSH * DT, 'x', [...tilesNear(map, climb.gateOpen, r), ...others]).by;
    crate.x += dx;
    moved.crate = dx;
    crate.vy = Math.min(MAX_FALL, crate.vy + GRAVITY * DT);
    r = crateRect(crate);
    const fall = sweep(r, crate.vy * DT, 'y', [...tilesNear(map, climb.gateOpen, r), ...others]);
    crate.y += fall.by;
    if (fall.hit) crate.vy = 0;
    if (map.water.some(([x, y]) => overlaps(crateRect(crate), waterRect(x, y)))) {
      // Back where it started, dropped in from above.
      Object.assign(crate, { x: map.crate![0] + 0.5, y: -1, vy: 0 });
    }
  }

  // Lowest first, so whoever is being stood on has moved before the one standing on them.
  for (const [id, p] of [...active].sort((a, b) => b[1].y - a[1].y)) {
    const solids = () => {
      const r = palRect(p, id);
      return [...tilesNear(map, climb.gateOpen, r), ...bodies().filter((o) => o.id !== id)];
    };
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
    if (map.water.some(([x, y]) => overlaps(me, waterRect(x, y)))) {
      // Back on the ground they left, or beside whoever has taken that spot since.
      Object.assign(p, { x: roomNear(s, id, p.safe[0], p.safe[1]), y: p.safe[1], vy: 0, run: 0, trail: [] });
      continue;
    }
    climb.coins = climb.coins.filter((i) => {
      const [x, y] = map.coins[i]!;
      if (!overlaps(me, { l: x + 0.2, t: y + 0.2, r: x + 0.8, b: y + 0.8, id: null })) return true;
      p.coins++;
      return false;
    });
    if (!climb.holder && !climb.doorOpen && !p.away && overlaps(me, cellRect(map.key[0], map.key[1]))) climb.holder = id;
    const atDoor = overlaps(me, { l: map.door[0] + 0.25, t: map.door[1], r: map.door[0] + 0.75, b: map.door[1] + 1, id: null });
    if (atDoor && climb.holder === id) {
      climb.holder = null;
      climb.doorOpen = true;
    }
    // The door is walked through: from a friend's head or the crate it is only reached.
    if (atDoor && climb.doorOpen && p.ground && !p.on) p.inside = true;
  }
}

/**
 * Takes back the walking done since the thumb moved. The message was `lag` on its way and the TV
 * picture the player was steering by was about as old again, so they meant to stop a round trip
 * ago. A walk always keeps its first `TAP`.
 */
function unwalk(s: State, id: string, now: number, lag: number): void {
  if (s.map.phase !== 'play') return;
  const p = s.bodies[id]!;
  const since = now - 2 * Math.min(lag, MAX_LAG_MS);
  const late = p.trail.reduce((sum, [at, dx]) => (at > since ? sum + dx : sum), 0);
  const back = Math.sign(late) * Math.min(Math.abs(late), Math.max(0, Math.abs(p.run) - TAP));
  if (Math.abs(back) <= EPS) return;
  // Walking on is what took them through the door, so they are back outside it.
  p.inside = false;
  shift(s, id, onLevel(s, p, -back));
}

/** As much of a slide of `by` as leaves a player who stands on the level still standing on it: nobody is slid off an edge. */
function onLevel(s: State, p: Pal, by: number): number {
  if (!p.ground || p.on) return by;
  const row = PARSED[s.map.level]!.solid[Math.round(p.y)];
  const held = (x: number) => !!row?.[Math.floor(x - PLAYER_W / 2 + EPS)] || !!row?.[Math.floor(x + PLAYER_W / 2 - EPS)];
  let went = 0;
  while (Math.abs(by - went) > EPS) {
    const next = went + Math.sign(by) * Math.min(NUDGE / 2, Math.abs(by - went));
    if (!held(p.x + next)) break;
    went = next;
  }
  return went;
}

/**
 * A walk goes as far as the thumb was down for, up to `TAP`, however its messages arrived: a press and its release
 * that land together leave no step between them to walk in.
 */
function tapOn(s: State, id: string, until: number): void {
  const p = s.bodies[id]!;
  if (s.map.phase !== 'play' || !p.dir || p.inside) return;
  const short = Math.min(TAP, ((until - p.since) / 1000) * WALK) - Math.abs(p.run);
  if (short > EPS) shift(s, id, p.dir * short);
}

/** Slides a player sideways as far as there is room, along with anyone standing on them. */
function shift(s: State, id: string, by: number): void {
  const climb = s.map;
  const p = s.bodies[id]!;
  const r = palRect(p, id);
  const others = Object.entries(s.bodies).filter(([o, pal]) => o !== id && !pal.inside);
  const solids = [...tilesNear(PARSED[climb.level]!, climb.gateOpen, { ...r, l: Math.min(r.l, r.l + by), r: Math.max(r.r, r.r + by) }), ...others.map(([o, pal]) => palRect(pal, o)), ...(climb.crate ? [crateRect(climb.crate)] : [])];
  const dx = sweep(r, by, 'x', solids).by;
  p.x += dx;
  for (const [o, pal] of others) if (pal.on === id) shift(s, o, dx);
}

/** Moves on once everyone still playing is through the door. */
function checkCleared({ map, bodies }: State, t: number): void {
  const pals = Object.values(bodies).filter((p) => !p.away);
  if (map.phase !== 'play' || !pals.length || !pals.every((p) => p.inside)) return;
  map.phase = 'clear';
  map.cleared++;
  const { from, count } = chapterOf(map.level);
  map.summit = map.level + 1 === from + count;
  map.until = t + CLEAR_MS;
}

function step(s: State, t: number): void {
  const { map, bodies } = s;
  const now = t + STEP_MS;
  if (map.phase === 'play') {
    move(s, now);
    checkCleared(s, now);
  } else if (map.phase === 'clear' && now >= map.until) {
    if (map.summit) map.phase = 'over';
    else {
      Object.assign(map, fresh(map.level + 1));
      Object.values(bodies).forEach((p, i) => Object.assign(p, arrive(map.level, i, now)));
    }
  }
}

const round = (v: number) => Math.round(v * 100) / 100;

export const peakPals = game({
  id: 'peak-pals',
  name: 'Peak Pals',
  blurb: 'Climb together: one key, one door, and nobody gets there alone.',
  players: [2, 8],
})
  .levels(CHAPTERS)
  .world(({ from }) => ({
    map: (): Climb => ({ ...fresh(from), until: 0, summit: false, cleared: 0 }),
    spawn: (index): Pal => ({ ...arrive(from, index, 0), dir: 0, coins: 0, away: false }),
    leave(s, playerId, { t }) {
      const { map, bodies } = s;
      map.gone = (map.gone ?? 0) + bodies[playerId]!.coins;
      delete bodies[playerId];
      if (map.holder === playerId) map.holder = null;
      for (const p of Object.values(bodies)) if (p.on === playerId) p.on = null;
      checkCleared(s, t);
      // Every level takes two, so one player left on their own is the end of the climb.
      if (Object.keys(bodies).length < 2) map.phase = 'over';
    },
    away(p) {
      p.away = true;
    },
    physics: { stepMs: STEP_MS, viewMs: TICK_MS, step },
  }))
  .round({
    readyMs: 0,
    playMs: GAME_MS,
    outroMs: 0,
    // The climb is one team's: everyone has the score of all of them, so the results place nobody above a friend.
    score: (_, { map, bodies }) => Object.values(bodies).reduce((coins, p) => coins + p.coins, map.gone ?? 0) * COIN_POINTS + map.cleared * LEVEL_POINTS,
    team: () => 0,
    over: ({ map }) => map.phase === 'over',
  })
  .control('walk', walk('x', 'Hold a side to walk'), (p, by, s, { t, madeAt }) => {
    const dir = Math.sign(by) as Pal['dir'];
    // A phone that is back says where its thumb is, and that is nowhere: only a push is playing again.
    if (dir) p.away = false;
    if (dir === p.dir) return;
    const id = Object.keys(s.bodies).find((o) => s.bodies[o] === p)!;
    unwalk(s, id, t, t - madeAt);
    tapOn(s, id, madeAt);
    Object.assign(p, { dir, run: 0, trail: [], since: madeAt });
    if (dir) p.facing = dir;
  })
  .control('jump', tap('Jump'), (p, _, s, { t }) => {
    const { map } = s;
    p.away = false;
    if (!p.inside) p.jumpAt = t;
    else if (map.phase === 'play') {
      // A jump hops back out of the door, for when a friend still needs a hand: beside whoever stands in the doorway.
      const [x, y] = PARSED[map.level]!.door;
      const id = Object.keys(s.bodies).find((o) => s.bodies[o] === p)!;
      Object.assign(p, { inside: false, x: roomNear(s, id, x + 0.5, y + 1), y: y + 1, vy: -JUMP, run: 0, trail: [], ground: false, on: null, groundAt: -Infinity });
    }
  })
  .build({
    tv: (s, { startsAt, finishAt }) => {
      const { map, bodies } = s;
      return {
        ...map,
        pressed: pressedPlates(s),
        until: startsAt + map.until,
        endsAt: finishAt,
        crate: map.crate ? ([round(map.crate.x), round(map.crate.y)] as [number, number]) : null,
        pals: Object.fromEntries(
          Object.entries(bodies).map(([id, p]) => [
            id,
            { x: round(p.x), y: round(p.y), facing: p.facing, pose: p.inside ? 'inside' : !p.ground ? 'jump' : p.dir ? 'walk' : 'idle', coins: p.coins, away: p.away } as const,
          ]),
        ),
      };
    },
    // What happened is felt in the hand, and said in a line for a phone that cannot buzz or a player who missed it on the TV.
    phone: (p, { map, bodies }) => {
      const mine = map.holder !== null && bodies[map.holder] === p;
      const note = map.phase !== 'play' ? undefined
        : p.inside ? 'You are in: Jump to hop back out'
        : map.doorOpen ? 'The door is open: walk in'
        : mine ? 'You have the key: take it to the door'
        : map.holder ? 'A friend has the key'
        : 'Find the key';
      return { note, buzz: map.phase === 'clear' || p.inside || mine };
    },
  });
