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
/** Two bombs never go off closer together than this, so each blast gets its moment. */
export const APART_MS = 2_500;

/** How fast a bomb travels: the catch before it can be passed on, a throw, and one around the ends of the row. */
interface Pace {
  holdMs: number;
  flightMs: number;
  wrapMs: number;
}

/** What a level changes. */
interface Rules {
  pace: Pace;
  /** How many bombs a round has, by how many players still stand. */
  bombs(standing: number): 1 | 2;
  /** The fuse against today's, by how many bombs the round has. */
  fuse(bombs: number): number;
  sky: 'dusk' | 'blaze' | 'night';
}

const CLASSIC: Pace = { holdMs: HOLD_MS, flightMs: FLIGHT_MS, wrapMs: WRAP_MS };

export const LEVELS: Array<{ id: string; name: string; is: Rules }> = [
  { id: 'classic', name: 'Classic', is: { pace: CLASSIC, bombs: () => 1, fuse: () => 1, sky: 'dusk' } },
  // Half the time, and hands and throws nearly twice as quick, so a bomb still changes hands as often before it blows.
  { id: 'short-fuse', name: 'Short Fuse', is: { pace: { holdMs: 500, flightMs: 380, wrapMs: 650 }, bombs: () => 1, fuse: () => 0.5, sky: 'blaze' } },
  // The last two cannot juggle a pair of bombs: they settle it with one, on half a fuse.
  { id: 'double-trouble', name: 'Double Trouble', is: { pace: CLASSIC, bombs: (standing) => (standing > 2 ? 2 : 1), fuse: (bombs) => (bombs === 2 ? 1 : 0.5), sky: 'night' } },
];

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
  /** Holds the bomb, or the round's second one. Nobody ever holds both. */
  has: boolean | 'second';
  /** Still has this round's deflection. */
  shield: boolean;
  /** Blown up, in this round or one before it. */
  out: boolean;
  /** How many blew up or left this round while they stood: their points. */
  outlasted: number;
}

/** One bomb. Times are in ms since the round went live. */
interface Bomb {
  /** Who gets it, by their place in the row. */
  first: number;
  /** Who threw the bomb the holder caught; null when it was dealt. */
  cameFrom: string | null;
  heldAt: number;
  /** The holder's swipe made before their hands were free. */
  queued: Dir | null;
  /** A swipe made by the player the bomb is flying at: it is theirs to queue once they have caught it. */
  early?: Dir | null;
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
  /** Taken away without going off: players left, and no more than all but one of them can have a bomb. */
  gone?: boolean;
}

/** A round: its first bomb, and what the round has besides. One saved before there were levels is on Classic. */
interface Round extends Bomb {
  over: boolean;
  second?: Bomb;
  pace?: Pace;
  sky?: Rules['sky'];
}

type Row = World<Round, Body>;

const alive = ({ bodies }: Row) => Object.keys(bodies).filter((id) => !bodies[id]!.out);
const bombsOf = (map: Round): Bomb[] => (map.second ? [map, map.second] : [map]);
/** The bombs that may still go off. */
const liveOf = (map: Round) => bombsOf(map).filter((bomb) => !bomb.boom && !bomb.gone);
const paceOf = (map: Round) => map.pace ?? CLASSIC;
const markOf = (map: Round, bomb: Bomb) => (bomb === map.second ? 'second' : true);
const holderOf = ({ map, bodies }: Row, bomb: Bomb) => Object.keys(bodies).find((id) => bodies[id]!.has === markOf(map, bomb)) ?? null;
/** The players with a bomb in their hands or on its way to them. */
const busy = (world: Row) => liveOf(world.map).flatMap((bomb) => bomb.flight?.to ?? holderOf(world, bomb) ?? []);
/**
 * The players still standing whose phone is gone: the row plays past them until they are back. Nobody while fewer than
 * two others are here to play on: the last one here still has to get rid of the bomb, and nobody wins asleep.
 * A round saved before games were told whose phone is gone has nobody.
 */
function asleep(world: Row): string[] {
  const standing = alive(world);
  const gone = standing.filter((id) => world.away?.includes(id));
  return standing.length - gone.length > 1 ? gone : [];
}
/** Who a bomb cannot go to: the players with their hands full, and the ones asleep. */
const taken = (world: Row) => [...busy(world), ...asleep(world)];

/** One player fewer: a point for everyone still standing. */
function outlast(world: Row): void {
  for (const id of alive(world)) world.bodies[id]!.outlasted++;
}

/** The next player still standing on that side, around the ends of the row and past everyone in `skip`, and whether the throw goes around. */
export function neighbour(bodies: Record<string, Pick<Body, 'out'>>, id: string, dir: Dir, skip: string[] = []): { id: string; wraps: boolean } | null {
  const seats = Object.keys(bodies);
  const step = dir === 'left' ? -1 : 1;
  const from = seats.indexOf(id);
  for (let n = 1; n < seats.length; n++) {
    const at = from + step * n;
    const other = seats[((at % seats.length) + seats.length) % seats.length]!;
    if (!bodies[other]!.out && !skip.includes(other)) return { id: other, wraps: at < 0 || at >= seats.length };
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

/** This round's bombs, each with someone of their own among those `standing`. */
function light(rules: Rules, standing: number[], round: number, rng: () => number): Bomb[] {
  const count = rules.bombs(standing.length);
  const bombs: Bomb[] = [];
  for (let i = 0; i < count; i++) {
    const { ms, hiss, red } = fuseFor(round, rng);
    const free = standing.filter((seat) => bombs.every(({ first }) => first !== seat));
    const by = rules.fuse(count);
    bombs.push({
      first: free[Math.floor(rng() * free.length)]!,
      cameFrom: null, heldAt: 0, queued: null, flight: null, guard: false,
      heat: 0, blowAt: Math.round(ms * by), heatAt: [Math.round(hiss * by), Math.round(red * by)], swell: false, judgeAt: null,
      boom: null, boomAt: 0,
    });
  }
  const [sooner, later] = [...bombs].sort((a, b) => a.blowAt - b.blowAt);
  if (later) {
    const wait = Math.max(0, sooner!.blowAt + APART_MS - later.blowAt);
    later.blowAt += wait;
    later.heatAt = [later.heatAt[0] + wait, later.heatAt[1] + wait];
  }
  return bombs;
}

function hold({ map, bodies }: Row, bomb: Bomb, id: string, cameFrom: string | null, at: number): void {
  Object.assign(bomb, { cameFrom, heldAt: at, queued: null, early: null, flight: null, guard: false });
  // A spent fuse waits only for an input already on its way.
  bomb.judgeAt = bomb.swell ? at + LAG_MS : null;
  bodies[id]!.has = markOf(map, bomb);
}

function fly({ bodies }: Row, bomb: Bomb, from: string, to: string, ms: number, bounced: boolean, at: number): void {
  bodies[from]!.has = false;
  Object.assign(bomb, { queued: null, early: null, guard: false, judgeAt: null, flight: { from, to, startAt: at, landAt: at + ms, bounced } });
}

function pass(world: Row, bomb: Bomb, from: string, dir: Dir, at: number): void {
  const { flightMs, wrapMs } = paceOf(world.map);
  const to = neighbour(world.bodies, from, dir, taken(world));
  // With two left standing there is no row to go round: either way is the short throw to the other one.
  if (to) fly(world, bomb, from, to.id, to.wraps && alive(world).length > 2 ? wrapMs : flightMs, false, at);
}

/**
 * Who a bomb goes back to off the shield of `by`: whoever threw it. With two bombs around they may have caught or
 * blown up with the other one since, or their phone may be gone, and then it is the next player along with free hands.
 */
function returnTo(world: Row, thrower: string | null, by: string): string | null {
  const { map, bodies } = world;
  if (!thrower || !bodies[thrower]) return null;
  const gone = asleep(world);
  const full = [...busy(world), ...gone, by];
  if (!bodies[thrower].out && !full.includes(thrower)) return thrower;
  return map.second || gone.includes(thrower) ? (neighbour(bodies, thrower, 'right', full)?.id ?? null) : null;
}

/** Takes a bomb out of the round without it going off. */
function remove(world: Row, bomb: Bomb): void {
  const holder = holderOf(world, bomb);
  if (holder) world.bodies[holder]!.has = false;
  Object.assign(bomb, { gone: true, flight: null, heat: 0, swell: false });
}

/** Puts a bomb in the hands of a player who did nothing to get it: they have time to pass it on, however little fuse was left. */
function handOver(world: Row, bomb: Bomb, to: string, at: number): void {
  const holder = holderOf(world, bomb);
  if (holder) world.bodies[holder]!.has = false;
  Object.assign(bomb, { swell: false, blowAt: Math.max(bomb.blowAt, at + APART_MS) });
  hold(world, bomb, to, null, at);
}

/** Plays on past the players asleep: a bomb they hold, or one on its way to them, goes to the next player along with free hands. */
function playPast(world: Row, at: number): void {
  const gone = asleep(world);
  if (!gone.length) return;
  const { map, bodies } = world;
  const theirs = (bomb: Bomb) => gone.includes(bomb.flight?.to ?? holderOf(world, bomb) ?? '');
  const live = liveOf(map);
  // No more than all but one of the players who are here can have a bomb.
  if (live.length >= alive(world).length - gone.length) remove(world, live.find(theirs) ?? live[1]!);
  for (const bomb of liveOf(map).filter(theirs)) {
    const heir = neighbour(bodies, bomb.flight?.to ?? holderOf(world, bomb)!, 'right', taken(world))?.id;
    if (heir) handOver(world, bomb, heir, at);
  }
}

function explode(world: Row, bomb: Bomb, id: string, at: number): void {
  Object.assign(world.bodies[id]!, { has: false, out: true });
  Object.assign(bomb, { flight: null, swell: false, boom: id, boomAt: at });
  outlast(world);
  // This one may have flown on past its fuse, so the gap to the next blast is counted from here.
  for (const other of liveOf(world.map)) other.blowAt = Math.max(other.blowAt, at + APART_MS);
  // The last bomb gets its moment before the round is called: the winner comes after it.
  world.map.over = !liveOf(world.map).length && alive(world).length > 1;
}

function land(world: Row, bomb: Bomb, { from, to }: Flight, at: number): void {
  const back = returnTo(world, from, to);
  if (bomb.guard && back) fly(world, bomb, to, back, paceOf(world.map).flightMs, true, at);
  // Nobody has to wait for a deflection that cannot come.
  else if (bomb.swell && !(world.bodies[to]!.shield && back)) explode(world, bomb, to, at);
  else {
    const early = bomb.early ?? null;
    hold(world, bomb, to, from, at);
    bomb.queued = early;
  }
}

/** Moves one bomb on by a step that ends at `now`. */
function burn(world: Row, bomb: Bomb, now: number): void {
  bomb.heat = now >= bomb.heatAt[1] ? 2 : now >= bomb.heatAt[0] ? 1 : 0;
  const holder = holderOf(world, bomb);
  // One spent bomb at a time: the other's turn comes once this one has gone off.
  if (!bomb.swell && now >= bomb.blowAt && !liveOf(world.map).some(({ swell }) => swell)) {
    bomb.swell = true;
    // A bomb in the air goes off where it comes down; a held one waits for a pass still on its way.
    if (holder) bomb.judgeAt = now + LAG_MS;
  }
  if (bomb.flight) {
    if (now >= bomb.flight.landAt) land(world, bomb, bomb.flight, now);
  } else if (bomb.judgeAt !== null) {
    if (now >= bomb.judgeAt) explode(world, bomb, holder!, now);
  } else if (bomb.queued && now >= bomb.heldAt + paceOf(world.map).holdMs) pass(world, bomb, holder!, bomb.queued, now);
}

const playing = ({ map }: Row, t: number) => t >= 0 && !!liveOf(map).length && !map.over;

/** What the TV is told of a bomb, its times on the server's clock. */
const show = (world: Row, bomb: Bomb, startsAt: number) => ({
  holder: holderOf(world, bomb),
  flight: bomb.flight && { ...bomb.flight, startAt: startsAt + bomb.flight.startAt, landAt: startsAt + bomb.flight.landAt },
  guard: bomb.guard,
  heat: bomb.heat,
  swell: bomb.swell,
  boom: bomb.boom,
  boomAt: startsAt + bomb.boomAt,
});

export const passThePanic = game({
  id: 'pass-the-panic',
  name: 'Pass the Panic',
  blurb: 'Swipe the bomb left or right before it blows. One deflection each per round.',
  players: [2, 8],
})
  .levels(LEVELS)
  .world<Round, Body>((rules) => ({
    map(rng, players, round, before) {
      const gone = before ? asleep(before) : [];
      const standing = before ? Object.entries(before.bodies).flatMap(([id, { out }], i) => (out || gone.includes(id) ? [] : [i])) : Array.from({ length: players }, (_, i) => i);
      const [first, second] = light(rules, standing, round, rng);
      return { ...first!, over: false, pace: rules.pace, sky: rules.sky, ...(second && { second }) };
    },
    spawn: (index, _count, { first, second }, before, { name }) => ({
      name, has: index === first || (index === second?.first && 'second'), shield: !before?.out, out: !!before?.out, outlasted: 0,
    }),
    leave(world, playerId, { t }) {
      const { map, bodies } = world;
      const { out } = bodies[playerId]!;
      const theirs = liveOf(map).find((bomb) => holderOf(world, bomb) === playerId || bomb.flight?.to === playerId);
      // Whoever stands next to them with free hands takes over a bomb that was theirs or on its way to them.
      const heir = neighbour(bodies, playerId, 'right', busy(world))?.id;
      delete bodies[playerId];
      for (const bomb of bombsOf(map)) if (bomb.cameFrom === playerId) bomb.cameFrom = null;
      if (out) return;
      outlast(world);
      const standing = alive(world).length;
      const live = liveOf(map);
      if (standing < 2) {
        for (const bomb of live) Object.assign(bomb, { flight: null });
        if (live.length) map.over = true;
        return;
      }
      if (live.length === standing) remove(world, theirs ?? live[1]!);
      else if (theirs) handOver(world, theirs, heir!, Math.max(0, t));
    },
    physics: {
      stepMs: STEP_MS,
      step(world, t) {
        const { map } = world;
        const now = t + STEP_MS;
        const live = liveOf(map);
        if (!live.length && now >= Math.max(...bombsOf(map).map(({ boomAt }) => boomAt)) + BOOM_MS) map.over = true;
        if (!playing(world, t)) return;
        playPast(world, t);
        for (const bomb of liveOf(map)) burn(world, bomb, now);
      },
    },
  }))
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
    if (!playing(world, t) || (dir !== 'left' && dir !== 'right')) return;
    const bomb = liveOf(map).find((bomb) => body.has === markOf(map, bomb));
    if (!bomb) {
      const coming = liveOf(map).find(({ flight }) => flight && world.bodies[flight.to] === body);
      if (coming) coming.early = dir;
      return;
    }
    const freeAt = bomb.heldAt + paceOf(map).holdMs;
    // Once the fuse is out, only a pass made before that, by a holder who was free to pass, still goes.
    if (bomb.swell && (madeAt > bomb.blowAt || freeAt > bomb.blowAt)) return;
    if (t < freeAt) bomb.queued = dir;
    else pass(world, bomb, holderOf(world, bomb)!, dir, t);
  })
  .control('shield', tap('Tap to deflect'), (body, _tap, world, { t, madeAt }) => {
    const { map, bodies } = world;
    if (!playing(world, t) || !body.shield) return;
    for (const bomb of liveOf(map)) {
      if (bomb.flight && bodies[bomb.flight.to] === body) {
        if (bomb.guard) return;
        bomb.guard = true;
        body.shield = false;
      } else if (body.has === markOf(map, bomb) && madeAt <= bomb.heldAt + CATCH_MS && (!bomb.swell || madeAt <= Math.max(bomb.blowAt, bomb.heldAt))) {
        // The tap was made as the bomb arrived and reached the server just after the catch.
        const by = holderOf(world, bomb)!;
        const back = returnTo(world, bomb.cameFrom, by);
        if (!back) return;
        body.shield = false;
        fly(world, bomb, by, back, paceOf(map).flightMs, true, t);
      }
    }
  })
  .seats({ in: ['pass', 'shield'], out: [] })
  .build({
    tv(world, { round, startsAt, t }) {
      const { map, bodies } = world;
      const standing = alive(world);
      const done = map.over && standing.length < 2;
      const live = liveOf(map).length;
      return {
        phase: (done ? 'done' : !live ? 'boom' : t > 0 ? 'play' : 'ready') as Phase,
        round,
        startsAt,
        seats: Object.keys(bodies),
        out: Object.keys(bodies).filter((id) => bodies[id]!.out),
        shields: Object.fromEntries(standing.map((id) => [id, bodies[id]!.shield])),
        ...show(world, map, startsAt),
        ...(done && { holder: null }),
        winner: done ? (standing[0] ?? null) : null,
        sky: map.sky ?? 'dusk',
        second: !done && map.second ? show(world, map.second, startsAt) : null,
      };
    },
    phone(body, world) {
      const { map, bodies } = world;
      const id = Object.keys(bodies).find((id) => bodies[id] === body)!;
      const live = liveOf(map);
      const name = (dir: Dir) => bodies[neighbour(bodies, id, dir, taken(world))?.id ?? '']?.name ?? '';
      const incoming = live.find((bomb) => bomb.flight?.to === id);
      const mine = live.find((bomb) => body.has === markOf(map, bomb));
      const blown = bombsOf(map).some((bomb) => bomb.boom === id);
      const [big, note] =
        blown ? ['Boom!', 'You are out']
        : body.out ? ['Out', 'Watch the TV']
        : !live.length ? ['Phew!', undefined]
        : mine ? [mine.queued ? 'Passing…' : 'Pass it!', `← ${name('left')} · ${name('right')} →`]
        : incoming?.guard ? ['Shield up!', undefined]
        : incoming ? ['Incoming!', body.shield ? 'Tap to deflect it' : 'Your shield is used']
        : ['Safe', body.shield ? 'Shield ready' : 'Your shield is used'];
      return {
        big,
        note,
        seat: body.out ? 'out' : 'in',
        buzz: !!mine || !!incoming || blown,
      };
    },
  });
