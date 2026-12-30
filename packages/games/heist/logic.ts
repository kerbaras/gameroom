import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';

export const COLS = 17;
export const ROWS = 9;
export const BRIEF_MS = 5_000;
export const ROUND_MS = 80_000;
export const RECAP_MS = 5_000;
export const JAM_MS = 3_000;
export const JAM_COOLDOWN_MS = 12_000;
export const STRIKES = 3;
export const SIGHT = 2;
/** How many guard steps a guard that noticed someone stays lit on the TV. */
export const REVEAL_TICKS = 3;
export const GEM_POINTS = 100;
export const ESCAPE_POINTS = 50;

export type Dir = 'up' | 'right' | 'down' | 'left';
export type Act = Dir | 'jam';
export type Phase = 'brief' | 'play' | 'recap';
export type Outcome = 'clean' | 'busted' | 'time';

const STEP: Record<Dir, [number, number]> = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };

export interface Vault {
  /** `#` wall, `S` the way in, `X` the way out, `*` a place a gem can lie, `.` floor. */
  plan: string[];
  /** Each guard walks its corners in order and then back to the first, by the shortest way. */
  patrols: Array<Array<[number, number]>>;
  tickMs: number;
}

/** One vault a round, each with more guards walking faster. */
export const VAULTS: Vault[] = [
  {
    plan: [
      '#################',
      '#S..#...*...#..*#',
      '#...#.##.##.#...#',
      '#.......#.......#',
      '#.##.#..*..#.##.#',
      '#.......#.......#',
      '#...#.##.##.#...#',
      '#*..#...*...#..X#',
      '#################',
    ],
    patrols: [
      [[5, 1], [11, 1]],
      [[1, 3], [7, 3], [7, 5], [1, 5]],
      [[9, 5], [15, 5], [15, 3], [9, 3]],
    ],
    tickMs: 700,
  },
  {
    plan: [
      '#################',
      '#S....#...#....*#',
      '#.##..#.*.#..##.#',
      '#.#.....*.....#.#',
      '#...##.###.##...#',
      '#.#...........#.#',
      '#.##..#.*.#..##.#',
      '#*....#...#....X#',
      '#################',
    ],
    patrols: [
      [[3, 3], [13, 3], [13, 5], [3, 5]],
      [[15, 2], [15, 6]],
      [[7, 1], [9, 1], [9, 2], [7, 2]],
      [[7, 7], [9, 7]],
    ],
    tickMs: 620,
  },
  {
    plan: [
      '#################',
      '#S..#..*..#....*#',
      '#...#.###.#.##..#',
      '#.......#.......#',
      '###.###.#.###.###',
      '#.......*.......#',
      '#..##.#.###.#...#',
      '#*....#..*..#..X#',
      '#################',
    ],
    patrols: [
      [[1, 5], [15, 5]],
      [[5, 1], [9, 1]],
      [[9, 3], [15, 3]],
      [[7, 7], [11, 7]],
    ],
    tickMs: 540,
  },
];
export const ROUNDS = VAULTS.length;

export const cell = (x: number, y: number) => y * COLS + x;
export const xy = (c: number): [number, number] => [c % COLS, Math.floor(c / COLS)];
const open = (plan: string[], x: number, y: number) => (plan[y]?.[x] ?? '#') !== '#';
export const find = (plan: string[], mark: string): number[] =>
  plan.flatMap((row, y) => [...row].flatMap((ch, x) => (ch === mark ? [cell(x, y)] : [])));

/** The shortest walk between two floor cells, without the first cell. */
export function walk(plan: string[], from: number, to: number): number[] {
  const prev = new Map<number, number>([[from, from]]);
  const queue = [from];
  for (const at of queue) {
    if (at === to) break;
    const [x, y] = xy(at);
    for (const [dx, dy] of Object.values(STEP)) {
      const next = cell(x + dx, y + dy);
      if (open(plan, x + dx, y + dy) && !prev.has(next)) {
        prev.set(next, at);
        queue.push(next);
      }
    }
  }
  if (!prev.has(to)) throw new Error(`no way from ${from} to ${to}`);
  const path: number[] = [];
  for (let at = to; at !== from; at = prev.get(at)!) path.unshift(at);
  return path;
}

/** A patrol as a closed loop of cells, each one step from the last. */
export const routeOf = (plan: string[], corners: Array<[number, number]>): number[] =>
  corners.flatMap(([x, y], i) => {
    const [nx, ny] = corners[(i + 1) % corners.length]!;
    return walk(plan, cell(x, y), cell(nx, ny));
  });

interface Guard {
  route: number[];
  at: number;
  /** Guard steps left of being lit on the TV. */
  lit: number;
}
interface Thief {
  at: number;
  /** A guard has them in sight: one more guard step there and they are caught. */
  spotted: boolean;
  out: boolean;
  /** Bumps each time they are caught, so screens can react. */
  caught: number;
}
interface State {
  /** Everyone still playing, in joining order. */
  order: string[];
  round: number;
  phase: Phase;
  phaseEndsAt: number;
  lookout: string;
  plan: string[];
  start: number;
  exit: number;
  tickMs: number;
  tickAt: number;
  guards: Guard[];
  gems: number[];
  thieves: Record<string, Thief>;
  strikes: number;
  loot: number;
  jamUntil: number;
  jamReadyAt: number;
  outcome: Outcome | null;
}

const facing = (g: Guard): Dir => {
  const [x, y] = xy(g.route[g.at]!);
  const [px, py] = xy(g.route[(g.at + g.route.length - 1) % g.route.length]!);
  return x > px ? 'right' : x < px ? 'left' : y > py ? 'down' : 'up';
};

/** The cells a guard is watching: its own and the next few ahead, up to a wall. */
export function sightOf(plan: string[], at: number, dir: Dir): number[] {
  const seen = [at];
  let [x, y] = xy(at);
  for (let i = 0; i < SIGHT; i++) {
    x += STEP[dir][0];
    y += STEP[dir][1];
    if (!open(plan, x, y)) break;
    seen.push(cell(x, y));
  }
  return seen;
}

const jammed = (s: State, ctx: Ctx) => ctx.now() < s.jamUntil;
const active = (s: State) => Object.entries(s.thieves).filter(([, t]) => !t.out);

function setUp(s: State, ctx: Ctx) {
  const vault = VAULTS[s.round]!;
  const crew = s.order.filter((id) => id !== s.lookout);
  s.plan = vault.plan;
  s.start = find(vault.plan, 'S')[0]!;
  s.exit = find(vault.plan, 'X')[0]!;
  s.tickMs = vault.tickMs;
  s.guards = vault.patrols.slice(0, s.round + 2).map((corners) => {
    const route = routeOf(vault.plan, corners);
    return { route, at: Math.floor(ctx.rng() * route.length), lit: 0 };
  });
  const spots = find(vault.plan, '*');
  while (spots.length > Math.min(5, 2 + crew.length)) spots.splice(Math.floor(ctx.rng() * spots.length), 1);
  s.gems = spots;
  s.thieves = Object.fromEntries(crew.map((id) => [id, { at: s.start, spotted: false, out: false, caught: 0 }]));
  s.strikes = 0;
  s.jamUntil = 0;
  s.jamReadyAt = 0;
  s.outcome = null;
  s.phase = 'brief';
  s.phaseEndsAt = ctx.setTimer('phase', BRIEF_MS);
}

const scores = (s: State) => Object.fromEntries(s.order.map((id) => [id, s.loot]));

function finish(s: State, ctx: Ctx, outcome: Outcome) {
  ctx.clearTimer('tick');
  s.outcome = outcome;
  s.phase = 'recap';
  for (const t of Object.values(s.thieves)) t.spotted = false;
  s.phaseEndsAt = ctx.setTimer('phase', RECAP_MS);
}

function catchThief(s: State, ctx: Ctx, id: string, guard: Guard) {
  const t = s.thieves[id]!;
  t.at = s.start;
  t.spotted = false;
  t.caught++;
  guard.lit = REVEAL_TICKS;
  s.strikes++;
  if (s.strikes >= STRIKES) finish(s, ctx, 'busted');
}

/** Guards never look into the doorways, so nobody is caught the moment they arrive. */
const safe = (s: State, at: number) => at === s.start || at === s.exit;

function watch(s: State, ctx: Ctx) {
  for (const [id, t] of active(s)) {
    if (s.phase !== 'play') return;
    if (safe(s, t.at)) {
      t.spotted = false;
      continue;
    }
    const guard = s.guards.find((g) => sightOf(s.plan, g.route[g.at]!, facing(g)).includes(t.at));
    if (!guard) t.spotted = false;
    else if (t.spotted || guard.route[guard.at] === t.at) catchThief(s, ctx, id, guard);
    else {
      t.spotted = true;
      guard.lit = REVEAL_TICKS;
    }
  }
}

const seen = (s: State, at: number) => s.guards.some((g) => sightOf(s.plan, g.route[g.at]!, facing(g)).includes(at));

/** Once the last gem is gone, everyone standing on the way out is out, whoever took the gem. */
function escape(s: State) {
  if (s.gems.length > 0) return;
  for (const [, t] of active(s)) {
    if (t.at !== s.exit) continue;
    t.out = true;
    t.spotted = false;
    s.loot += ESCAPE_POINTS;
  }
}

/** The player after `from` in seat order takes the lookout's phone. */
const nextLookout = (s: State, from: number) => s.order[(from + 1) % s.order.length]!;

function settle(s: State, ctx: Ctx) {
  if (s.phase === 'play' && active(s).length === 0) finish(s, ctx, 'clean');
}

export const heist = defineGame({
  id: 'heist',
  name: 'Heist',
  blurb: 'One phone sees the guards. Everyone else sneaks out the gems.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.object({ act: z.enum(['up', 'right', 'down', 'left', 'jam']) }),

  init(ctx, players): State {
    const s = { order: players.map((p) => p.id), round: 0, loot: 0, lookout: players[0]!.id } as State;
    setUp(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, { act }) {
    if (s.phase !== 'play') return;
    if (act === 'jam') {
      if (playerId !== s.lookout || ctx.now() < s.jamReadyAt) return;
      s.jamUntil = ctx.now() + JAM_MS;
      s.jamReadyAt = ctx.now() + JAM_COOLDOWN_MS;
      for (const t of Object.values(s.thieves)) t.spotted = false;
      return;
    }
    const t = s.thieves[playerId];
    if (!t || t.out) return;
    const [x, y] = xy(t.at);
    const [nx, ny] = [x + STEP[act][0], y + STEP[act][1]];
    if (!open(s.plan, nx, ny)) return;
    t.at = cell(nx, ny);
    const gem = s.gems.indexOf(t.at);
    if (gem >= 0) {
      s.gems.splice(gem, 1);
      s.loot += GEM_POINTS;
    }
    // Walking into a guard is the one thing that needs no second look.
    const guard = s.guards.find((g) => g.route[g.at] === t.at);
    // The portal opens with the last gem, whatever happens to the thief who took it.
    escape(s);
    if (guard && !jammed(s, ctx) && !safe(s, t.at)) catchThief(s, ctx, playerId, guard);
    // A warning is for the spot the thief was seen in: out of sight, the next sighting warns again.
    else if (!seen(s, t.at)) t.spotted = false;
    settle(s, ctx);
  },

  onTimer(s, ctx, name) {
    if (name === 'tick') {
      s.tickAt = ctx.setTimer('tick', s.tickMs);
      if (jammed(s, ctx)) return;
      for (const g of s.guards) {
        g.at = (g.at + 1) % g.route.length;
        g.lit = Math.max(0, g.lit - 1);
      }
      watch(s, ctx);
      return;
    }
    if (s.phase === 'brief') {
      s.phase = 'play';
      s.phaseEndsAt = ctx.setTimer('phase', ROUND_MS);
      s.tickAt = ctx.setTimer('tick', s.tickMs);
    } else if (s.phase === 'play') finish(s, ctx, 'time');
    else if (s.round + 1 >= ROUNDS) ctx.end(scores(s));
    else {
      s.round++;
      s.lookout = nextLookout(s, s.order.indexOf(s.lookout));
      setUp(s, ctx);
    }
  },

  onLeave(s, ctx, playerId) {
    const seat = s.order.indexOf(playerId);
    s.order = s.order.filter((id) => id !== playerId);
    delete s.thieves[playerId];
    if (s.order.length < 2) {
      ctx.clearTimer('tick');
      ctx.clearTimer('phase');
      ctx.end(scores(s));
      return;
    }
    if (playerId === s.lookout) {
      // Someone has to watch the guards: the next player puts their thief down and takes over.
      s.lookout = nextLookout(s, seat - 1);
      delete s.thieves[s.lookout];
    }
    settle(s, ctx);
  },

  /** The TV shows the vault and the thieves, and only the guards that have just noticed someone. */
  tvView: (s) => ({
    round: s.round,
    phase: s.phase,
    phaseEndsAt: s.phaseEndsAt,
    lookout: s.lookout,
    plan: s.plan,
    gems: s.gems,
    thieves: s.thieves,
    strikes: s.strikes,
    loot: s.loot,
    jamUntil: s.jamUntil,
    tickMs: s.tickMs,
    outcome: s.outcome,
    guards: s.guards
      .filter((g) => s.phase === 'recap' || g.lit > 0)
      .map((g) => ({ at: g.route[g.at]!, dir: facing(g), route: s.phase === 'recap' ? g.route : [] })),
  }),

  /** The lookout's phone has the guards and no thieves; a thief's phone has neither. */
  padView: (s, playerId) => {
    const common = { round: s.round, phase: s.phase, phaseEndsAt: s.phaseEndsAt, strikes: s.strikes, loot: s.loot, outcome: s.outcome };
    if (playerId === s.lookout) {
      return {
        ...common,
        role: 'lookout' as const,
        plan: s.plan,
        tickMs: s.tickMs,
        jamUntil: s.jamUntil,
        jamReadyAt: s.jamReadyAt,
        guards: s.guards.map((g) => ({ at: g.route[g.at]!, dir: facing(g), route: g.route, sight: sightOf(s.plan, g.route[g.at]!, facing(g)) })),
      };
    }
    const t = s.thieves[playerId];
    return {
      ...common,
      role: 'thief' as const,
      spotted: t?.spotted ?? false,
      out: t?.out ?? false,
      caught: t?.caught ?? 0,
      gateOpen: s.gems.length === 0,
      jamUntil: s.jamUntil,
    };
  },
});
