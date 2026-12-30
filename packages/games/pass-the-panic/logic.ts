import { game, swipe, tap, type World } from '@tapup/engine';

const READY_MS = 4_000;
/** The pause before every round after the first. */
const NEXT_READY_MS = 2_500;
/** A catch is held this long before it can be passed on, so a swipe made early is kept and sent then. */
export const HOLD_MS = 900;
export const FLIGHT_MS = 500;
/** A throw off one end of the row comes down at the other end, in a higher and slower arc. */
export const WRAP_MS = 900;
/** A tap this soon after the catch still counts as the deflection. */
export const CATCH_MS = 350;
/** How far in the past a phone may say it acted, and how long the bomb waits for a pass made in time over a slow link. */
export const LAG_MS = 350;
export const BOOM_MS = 3_200;
/** Longer than the longest fuse with every deflection after it. */
const PLAY_MS = 40_000;
const STEP_MS = 10;

export type Dir = 'left' | 'right';
/** How hot the bomb looks: 0 calm, 1 hissing, 2 red. From round two on it may lie. */
export type Heat = 0 | 1 | 2;
type Phase = 'ready' | 'play' | 'boom' | 'done';

interface Flight {
  from: string;
  to: string;
  startAt: number;
  landAt: number;
  /** Came off a shield. */
  bounced: boolean;
}

/** Everyone still in the room, in the order they stand on the TV, left to right. */
interface Body {
  name: string;
  /** Holds the bomb. */
  has: boolean;
  /** Still has this round's deflection. */
  shield: boolean;
  /** Blown up, in this round or one before it. */
  out: boolean;
  /** How many blew up or left this round while they stood: their points. */
  outlasted: number;
}

/** One bomb. Times are in ms since it went live. */
interface Bomb {
  /** Who gets it, by their place in the row. */
  first: number;
  /** Who threw the bomb the holder caught; null when it was dealt. */
  cameFrom: string | null;
  heldAt: number;
  /** The holder's swipe made before their hands were free. */
  queued: Dir | null;
  flight: Flight | null;
  /** The player the bomb is flying at has raised their shield. */
  guard: boolean;
  heat: Heat;
  /** Secret: when the fuse runs out. */
  blowAt: number;
  /** Secret until they pass: when the bomb starts to hiss and turns red. */
  heatAt: [number, number];
  /** The fuse has run out; the bomb goes off on whoever ends up with it. */
  swell: boolean;
  /** How long a spent bomb waits for an input still on its way. */
  judgeAt: number | null;
  boom: string | null;
  boomAt: number;
  over: boolean;
}

type Row = World<Bomb, Body>;

const alive = ({ bodies }: Row) => Object.keys(bodies).filter((id) => !bodies[id]!.out);
const holderOf = ({ bodies }: Row) => Object.keys(bodies).find((id) => bodies[id]!.has) ?? null;

/** One player fewer: a point for everyone still standing. */
function outlast(world: Row): void {
  for (const id of alive(world)) world.bodies[id]!.outlasted++;
}

/** The next player still standing on that side, around the ends of the row, and whether the throw goes around. */
export function neighbour(bodies: Record<string, Pick<Body, 'out'>>, id: string, dir: Dir): { id: string; wraps: boolean } | null {
  const seats = Object.keys(bodies);
  const step = dir === 'left' ? -1 : 1;
  const from = seats.indexOf(id);
  for (let n = 1; n < seats.length; n++) {
    const at = from + step * n;
    const other = seats[((at % seats.length) + seats.length) % seats.length]!;
    if (!bodies[other]!.out) return { id: other, wraps: at < 0 || at >= seats.length };
  }
  return null;
}

/**
 * The fuse of a round, and when the bomb looks hotter. Round one is honest: it hisses near half way and
 * turns red near the end. Each round after that the length spreads and the warnings drift, until a bomb
 * may sit red for ages or go off while it only hisses.
 */
export function fuseFor(round: number, rng: () => number): { ms: number; hiss: number; red: number } {
  const wild = Math.min(1, (round - 1) / 4);
  const shortest = Math.max(5_000, 12_500 - 1_500 * round);
  const longest = Math.min(22_000, 13_000 + 2_000 * round);
  const ms = Math.round(shortest + rng() * (longest - shortest));
  const red = 0.8 + wild * (rng() - 0.55);
  const hiss = red * (0.55 + wild * (rng() - 0.5) * 0.6);
  return { ms, hiss: Math.round(ms * hiss), red: Math.round(ms * red) };
}

function hold({ map, bodies }: Row, id: string, cameFrom: string | null, at: number): void {
  Object.assign(map, { cameFrom, heldAt: at, queued: null, flight: null, guard: false });
  // A spent fuse waits only for an input already on its way.
  map.judgeAt = map.swell ? at + LAG_MS : null;
  bodies[id]!.has = true;
}

function fly({ map, bodies }: Row, from: string, to: string, ms: number, bounced: boolean, at: number): void {
  bodies[from]!.has = false;
  Object.assign(map, { queued: null, guard: false, judgeAt: null, flight: { from, to, startAt: at, landAt: at + ms, bounced } });
}

function pass(world: Row, from: string, dir: Dir, at: number): void {
  const to = neighbour(world.bodies, from, dir);
  if (to) fly(world, from, to.id, to.wraps ? WRAP_MS : FLIGHT_MS, false, at);
}

function explode(world: Row, id: string, at: number): void {
  Object.assign(world.bodies[id]!, { has: false, out: true });
  Object.assign(world.map, { flight: null, swell: false, boom: id, boomAt: at });
  outlast(world);
  // The last bomb gets its moment before the round is called: the winner comes after it.
  world.map.over = alive(world).length > 1;
}

function land(world: Row, { from, to }: Flight, at: number): void {
  const { map, bodies } = world;
  const thrower = bodies[from];
  const canReturn = !!thrower && !thrower.out;
  if (map.guard && canReturn) fly(world, to, from, FLIGHT_MS, true, at);
  // Nobody has to wait for a deflection that cannot come.
  else if (map.swell && !(bodies[to]!.shield && canReturn)) explode(world, to, at);
  else hold(world, to, from, at);
}

const playing = ({ map }: Row, t: number) => t >= 0 && !map.boom && !map.over;

export const passThePanic = game({
  id: 'pass-the-panic',
  name: 'Pass the Panic',
  blurb: 'Swipe the bomb left or right before it blows. One deflection each per round.',
  players: [2, 8],
})
  .world<Bomb, Body>({
    map(rng, players, round, before) {
      const standing = before ? Object.values(before.bodies).flatMap(({ out }, i) => (out ? [] : [i])) : Array.from({ length: players }, (_, i) => i);
      const fuse = fuseFor(round, rng);
      return {
        first: standing[Math.floor(rng() * standing.length)]!,
        cameFrom: null, heldAt: 0, queued: null, flight: null, guard: false,
        heat: 0, blowAt: fuse.ms, heatAt: [fuse.hiss, fuse.red], swell: false, judgeAt: null,
        boom: null, boomAt: 0, over: false,
      };
    },
    spawn: (index, _count, { first }, before, { name }) => ({ name, has: index === first, shield: !before?.out, out: !!before?.out, outlasted: 0 }),
    leave(world, playerId, { t }) {
      const { map, bodies } = world;
      const { has, out } = bodies[playerId]!;
      // Whoever stood next to them takes over a bomb that was theirs or on its way to them.
      const heir = neighbour(bodies, playerId, 'right')?.id;
      const theirs = has || map.flight?.to === playerId;
      delete bodies[playerId];
      if (map.cameFrom === playerId) map.cameFrom = null;
      if (out) return;
      outlast(world);
      if (alive(world).length < 2) {
        if (!map.boom) Object.assign(map, { flight: null, over: true });
      } else if (theirs) hold(world, heir!, null, Math.max(0, t));
    },
    physics: {
      stepMs: STEP_MS,
      step(world, t) {
        const { map } = world;
        const now = t + STEP_MS;
        if (map.boom && now >= map.boomAt + BOOM_MS) map.over = true;
        if (!playing(world, t)) return;
        map.heat = now >= map.heatAt[1] ? 2 : now >= map.heatAt[0] ? 1 : 0;
        const holder = holderOf(world);
        if (!map.swell && now >= map.blowAt) {
          map.swell = true;
          // A bomb in the air goes off where it comes down; a held one waits for a pass still on its way.
          if (holder) map.judgeAt = now + LAG_MS;
        }
        if (map.flight) {
          if (now >= map.flight.landAt) land(world, map.flight, now);
        } else if (map.judgeAt !== null) {
          if (now >= map.judgeAt) explode(world, holder!, now);
        } else if (map.queued && now >= map.heldAt + HOLD_MS) pass(world, holder!, map.queued, now);
      },
    },
  })
  .round({
    count: 7,
    decided: (world) => alive(world).length < 2,
    readyMs: (round) => (round === 1 ? READY_MS : NEXT_READY_MS),
    playMs: PLAY_MS,
    outroMs: BOOM_MS,
    lateMs: LAG_MS,
    score: ({ outlasted }) => outlasted,
    over: ({ map }) => map.over,
  })
  .control('pass', swipe('Swipe to pass', ['left', 'right']), (body, dir, world, { t, madeAt }) => {
    const { map } = world;
    if (!playing(world, t) || !body.has || (dir !== 'left' && dir !== 'right')) return;
    const freeAt = map.heldAt + HOLD_MS;
    // Once the fuse is out, only a pass made before that, by a holder who was free to pass, still goes.
    if (map.swell && (madeAt > map.blowAt || freeAt > map.blowAt)) return;
    if (t < freeAt) map.queued = dir;
    else pass(world, holderOf(world)!, dir, t);
  })
  .control('shield', tap('Tap to deflect'), (body, _tap, world, { t, madeAt }) => {
    const { map, bodies } = world;
    if (!playing(world, t) || !body.shield) return;
    if (map.flight && bodies[map.flight.to] === body && !map.guard) {
      map.guard = true;
      body.shield = false;
    } else if (body.has && map.cameFrom && madeAt <= map.heldAt + CATCH_MS && (!map.swell || madeAt <= Math.max(map.blowAt, map.heldAt))) {
      // The tap was made as the bomb arrived and reached the server just after the catch.
      body.shield = false;
      fly(world, holderOf(world)!, map.cameFrom, FLIGHT_MS, true, t);
    }
  })
  .seats({ in: ['pass', 'shield'], out: [] })
  .build({
    tv(world, { round, startsAt, t }) {
      const { map, bodies } = world;
      const standing = alive(world);
      const done = map.over && standing.length < 2;
      return {
        phase: (done ? 'done' : map.boom ? 'boom' : t > 0 ? 'play' : 'ready') as Phase,
        round,
        startsAt,
        seats: Object.keys(bodies),
        out: Object.keys(bodies).filter((id) => bodies[id]!.out),
        shields: Object.fromEntries(standing.map((id) => [id, bodies[id]!.shield])),
        holder: done ? null : holderOf(world),
        flight: map.flight && { ...map.flight, startAt: startsAt + map.flight.startAt, landAt: startsAt + map.flight.landAt },
        guard: map.guard,
        heat: map.heat,
        swell: map.swell,
        boom: map.boom,
        winner: done ? (standing[0] ?? null) : null,
      };
    },
    phone(body, world) {
      const { map, bodies } = world;
      const id = Object.keys(bodies).find((id) => bodies[id] === body)!;
      const name = (dir: Dir) => bodies[neighbour(bodies, id, dir)?.id ?? '']?.name ?? '';
      const incoming = map.flight?.to === id;
      const [big, note] =
        map.boom === id ? ['Boom!', 'You are out']
        : body.out ? ['Out', 'Watch the TV']
        : map.boom ? ['Phew!', undefined]
        : body.has ? [map.queued ? 'Passing…' : 'Pass it!', `← ${name('left')} · ${name('right')} →`]
        : incoming && map.guard ? ['Shield up!', undefined]
        : incoming ? ['Incoming!', body.shield ? 'Tap to deflect it' : 'Your shield is used']
        : ['Safe', body.shield ? 'Shield ready' : 'Your shield is used'];
      return {
        big,
        note,
        seat: body.out ? 'out' : 'in',
        buzz: body.has || incoming || map.boom === id,
      };
    },
  });
