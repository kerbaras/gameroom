import { game, swipe, tap, type World } from '@tapup/engine';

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
export type Phase = 'brief' | 'play' | 'recap';
export type Outcome = 'clean' | 'busted' | 'time' | 'left';
export const ENDINGS: Record<Outcome, string> = { clean: 'Clean getaway!', busted: 'Busted!', time: 'Out of time!', left: 'The crew left!' };
/** Every vault's `tickMs` is a multiple of this. */
const STEP_MS = 20;

const STEP: Record<Dir, [number, number]> = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };

export interface Vault {
  /** `#` wall, `S` the way in, `X` the way out, `*` a place a gem can lie, `.` floor. */
  plan: string[];
  /** Each guard walks its corners in order and then back to the first, by the shortest way. */
  patrols: Array<Array<[number, number]>>;
  tickMs: number;
}

/** The museum: one vault a round, each with more guards walking faster. */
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

const BANK: Vault[] = [
  {
    plan: [
      '#################',
      '#S....#.*.#....*#',
      '#.###.#...#.###.#',
      '#...............#',
      '#.#.##..*..##.#.#',
      '#...............#',
      '#.###.#...#.###.#',
      '#*....#.*.#....X#',
      '#################',
    ],
    patrols: [
      [[1, 3], [15, 3]],
      [[15, 5], [1, 5]],
      [[7, 1], [9, 1], [9, 2], [7, 2]],
    ],
    tickMs: 640,
  },
  {
    plan: [
      '#################',
      '#S......*......*#',
      '#.#.#.#.#.#.#.#.#',
      '#...............#',
      '#.#.#.#.#.#.#.#.#',
      '#.......*.......#',
      '#.#.#.#.#.#.#.#.#',
      '#*......*......X#',
      '#################',
    ],
    patrols: [
      [[1, 3], [15, 3]],
      [[15, 5], [1, 5]],
      [[5, 1], [5, 7]],
      [[11, 7], [11, 1]],
    ],
    tickMs: 580,
  },
  {
    plan: [
      '#################',
      '#S..#...*...#..*#',
      '#...#.#####.#...#',
      '#.......*.......#',
      '#.###.#...#.###.#',
      '#.....#.*.#.....#',
      '#.#.###.#.###.#.#',
      '#*......#......X#',
      '#################',
    ],
    patrols: [
      [[1, 3], [15, 3]],
      [[5, 1], [11, 1]],
      [[7, 5], [9, 5], [9, 4], [7, 4]],
      [[2, 7], [7, 7]],
      [[14, 7], [9, 7]],
    ],
    tickMs: 520,
  },
];

const CASINO: Vault[] = [
  {
    plan: [
      '#################',
      '#S......*......*#',
      '#..##..##..##...#',
      '#...............#',
      '#.##..##*.##..#.#',
      '#...............#',
      '#...##..##..##..#',
      '#*......*......X#',
      '#################',
    ],
    patrols: [
      [[1, 3], [15, 3], [15, 5], [1, 5]],
      [[5, 1], [11, 1]],
      [[11, 7], [5, 7]],
      [[1, 2], [1, 6]],
    ],
    tickMs: 580,
  },
  {
    plan: [
      '#################',
      '#S...#..*..#...*#',
      '#.#.....#.....#.#',
      '#...##.....##...#',
      '#.#.#..#*#..#.#.#',
      '#...##.....##...#',
      '#.#.....#.....#.#',
      '#*...#..*..#...X#',
      '#################',
    ],
    patrols: [
      [[6, 3], [10, 3], [10, 5], [6, 5]],
      [[3, 1], [3, 7]],
      [[13, 7], [13, 1]],
      [[1, 2], [1, 6]],
      [[15, 6], [15, 2]],
    ],
    tickMs: 520,
  },
  {
    plan: [
      '#################',
      '#S..#..*#*..#..*#',
      '#...#.......#...#',
      '#.#...#.#.#...#.#',
      '#...#...*...#...#',
      '#.#...#.#.#...#.#',
      '#...#.......#...#',
      '#*..#...#...#..X#',
      '#################',
    ],
    patrols: [
      [[5, 2], [11, 2]],
      [[11, 6], [5, 6]],
      [[3, 2], [3, 6]],
      [[13, 6], [13, 2]],
      [[5, 4], [11, 4]],
      [[15, 2], [15, 6]],
    ],
    tickMs: 460,
  },
];

/** A level is a building: its three vaults, how many guards walk the first one, and what it is built of. */
interface Building {
  look: 'museum' | 'bank' | 'casino';
  vaults: Vault[];
  /** A guard more walks each vault after it. */
  guards: number;
}
export const LEVELS: Array<{ id: string; name: string; is: Building }> = [
  { id: 'museum', name: 'Museum', is: { look: 'museum', vaults: VAULTS, guards: 2 } },
  { id: 'bank', name: 'Bank', is: { look: 'bank', vaults: BANK, guards: 3 } },
  { id: 'casino', name: 'Casino', is: { look: 'casino', vaults: CASINO, guards: 4 } },
];
export const ROUNDS = 3;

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
interface Body {
  role: 'lookout' | 'thief';
  at: number;
  /** A guard has them in sight: one more guard step there and they are caught. */
  spotted: boolean;
  out: boolean;
  /** Bumps each time they are caught, so screens can react. */
  caught: number;
  /** Caught, and not a step taken since. */
  back: boolean;
  /** Where they last swiped: a tap goes that way again. */
  last: Dir | null;
}
interface Level {
  /** The building's look. A vault entered before there were levels has none: it is the museum. */
  look?: Building['look'];
  plan: string[];
  tickMs: number;
  start: number;
  exit: number;
  /** Who sees the guards as the round starts, by their place in the order they joined. */
  lookout: number;
  guards: Guard[];
  gems: number[];
  strikes: number;
  /** What the crew has made in this vault, and in the ones before it. */
  loot: number;
  banked: number;
  /** In ms since the round started. */
  jamUntil: number;
  jamReadyAt: number;
  outcome: Outcome | null;
}
type Heist = World<Level, Body>;

/** What the lookout's phone draws. */
export interface GuardMap {
  look: Building['look'];
  plan: string[];
  tickMs: number;
  guards: Array<{ at: number; dir: Dir; route: number[]; sight: number[] }>;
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

const active = ({ bodies }: Heist) => Object.values(bodies).filter(({ role, out }) => role === 'thief' && !out);
const lookoutOf = ({ bodies }: Heist) => Object.keys(bodies).find((id) => bodies[id]!.role === 'lookout') ?? '';
/**
 * Who watches the guards when it is the turn of the player at `turn`, so that somebody who is here can always sneak. The
 * only player here puts the guards down for the next player, whose phone is gone. A player whose phone is gone hands them
 * to the next one here who leaves somebody sneaking, when there is one.
 */
function watcherOf(order: string[], turn: number, away: string[], sneaks: (id: string) => boolean = () => true): string {
  const here = order.map((_, i) => order[(turn + i) % order.length]!).filter((id) => !away.includes(id));
  if (here[0] === order[turn]) return here.length > 1 ? order[turn]! : order[(turn + 1) % order.length]!;
  return here.find((id) => here.some((other) => other !== id && sneaks(other))) ?? order[turn]!;
}

/** The guards move as phones come and go, and a player who put them down or handed them on sneaks. */
function relieve(world: Heist) {
  const { bodies, away } = world;
  const order = Object.keys(bodies);
  const [from, to] = [lookoutOf(world), watcherOf(order, order.indexOf(lookoutOf(world)), away, (id) => !bodies[id]!.out)];
  if (to === from) return;
  bodies[from]!.role = 'thief';
  Object.assign(bodies[to]!, { role: 'lookout', spotted: false });
}

/** The turn as lookout passes to the next player in the order they joined, and over one whose phone is gone. */
function nextLookout(before: Heist): number {
  const order = Object.keys(before.bodies);
  return order.indexOf(watcherOf(order, (order.indexOf(lookoutOf(before)) + 1) % order.length, before.away));
}

function finish(world: Heist, outcome: Outcome) {
  world.map.outcome = outcome;
  for (const body of Object.values(world.bodies)) body.spotted = false;
}

function catchThief(world: Heist, thief: Body, guard: Guard) {
  Object.assign(thief, { at: world.map.start, spotted: false, back: true, last: null });
  thief.caught++;
  guard.lit = REVEAL_TICKS;
  if (++world.map.strikes >= STRIKES) finish(world, 'busted');
}

/** Guards never look into the doorways, so nobody is caught the moment they arrive. */
const safe = ({ start, exit }: Level, at: number) => at === start || at === exit;
const standingOn = ({ guards }: Level, at: number) => guards.find((g) => g.route[g.at] === at);
/** The guard looking at a cell. Where patrols cross, the one standing on it comes first: that guard needs no second look. */
const seenBy = (map: Level, at: number) => standingOn(map, at) ?? map.guards.find((g) => sightOf(map.plan, g.route[g.at]!, facing(g)).includes(at));

function watch(world: Heist) {
  for (const thief of active(world)) {
    if (world.map.outcome) return;
    const guard = safe(world.map, thief.at) ? undefined : seenBy(world.map, thief.at);
    if (!guard) thief.spotted = false;
    else if (thief.spotted || guard.route[guard.at] === thief.at) catchThief(world, thief, guard);
    else {
      thief.spotted = true;
      guard.lit = REVEAL_TICKS;
    }
  }
}

/** Once the last gem is gone, everyone standing on the way out is out, whoever took the gem. */
function escape(world: Heist) {
  const { map } = world;
  if (map.gems.length > 0) return;
  for (const thief of active(world)) {
    if (thief.at !== map.exit) continue;
    thief.out = true;
    thief.spotted = false;
    map.loot += ESCAPE_POINTS;
  }
}

/** The getaway is clean once nobody is left inside. It does not wait for a phone that is gone when somebody made it out. */
function settle(world: Heist) {
  const { bodies, away } = world;
  const inside = Object.keys(bodies).filter((id) => bodies[id]!.role === 'thief' && !bodies[id]!.out);
  const someoneOut = Object.values(bodies).some(({ out }) => out);
  if (!world.map.outcome && inside.every((id) => someoneOut && away.includes(id))) finish(world, 'clean');
}

function step(world: Heist, thief: Body, dir: Dir, t: number) {
  const { map } = world;
  if (t < 0 || map.outcome || thief.out) return;
  thief.last = dir;
  const [x, y] = xy(thief.at);
  const [nx, ny] = [x + STEP[dir][0], y + STEP[dir][1]];
  if (!open(map.plan, nx, ny)) return;
  thief.at = cell(nx, ny);
  thief.back = false;
  const gem = map.gems.indexOf(thief.at);
  if (gem >= 0) {
    map.gems.splice(gem, 1);
    map.loot += GEM_POINTS;
  }
  // Walking into a guard is the one thing that needs no second look.
  const guard = standingOn(map, thief.at);
  // The portal opens with the last gem, whatever happens to the thief who took it.
  escape(world);
  if (guard && t >= map.jamUntil && !safe(map, thief.at)) catchThief(world, thief, guard);
  // A warning is for the spot the thief was seen in: out of sight, the next sighting warns again.
  else if (!seenBy(map, thief.at)) thief.spotted = false;
  settle(world);
}

export const heist = game({
  id: 'heist',
  name: 'Heist',
  blurb: 'One phone sees the guards. Everyone else sneaks out the gems.',
  players: [2, 8],
})
  .levels(LEVELS)
  .world<Level, Body>((building) => ({
    map(rng, players, round, before) {
      const { plan, patrols, tickMs } = building.vaults[round - 1]!;
      const guards = patrols.slice(0, building.guards + round - 1).map((corners) => {
        const route = routeOf(plan, corners);
        return { route, at: Math.floor(rng() * route.length), lit: 0 };
      });
      const gems = find(plan, '*');
      while (gems.length > Math.min(5, 1 + players)) gems.splice(Math.floor(rng() * gems.length), 1);
      return {
        look: building.look, plan, tickMs, guards, gems,
        start: find(plan, 'S')[0]!,
        exit: find(plan, 'X')[0]!,
        lookout: before ? nextLookout(before) : 0,
        strikes: 0,
        loot: 0,
        banked: before ? before.map.banked + before.map.loot : 0,
        jamUntil: 0,
        jamReadyAt: 0,
        outcome: null,
      };
    },
    spawn: (index, _count, { start, lookout }) => ({
      role: index === lookout ? 'lookout' : 'thief', at: start, spotted: false, out: false, caught: 0, back: false, last: null,
    }),
    leave(world, playerId) {
      const { bodies } = world;
      const order = Object.keys(bodies);
      // Someone has to watch the guards: the next player puts their thief down and takes over.
      if (bodies[playerId]?.role === 'lookout') bodies[order[(order.indexOf(playerId) + 1) % order.length]!]!.role = 'lookout';
      delete bodies[playerId];
      if (!world.map.outcome && order.length <= 2) finish(world, 'left');
      settle(world);
    },
    physics: {
      stepMs: STEP_MS,
      step(world, t) {
        const { map } = world;
        if (map.outcome) return;
        relieve(world);
        settle(world);
        if (map.outcome) return;
        const now = t + STEP_MS;
        if (now >= ROUND_MS) return finish(world, 'time');
        if (now % map.tickMs || now < map.jamUntil) return;
        for (const guard of map.guards) {
          guard.at = (guard.at + 1) % guard.route.length;
          guard.lit = Math.max(0, guard.lit - 1);
        }
        watch(world);
      },
    },
  }))
  .round({
    count: ROUNDS,
    readyMs: BRIEF_MS,
    playMs: ROUND_MS,
    outroMs: RECAP_MS,
    // The crew shares what it makes.
    score: (_body, { map }) => map.loot,
    over: ({ map }) => !!map.outcome,
  })
  .control('step', swipe('Swipe to sneak'), (thief, dir, world, { t }) => step(world, thief, dir, t))
  .control('again', tap('Tap to step again'), (thief, _tap, world, { t }) => {
    if (thief.last) step(world, thief, thief.last, t);
  })
  .control('jam', tap('Tap to jam the guards'), (_body, _tap, { map, bodies }, { t }) => {
    if (map.outcome || t < map.jamReadyAt) return;
    map.jamUntil = t + JAM_MS;
    map.jamReadyAt = t + JAM_COOLDOWN_MS;
    for (const thief of Object.values(bodies)) thief.spotted = false;
  })
  .seats({ thief: ['step', 'again'], lookout: ['jam'] })
  .build({
    /** The TV shows the vault and the thieves, and only the guards that have just noticed someone. */
    tv(world, { round, t, startsAt, finishAt, endsAt }) {
      const { map, bodies } = world;
      const phase: Phase = map.outcome ? 'recap' : t > 0 ? 'play' : 'brief';
      return {
        round: round - 1,
        phase,
        phaseEndsAt: { brief: startsAt, play: finishAt, recap: endsAt }[phase],
        lookout: lookoutOf(world),
        look: map.look ?? 'museum',
        plan: map.plan,
        gems: map.gems,
        thieves: Object.fromEntries(
          Object.entries(bodies).flatMap(([id, { role, at, spotted, out, caught }]) => (role === 'thief' ? [[id, { at, spotted, out, caught }]] : [])),
        ),
        strikes: map.strikes,
        loot: map.banked + map.loot,
        jamUntil: startsAt + map.jamUntil,
        tickMs: map.tickMs,
        outcome: map.outcome,
        guards: map.guards
          .filter((g) => map.outcome || g.lit > 0)
          .map((g) => ({ at: g.route[g.at]!, dir: facing(g), route: map.outcome ? g.route : [] })),
      };
    },
    phone({ role, spotted, out, back }, { map }, { t }) {
      const charging = map.jamReadyAt - t;
      const [big, note] =
        role === 'lookout'
          ? t < map.jamUntil ? [undefined, 'Guards jammed!']
            : charging > 0 ? [undefined, `Jammer charging ${Math.ceil(charging / 1000)}`]
            : [undefined, 'Tap to jam the guards']
          : out ? ['Out!', 'You made it out']
          : spotted ? ['Spotted!', 'Move!']
          : back ? ['Caught!', 'You are back at the stairs']
          : map.gems.length === 0 ? ['Run!', 'Every gem is grabbed. Get to the portal']
          : [undefined, 'Listen to the lookout'];
      return { seat: role, big, note, done: role === 'thief' && out, buzz: spotted || back };
    },
    /** The lookout's phone has the guards and no thieves; a thief's phone has neither. */
    scene({ role }, { map: { look = 'museum', plan, tickMs, guards } }): GuardMap | undefined {
      if (role !== 'lookout') return undefined;
      return { look, plan, tickMs, guards: guards.map((g) => ({ at: g.route[g.at]!, dir: facing(g), route: g.route, sight: sightOf(plan, g.route[g.at]!, facing(g)) })) };
    },
  });
