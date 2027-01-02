import type { Avatar } from '@tapup/engine/avatar';
import { game, swipe, tap, type Clock, type World } from '@tapup/engine';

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

type Cell = readonly [gx: number, gy: number];
/** A house to hide in: its rooms, how they are joined, and how far a flashlight reaches in it. */
export interface House {
  /** The rooms, by their place on a grid of rooms, in the order a ring of corridors joins them. */
  rooms: readonly Cell[];
  /** Corridors across the ring, between two rooms by their place in it. */
  shortcuts: ReadonlyArray<readonly [number, number]>;
  light: number;
}
const COTTAGE: Pick<House, 'rooms' | 'shortcuts'> = {
  rooms: [[0, 0], [1, 0], [2, 0], [2, 1], [1, 1], [0, 1]],
  shortcuts: [[1, 4]],
};
export const HOUSES = {
  cottage: { ...COTTAGE, light: LIGHT },
  mansion: {
    // Twelve rooms, four by three, on one ring that winds through all of them.
    rooms: [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [2, 2], [2, 1], [1, 1], [1, 2], [0, 2], [0, 1]],
    shortcuts: [[1, 8], [2, 7]],
    light: LIGHT,
  },
  blackout: { ...COTTAGE, light: 1 },
} satisfies Record<string, House>;
export type HouseId = keyof typeof HOUSES;

export const LEVELS: Array<{ id: HouseId; name: string; is: HouseId }> = [
  { id: 'cottage', name: 'Cottage', is: 'cottage' },
  { id: 'mansion', name: 'Mansion', is: 'mansion' },
  { id: 'blackout', name: 'Blackout', is: 'blackout' },
];

/** A round from before there were houses was played in the Cottage. */
export const houseOf = (id?: HouseId): House => HOUSES[id ?? 'cottage'];
/** What the hider earns for each seeker who never finds them. */
export const HIDDEN_POINTS = 2;

export const DIRS = ['up', 'right', 'down', 'left'] as const;
export type Dir = (typeof DIRS)[number];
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

export interface Look {
  avatar: Avatar;
  color: string;
}

type Role = 'hider' | 'seeker' | 'squeezed';

interface Body extends Walker {
  role: Role;
  /** Still has a turn to hide coming. */
  waits: boolean;
  /** What this round has paid them so far. */
  gained: number;
  look: Look;
}

interface Level {
  /** Absent on a round from before there were houses. */
  house?: HouseId;
  /** One string per row, `#` for floor. */
  grid: string[];
  /** The lamp, where the seekers wait and start from. */
  home: Spot;
  /** Where the hider starts: the room farthest from the lamp. Absent on a round from before hiders started apart. */
  den?: Spot;
  /** Who hides this round and who still will, by their place in the order they joined. Redrawn each round, with those whose phone is away last. */
  turns: number[];
  /** Seekers who squeezed in, first first. */
  found: string[];
  /** The lights are on: everyone is in, or the time is up. */
  done: boolean;
}

type Vault = World<Level, Body>;

/** The lit vault, as a phone draws it. */
export interface Lit {
  house?: HouseId;
  grid: string[];
  home: Spot;
  phase: Phase;
  spot: Walker;
  /** The hider and everyone squeezed in with them. */
  inside: Look[];
  lights: Array<Look & { at: Walker }>;
}

export const isFloor = (grid: string[], x: number, y: number): boolean => grid[y]?.[x] === '#';

/**
 * A house's rooms on a grid, joined in a ring with its shortcuts, like the sprite kit's vault: the Cottage is six rooms,
 * three by two, with one shortcut. A room and its walls take six tiles across and five down, so a bigger house is a bigger map.
 */
export function vault(rng: () => number, house: House = HOUSES.cottage): { grid: string[]; rooms: Spot[] } {
  const int = (n: number) => Math.floor(rng() * n);
  const across = Math.max(...house.rooms.map(([gx]) => gx)) * 6 + COLS - 12;
  const down = Math.max(...house.rooms.map(([, gy]) => gy)) * 5 + ROWS - 5;
  const cells = Array.from({ length: down }, () => Array<boolean>(across).fill(false));
  const rooms: Spot[] = [];
  for (const [gx, gy] of house.rooms) {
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
  for (const [a, b] of house.shortcuts) join(rooms[a]!, rooms[b]!);
  return { grid: cells.map((row) => row.map((floor) => (floor ? '#' : '.')).join('')), rooms };
}

/** How many steps it is from `from` to every tile that can be walked to, by `x,y`. */
export function stepsFrom(grid: string[], from: Spot): Map<string, number> {
  const steps = new Map([[`${from.x},${from.y}`, 0]]);
  const queue = [from];
  for (const { x, y } of queue) {
    for (const [dx, dy] of Object.values(STEP)) {
      const next = { x: x + dx, y: y + dy };
      if (!isFloor(grid, next.x, next.y) || steps.has(`${next.x},${next.y}`)) continue;
      steps.set(`${next.x},${next.y}`, steps.get(`${x},${y}`)! + 1);
      queue.push(next);
    }
  }
  return steps;
}

/** The phone is tall and the vault is wide, so the phone shows it mirrored along its diagonal, and a hider's swipes turn with it. */
export const TURN: Record<Dir, Dir> = { up: 'left', left: 'up', down: 'right', right: 'down' };

const searching = ({ bodies }: Vault): string[] => Object.keys(bodies).filter((id) => bodies[id]!.role === 'seeker');
const hiderOf = ({ bodies }: Vault): string => Object.keys(bodies).find((id) => bodies[id]!.role === 'hider') ?? '';
const phaseOf = ({ map }: Vault, t: number): Phase => (map.done ? 'reveal' : t < HIDE_MS ? 'hide' : 'seek');
const stop = (walker: Walker): void => void (walker.dir = walker.want = null);

function walk(grid: string[], walker: Walker, now: number): void {
  const open = (dir: Dir | null): dir is Dir => !!dir && isFloor(grid, walker.x + STEP[dir][0], walker.y + STEP[dir][1]);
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

function reveal(world: Vault): void {
  const hider = world.bodies[hiderOf(world)];
  if (hider) hider.gained = HIDDEN_POINTS * searching(world).length;
  world.map.done = true;
}

/** Squeezes in every seeker standing on the hiding spot. The earlier you find it, the more it pays; a tie pays the same. */
function squeeze(world: Vault): void {
  const spot = world.bodies[hiderOf(world)]!;
  const seekers = searching(world);
  for (const id of seekers) {
    const body = world.bodies[id]!;
    if (body.x !== spot.x || body.y !== spot.y) continue;
    body.gained = seekers.length;
    body.role = 'squeezed';
    world.map.found.push(id);
    stop(body);
  }
  if (!searching(world).length) reveal(world);
}

/** Moves are timed from the start of the round; the screens glide by the server's clock. */
const shown = ({ x, y, fromX, fromY, movedAt, dir, want }: Walker, { startsAt }: Clock): Walker => ({ x, y, fromX, fromY, movedAt: startsAt + movedAt, dir, want });

const pick = <T>(items: T[], rng: () => number): T => items[Math.floor(rng() * items.length)]!;

export const sardines = game({
  id: 'sardines',
  name: 'Sardines',
  blurb: 'One hides in the dark, the rest search by flashlight. Find them and squeeze in.',
  players: [2, 8],
})
  .levels(LEVELS)
  .world<Level, Body>((id) => ({
    map(rng, players, _round, before) {
      const { grid, rooms } = vault(rng, HOUSES[id]);
      // The first round draws everyone who gets a turn, so one who leaves takes theirs along.
      const left = before ? Object.values(before.bodies).flatMap(({ waits }, i) => (waits ? [i] : [])) : Array.from({ length: players }, (_, i) => i);
      const turns: number[] = [];
      while (left.length && turns.length < MAX_ROUNDS) turns.push(...left.splice(Math.floor(rng() * left.length), 1));
      // A player whose phone is away hides after those whose phone is here: they may be back by then, and keep their turn either way.
      const ids = Object.keys(before?.bodies ?? {});
      const away = (i: number) => Number(!!before?.away?.includes(ids[i]!));
      turns.sort((a, b) => away(a) - away(b));
      const home = pick(rooms, rng);
      // The hider starts as far from the seekers as the house allows, so one who hardly moves still takes a search to find.
      const steps = stepsFrom(grid, home);
      const far = (room: Spot) => steps.get(`${room.x},${room.y}`)!;
      const den = rooms.reduce((a, b) => (far(b) > far(a) ? b : a));
      return { house: id, grid, home, den, turns, found: [], done: false };
    },
    spawn(index, _count, { home, den = home, turns }, _before, { avatar, color }) {
      const role = index === turns[0] ? 'hider' : 'seeker';
      const { x, y } = role === 'hider' ? den : home;
      return { x, y, fromX: x, fromY: y, movedAt: 0, dir: null, want: null, role, waits: turns.indexOf(index) > 0, gained: 0, look: { avatar, color } };
    },
    // A phone that dropped cannot tap to stop, so its player stands still until it is back.
    away: stop,
    leave(world, playerId) {
      const { map, bodies } = world;
      const hid = bodies[playerId]?.role === 'hider';
      delete bodies[playerId];
      map.found = map.found.filter((id) => id !== playerId);
      if (!map.done && (hid || !searching(world).length)) reveal(world);
    },
    physics: {
      stepMs: STEP_MS,
      viewMs: STEP_MS,
      step(world, t) {
        const { map, bodies } = world;
        if (map.done) return;
        const now = t + STEP_MS;
        const hider = bodies[hiderOf(world)]!;
        if (now < HIDE_MS) return walk(map.grid, hider, now);
        if (now >= HIDE_MS + SEEK_MS) return reveal(world);
        // A hider who is at the lamp when the time is up is found by everyone at once.
        if (t < HIDE_MS) stop(hider);
        else for (const id of searching(world)) walk(map.grid, bodies[id]!, now);
        squeeze(world);
      },
    },
  }))
  .round({
    count: MAX_ROUNDS,
    decided: ({ bodies }) => Object.values(bodies).every(({ waits }) => !waits),
    readyMs: 0,
    playMs: HIDE_MS + SEEK_MS,
    outroMs: REVEAL_MS,
    score: ({ gained }) => gained,
    over: ({ map }) => map.done,
  })
  .control('walk', swipe('Swipe to walk'), (body, dir) => {
    body.want = body.role === 'hider' ? TURN[dir] : dir;
  })
  .control('stop', tap('Tap to stop'), stop)
  .seats({ walking: ['walk', 'stop'], still: [] })
  .build({
    tv(world, clock, scores) {
      const { map, bodies } = world;
      const phase = phaseOf(world, clock.t);
      const hider = hiderOf(world);
      const spot = bodies[hider];
      const lights = searching(world);
      // The hiding spot stays off the TV until a flashlight is on it.
      const spotted =
        !!spot && (phase === 'reveal' || (phase === 'seek' && lights.some((id) => Math.hypot(bodies[id]!.x - spot.x, bodies[id]!.y - spot.y) <= houseOf(map.house).light)));
      return {
        round: clock.round - 1,
        /** The rounds played so far and one for each player still to hide, so one who leaves takes theirs off the count. */
        rounds: clock.round + Object.values(bodies).filter(({ waits }) => waits).length,
        phase,
        house: map.house,
        endsAt: phase === 'hide' ? clock.startsAt + HIDE_MS : clock.finishAt,
        grid: map.grid,
        home: map.home,
        hider,
        found: map.found,
        /** Where each seeker still searching is. */
        lights: Object.fromEntries(lights.map((id) => [id, shown(bodies[id]!, clock)])),
        pile: spotted ? { x: spot.x, y: spot.y } : null,
        scores,
        gained: Object.fromEntries(Object.entries(bodies).map(([id, { gained }]) => [id, gained])),
      };
    },
    phone(body, world, clock) {
      const { role } = body;
      const phase = phaseOf(world, clock.t);
      const left = searching(world).length;
      const walking = phase === 'hide' ? role === 'hider' : phase === 'seek' && role === 'seeker';
      const countdown = String(Math.ceil((HIDE_MS - clock.t) / 1000));
      const [big, note] =
        phase === 'hide' ? [countdown, role === 'hider' ? 'Swipe to a hiding spot, tap to stop' : 'Someone is hiding. Look at the TV']
        : role === 'hider' ? ['Shh!', `${left} still searching`]
        : role === 'squeezed' ? ['Shh!', `You squeezed in. ${left} still searching`]
        : [undefined, 'Find the hiding spot'];
      return {
        big,
        note,
        seat: walking ? 'walking' : 'still',
        buzz: role === 'squeezed',
      };
    },
    /** The lit vault, for those in on the secret. */
    scene({ role }, world, clock): Lit | undefined {
      const { map, bodies } = world;
      const phase = phaseOf(world, clock.t);
      const spot = bodies[hiderOf(world)];
      if (!spot || (role === 'seeker' && phase !== 'reveal')) return undefined;
      return {
        house: map.house,
        grid: map.grid,
        home: map.home,
        phase,
        spot: shown(spot, clock),
        inside: [spot, ...map.found.map((id) => bodies[id]!)].map(({ look }) => look),
        lights: searching(world).map((id) => ({ ...bodies[id]!.look, at: shown(bodies[id]!, clock) })),
      };
    },
  });
