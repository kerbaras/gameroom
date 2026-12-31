import { game, swipe, tap, type EngineCtx, type SwipeDir, type World } from '@tapup/engine';

export const ROUNDS = 3;
const READY_MS = 4_000;
/** The thaw ends every round long before this. */
const PLAY_MS = 90_000;
const STEP_MS = 10;
const VIEW_MS = 50;
/** How long a phone that got wet counts as falling, to buzz once. */
const SPLASH_MS = 400;
/** Lets the TV show the last splash and the points before the ice freezes over again. */
const OUTRO_MS = 3_600;
/** Shortest time between two hops of one skater. */
export const HOP_MS = 240;
/** Standing still this long cracks the tile once more. */
export const STAND_MS = 1_800;
/** Cracks a tile takes before it starts to break up, on the first level. */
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
/** The spring thaw on the first level: after this long the ice goes on its own, outside in, so a round always ends. */
export const THAW_AFTER_MS = 20_000;
/** Tiles a hole cut before the round is never next to: beside one another they would be too wide to leap. */
const NEXT_TO = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** A cut hole has been open water since long before the countdown, so nothing breaks or bobs there on the TV. */
const CUT_AT = -READY_MS - 60_000;

/** The ice of a rink: how much of it there is to start with, how much it takes, and when it goes. */
export interface Ice {
  /** Cracks a tile takes before it starts to break up. */
  cracks: number;
  /** The share of the rink that is open water from the start, as fishing holes. */
  holes: number;
  thawAfterMs: number;
  /** The wait between two tiles of the thaw, from its first to its fastest. */
  thawGapMs: readonly [slow: number, fast: number];
}

export const LEVELS: Array<{ id: string; name: string; is: Ice }> = [
  { id: 'open-rink', name: 'Open Rink', is: { cracks: CRACKS, holes: 0, thawAfterMs: THAW_AFTER_MS, thawGapMs: [650, 260] } },
  // A different rink every round: one tile in seven is a hole to leap or to shove someone into.
  { id: 'fishing-holes', name: 'Fishing Holes', is: { cracks: CRACKS, holes: 1 / 7, thawAfterMs: THAW_AFTER_MS, thawGapMs: [650, 260] } },
  // Thin ice that takes a crack less, and a thaw that starts at half the time and eats the rink faster.
  { id: 'spring-melt', name: 'Spring Melt', is: { cracks: 2, holes: 0, thawAfterMs: 10_000, thawGapMs: [500, 200] } },
];
const THROW_FIRST_MS = 1_500;
export const THROW_MS = 4_000;
export const BALL_MS = 900;

export type Dir = SwipeDir;
const STEP: Record<Dir, [dx: number, dy: number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

// Every time below is in ms since the round started.

export interface Tile {
  cracks: number;
  /** When the tile is gone; 0 while it still holds. */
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
  /** The last stomp; 0 before the first. */
  stompAt: number;
  /** When the skater went through the ice; 0 while dry. */
  fellAt: number;
  /** Knocked in by another skater rather than let down by the ice. */
  shoved: boolean;
  /** From when a skater in the water may throw the next snowball. */
  throwAt: number;
  /** When standing still cracks the tile underneath once more. */
  standAt: number;
  hoppedAt: number;
  /** A swipe that came during the hop. */
  next: Dir | null;
  /** Points from this round, set when it is decided. */
  won: number;
}

/** What the TV draws of a skater, on the server's clock. */
export interface TvSkater extends Pick<Skater, 'x' | 'y' | 'move' | 'stompAt' | 'fellAt' | 'shoved' | 'won'> {
  score: number;
}

export interface Ball {
  n: number;
  by: string;
  x: number;
  y: number;
  landAt: number;
}

interface Rink {
  round: number;
  cols: number;
  rows: number;
  /** A round saved before there were levels has none: it is on the first. */
  ice?: Ice;
  tiles: Tile[];
  balls: Ball[];
  thrown: number;
  /** When the thaw breaks its next tile. */
  thawAt: number;
  /** When the round was decided; 0 while it is on. */
  overAt: number;
  /** How long each player who left this round lasted: until they fell in or left. */
  left: number[];
}

type Lake = World<Rink, Skater>;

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

const iceOf = (rink: Rink): Ice => rink.ice ?? LEVELS[0]!.is;

/**
 * Which tiles are fishing holes: `share` of the rink, never where someone starts or beside it, never a corner and
 * never two side by side, so every one can be leapt and everybody's first hop is onto ice.
 */
export function holesFor(share: number, cols: number, rows: number, players: number, rng: () => number): Set<number> {
  const holes = new Set<number>();
  if (!share) return holes;
  const starts = spawns(players, cols, rows);
  const corner = (x: number, y: number) => (x === 0 || x === cols - 1) && (y === 0 || y === rows - 1);
  const free = Array.from({ length: cols * rows }, (_, i) => i).filter(
    (i) =>
      !corner(i % cols, Math.floor(i / cols)) &&
      starts.every(({ x, y }) => Math.abs(x - (i % cols)) + Math.abs(y - Math.floor(i / cols)) > 1),
  );
  for (let want = Math.round(cols * rows * share); want > 0 && free.length; ) {
    const [i] = free.splice(Math.floor(rng() * free.length), 1) as [number];
    const [x, y] = [i % cols, Math.floor(i / cols)];
    if (NEXT_TO.some(([dx, dy]) => x + dx >= 0 && x + dx < cols && holes.has((y + dy) * cols + x + dx))) continue;
    holes.add(i);
    want--;
  }
  return holes;
}

const tileAt = ({ cols, rows, tiles }: Rink, x: number, y: number): Tile | undefined =>
  x < 0 || y < 0 || x >= cols || y >= rows ? undefined : tiles[y * cols + x];
const holds = (tile: Tile | undefined, at: number): boolean => !!tile && (tile.goneAt === 0 || at <= tile.goneAt);
const dry = ({ bodies }: Lake): Skater[] => Object.values(bodies).filter((k) => k.fellAt === 0);

function breakUp(rink: Rink, tile: Tile, t: number): void {
  if (tile.goneAt) return;
  tile.cracks = iceOf(rink).cracks;
  tile.goneAt = t + BREAK_MS;
}

function crack(rink: Rink, x: number, y: number, t: number): void {
  const tile = tileAt(rink, x, y);
  if (tile && !tile.goneAt && ++tile.cracks >= iceOf(rink).cracks) breakUp(rink, tile, t);
}

/** Decides the round once at most one skater is dry: a point for every player each one outlasted. */
function settle(lake: Lake, t: number): void {
  const { map, bodies } = lake;
  if (map.overAt || dry(lake).length > 1) return;
  map.overAt = t;
  const until = (k: Skater) => k.fellAt || Infinity;
  const lasted = [...Object.values(bodies).map(until), ...map.left];
  for (const k of Object.values(bodies)) k.won = lasted.filter((other) => other < until(k)).length;
  for (const k of dry(lake)) {
    const tile = tileAt(map, k.x, k.y);
    // Whoever is left keeps the ice under their feet.
    if (tile?.goneAt) Object.assign(tile, { cracks: iceOf(map).cracks - 1, goneAt: 0 });
  }
}

function splash(k: Skater, shoved: boolean, t: number): void {
  k.fellAt = t;
  k.shoved = shoved;
  k.throwAt = t + THROW_FIRST_MS;
}

function land(rink: Rink, k: Skater, x: number, y: number, t: number): void {
  k.x = x;
  k.y = y;
  k.standAt = t + STAND_MS;
  crack(rink, x, y, t);
}

/** Pushes whoever stands on a tile one along, and whoever is there one further. Over open water they fall in. */
function shove(lake: Lake, x: number, y: number, dir: Dir, at: number, t: number): void {
  const k = dry(lake).find((other) => other.x === x && other.y === y);
  if (!k) return;
  const [dx, dy] = STEP[dir];
  k.move = { n: k.move.n + 1, kind: 'shoved', dir };
  if (!holds(tileAt(lake.map, x + dx, y + dy), at)) {
    k.x = x + dx;
    k.y = y + dy;
    return splash(k, true, t);
  }
  shove(lake, x + dx, y + dy, dir, at, t);
  land(lake.map, k, x + dx, y + dy, t);
}

/** A hop to the next tile, or a leap over a hole one tile wide. It was made at `at` and lands on the ice as it is at `t`. */
function hop(lake: Lake, k: Skater, dir: Dir, at: number, t: number): void {
  const [dx, dy] = STEP[dir];
  const reach = [1, 2].find((n) => holds(tileAt(lake.map, k.x + dx * n, k.y + dy * n), at));
  k.hoppedAt = at;
  k.next = null;
  k.move = { n: k.move.n + 1, kind: reach === 1 ? 'hop' : reach === 2 ? 'leap' : 'teeter', dir };
  if (!reach) return;
  const [x, y] = [k.x + dx * reach, k.y + dy * reach];
  shove(lake, x, y, dir, at, t);
  land(lake.map, k, x, y, t);
  settle(lake, t);
}

/** Someone in the water lobs a snowball at the tile of a dry skater or right next to one. */
function lob(lake: Lake, id: string, k: Skater, { t, rng }: EngineCtx): void {
  const near = dry(lake)
    .flatMap((d) => [[0, 0], ...Object.values(STEP)].map(([dx, dy]) => ({ x: d.x + dx!, y: d.y + dy! })))
    .filter(({ x, y }) => tileAt(lake.map, x, y)?.goneAt === 0);
  const target = near[Math.floor(rng() * near.length)];
  if (!target) return;
  k.throwAt = t + THROW_MS;
  lake.map.balls.push({ n: ++lake.map.thrown, by: id, ...target, landAt: t + BALL_MS });
}

/** Breaks one of the tiles farthest from the middle, then waits a little less for the next. */
function thaw(rink: Rink, t: number, rng: () => number): void {
  const { cols, rows, tiles } = rink;
  const [cx, cy] = [(cols - 1) / 2, (rows - 1) / 2];
  const far = tiles
    .map((tile, i) => ({ tile, d: Math.max(Math.abs((i % cols) - cx) / cx, Math.abs(Math.floor(i / cols) - cy) / cy) }))
    .filter(({ tile }) => tile.goneAt === 0)
    .sort((a, b) => b.d - a.d);
  const { thawAfterMs, thawGapMs: [slow, fast] } = iceOf(rink);
  rink.thawAt = t + Math.max(fast, slow - (t - thawAfterMs) / 25);
  if (!far.length) return;
  const rim = far.filter(({ d }) => d > far[0]!.d - 0.2);
  breakUp(rink, rim[Math.floor(rng() * rim.length)]!.tile, t);
}

/** Drops everyone whose tile has been gone for `LAG_MS`, and with them whoever's went at nearly the same moment. */
function sink(lake: Lake, t: number): void {
  const goneAt = (k: Skater) => tileAt(lake.map, k.x, k.y)?.goneAt || Infinity;
  const first = Math.min(...dry(lake).map(goneAt));
  if (first + LAG_MS > t) return;
  for (const k of dry(lake)) if (goneAt(k) <= first + TIE_MS) splash(k, false, t);
  settle(lake, t);
}

function step(lake: Lake, t: number, rng: () => number): void {
  const { map } = lake;
  const landed = map.balls.filter((ball) => ball.landAt <= t);
  map.balls = map.balls.filter((ball) => ball.landAt > t);
  if (map.overAt) return;
  for (const { x, y } of landed) crack(map, x, y, t);
  if (map.thawAt <= t) thaw(map, t, rng);
  for (const k of Object.values(lake.bodies)) {
    // An earlier hop this step may have shoved this skater in, or decided the round.
    if (map.overAt || k.fellAt) continue;
    if (k.next && k.hoppedAt + HOP_MS <= t && holds(tileAt(map, k.x, k.y), t)) hop(lake, k, k.next, t, t);
    if (k.standAt <= t) land(map, k, k.x, k.y, t);
  }
  if (!map.overAt) sink(lake, t);
}

/** When a skater made a move, or null when it no longer counts: the tile was gone by then and the fall is on its way. */
function moment({ map }: Lake, k: Skater, { t, madeAt }: EngineCtx): number | null {
  const at = Math.max(0, madeAt, t - LAG_MS);
  return holds(tileAt(map, k.x, k.y), at) ? at : null;
}

export const thinIce = game({
  id: 'thin-ice',
  name: 'Thin Ice',
  blurb: 'Swipe to hop, tap to stomp. Every step cracks the ice. Stay dry.',
  players: [2, 8],
})
  .levels(LEVELS)
  .world((ice) => ({
    map(rng, players, round): Rink {
      const { cols, rows } = rinkFor(players);
      const holes = holesFor(ice.holes, cols, rows, players, rng);
      const tiles = Array.from({ length: cols * rows }, (_, i) => ({ cracks: 0, goneAt: holes.has(i) ? CUT_AT : 0 }));
      return { round, cols, rows, ice, tiles, balls: [], thrown: 0, thawAt: ice.thawAfterMs, overAt: 0, left: [] };
    },
    spawn(i, count, { round, cols, rows }): Skater {
      return {
        // Everyone moves along one place a round, so nobody keeps the same corner.
        ...spawns(count, cols, rows)[(i + round) % count]!,
        // A move of its own for each round, so the TV starts everyone afresh.
        move: { n: round * 10_000, kind: 'none', dir: 'down' },
        stompAt: 0, fellAt: 0, shoved: false, throwAt: 0, standAt: STAND_MS, hoppedAt: -HOP_MS, next: null, won: 0,
      };
    },
    leave(lake, playerId, { t }) {
      const at = Math.max(1, t);
      const k = lake.bodies[playerId];
      if (k && !lake.map.overAt) lake.map.left.push(k.fellAt || at);
      delete lake.bodies[playerId];
      settle(lake, at);
    },
    physics: { stepMs: STEP_MS, viewMs: VIEW_MS, step: (lake, t, rng) => step(lake, t + STEP_MS, rng) },
  }))
  .round({ count: ROUNDS, readyMs: READY_MS, playMs: PLAY_MS, outroMs: OUTRO_MS, score: (k) => k.won, over: ({ map }) => map.overAt > 0 })
  .control('hop', swipe('Swipe to hop'), (k, dir, lake, ctx) => {
    if (ctx.t < 0 || lake.map.overAt || k.fellAt) return;
    const at = moment(lake, k, ctx);
    if (at === null) return;
    // Swiped mid-hop: it goes off as this one lands, unless a newer swipe replaces it.
    if (at < k.hoppedAt + HOP_MS) k.next = dir;
    else hop(lake, k, dir, at, ctx.t);
  })
  .control('stomp', tap('Tap to stomp'), (k, _, lake, ctx) => {
    const { t } = ctx;
    if (t < 0 || lake.map.overAt) return;
    if (k.fellAt) {
      if (t >= k.throwAt) lob(lake, Object.keys(lake.bodies).find((id) => lake.bodies[id] === k)!, k, ctx);
      return;
    }
    if (moment(lake, k, ctx) === null || (k.stompAt && t < k.stompAt + STOMP_MS)) return;
    k.stompAt = Math.max(1, t);
    for (const [dx, dy] of Object.values(STEP)) crack(lake.map, k.x + dx, k.y + dy, t);
  })
  .build({
    tv({ map, bodies }, { startsAt, round }, scores) {
      /** On the server's clock; 0 stays 0. */
      const onClock = (t: number) => t && startsAt + t;
      return {
        round,
        startsAt,
        thawAt: startsAt + iceOf(map).thawAfterMs,
        /** Cracks a tile takes here, for the TV to draw thin ice as thin. */
        cracks: iceOf(map).cracks,
        overAt: onClock(map.overAt),
        cols: map.cols,
        rows: map.rows,
        tiles: map.tiles.map((tile): [cracks: number, goneAt: number] => [tile.cracks, onClock(tile.goneAt)]),
        skaters: Object.fromEntries(
          Object.entries(bodies).map(([id, { x, y, move, stompAt, fellAt, shoved, won }]) => [
            id,
            { x, y, move, stompAt: onClock(stompAt), fellAt: onClock(fellAt), shoved, won, score: scores[id]! },
          ]),
        ),
        balls: map.balls.map((ball) => ({ ...ball, landAt: onClock(ball.landAt) })),
      };
    },
    phone(k, { map }, { t }) {
      if (map.overAt) return { big: k.won ? `+${k.won}` : 'Brrr!' };
      if (k.fellAt) {
        const fill = Math.min(1, 1 - (k.throwAt - t) / (k.throwAt - k.fellAt === THROW_FIRST_MS ? THROW_FIRST_MS : THROW_MS));
        return {
          big: 'Splash!',
          note: fill === 1 ? 'Tap to throw a snowball' : 'Packing a snowball…',
          fill,
          buzz: t < k.fellAt + SPLASH_MS,
        };
      }
      // Only while a hop still counts: once the tile is gone the fall is on its way.
      const goneAt = tileAt(map, k.x, k.y)?.goneAt ?? 0;
      const breaking = goneAt > 0 && t <= goneAt;
      return {
        big: breaking ? 'Hop!' : undefined,
        note: breaking ? 'The ice is going!' : undefined,
        fill: k.stompAt ? Math.min(1, (t - k.stompAt) / STOMP_MS) : 1,
        buzz: breaking,
      };
    },
  });
