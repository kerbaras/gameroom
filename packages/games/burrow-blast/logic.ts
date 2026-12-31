import { aim, game, type Aim } from '@tapup/engine';
import { HILLS, LEVELS, makeTerrain, type Land } from './lands';
import { COLUMNS, HEIGHT, STEP, WIDTH } from './map';

export { COLUMNS, HEIGHT, STEP, WIDTH, LEVELS, makeTerrain };

/** A turn passes if its player does not fire in time, so a pocketed phone never stalls the room. */
export const TURN_MS = 30_000;
/** Head start before the turnip leaves the barrel, so a slow TV link still sees the launch. */
export const LAUNCH_MS = 400;
/** How long the blast and its damage stay on the TV before the next turn. */
export const BOOM_MS = 2_200;
/** The last mole standing stays on the TV this long before the results. */
export const DONE_MS = 3_500;

export const MAX_HP = 100;
export const MAX_DAMAGE = 55;
export const BLAST_RADIUS = 26;
export const CRATER_RADIUS = 15;
export const MOLE_RADIUS = 5;
/** A mole is solid from this far above the ground under it, */
export const MOLE_LIFT = 4;
/** to this far, the middle of its head: a turnip within `MOLE_RADIUS` of that line hits it, as it is drawn. */
export const HEAD_LIFT = 16;
/** A turnip leaves its thrower this far above the ground, where the TV draws the hand and the barrel. */
export const THROW_LIFT = 8;
/** Points for each mole that went out before this one, so those who dealt nothing still finish in the order they lasted. */
export const OUTLAST = 10;

const GRAVITY = 120;
const SPEED_PER_POWER = 1.9;
const WIND_PUSH = 30;
const MUZZLE = 8;
const SIM_HZ = 60;
/** The flight path is sampled every third step: one point per 50 ms. */
const SAMPLE_STEPS = 3;
export const SAMPLE_MS = (1000 / SIM_HZ) * SAMPLE_STEPS;
const MAX_FLIGHT_S = 8;
/** The shooter cannot hit itself in the first moments of the flight. */
const SAFE_S = 0.3;

/** After this many turns each, the water rises before every turn so the match always ends. */
export const FLOOD_AFTER_ROUNDS = 4;
export const FLOOD_RISE = 5;

type Out = 'ko' | 'drowned' | 'left';

interface Mole extends Aim {
  id: string;
  name: string;
  /** Column it stands on. */
  col: number;
  hp: number;
  out: Out | null;
  /** Health taken from other moles. */
  dealt: number;
  /** How many moles were already out when this one went. A game saved before this was kept has none for those already out. */
  outlasted?: number;
}

export interface Shot {
  /** Flat x, y pairs, one per `SAMPLE_MS`, then the final point at `ms`. */
  path: number[];
  ms: number;
  /** Where it blew up, or how it was lost. */
  end: { kind: 'boom' | 'splash' | 'gone'; x: number; y: number };
}

interface Blast {
  /** Turn number, so the TV can tell two blasts apart. */
  n: number;
  kind: Shot['end']['kind'];
  x: number;
  y: number;
  hits: Array<{ id: string; damage: number }>;
}

interface Hills {
  terrain: number[];
  water: number;
  /** -1 (hard left) to 1 (hard right) over the hills; up to twice that elsewhere. */
  wind: number;
  moles: Mole[];
  /** Index into `moles` of whoever is aiming, or whose turnip is in the air. */
  turn: number;
  turnsTaken: number;
  players: number;
  shot: (Shot & { t0: number }) | null;
  blast: Blast | null;
  /** The level's scenery and how much harder it blows; the hills' without them. */
  look?: Land['look'];
  gust?: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
/** What a blast did, for the TV to say: it only calls a hit direct when the turnip landed on somebody else. */
export function verdict(blast: Pick<Blast, 'hits'>, shooterId: string | null): 'dirt' | 'own' | 'caught' | 'direct' {
  const others = blast.hits.filter((h) => h.id !== shooterId);
  if (!others.length) return blast.hits.length ? 'own' : 'dirt';
  const touching = Math.round(MAX_DAMAGE * (1 - MOLE_RADIUS / BLAST_RADIUS));
  return others.some((h) => h.damage >= touching) ? 'direct' : 'caught';
}

const active = (s: Hills) => s.moles.filter((m) => m.out === null);
const out = (s: Hills) => s.moles.length - active(s).length;

/** Ground height at any x, 0 outside the world. */
export function heightAt(terrain: readonly number[], x: number): number {
  if (x < 0 || x > WIDTH) return 0;
  const i = Math.min(Math.floor(x / STEP), COLUMNS - 2);
  const f = x / STEP - i;
  return terrain[i]! * (1 - f) + terrain[i + 1]! * f;
}

/** Removes a circle of ground. Anything above the hole drops into it, since the ground has no overhangs. */
export function carve(terrain: number[], cx: number, cy: number, r: number): void {
  const from = Math.max(0, Math.ceil((cx - r) / STEP));
  const to = Math.min(COLUMNS - 1, Math.floor((cx + r) / STEP));
  for (let i = from; i <= to; i++) {
    const half = Math.sqrt(r * r - (i * STEP - cx) ** 2);
    const h = terrain[i]!;
    if (h <= cy - half) continue;
    terrain[i] = round1(Math.max(0, h <= cy + half ? cy - half : h - 2 * half));
  }
}

export interface World {
  terrain: readonly number[];
  water: number;
  wind: number;
  /** The moles a turnip can hit, each at the foot of its body: `MOLE_LIFT` above its ground. */
  targets: ReadonlyArray<{ id: string; x: number; y: number }>;
}

/** How far (x, y) is from a mole's body, the line from its foot up to its head. */
const apart = (m: { x: number; y: number }, x: number, y: number) =>
  Math.hypot(m.x - x, Math.min(Math.max(y, m.y), m.y + HEAD_LIFT - MOLE_LIFT) - y);

/** Flies one turnip from a mole's hand. The whole flight is decided here, on the server, before anyone sees it. */
export function simulateShot(world: World, shooterId: string, angle: number, power: number): Shot {
  const shooter = world.targets.find((t) => t.id === shooterId);
  if (!shooter) throw new Error(`no mole ${shooterId}`);
  const rad = (angle * Math.PI) / 180;
  const dt = 1 / SIM_HZ;
  let x = shooter.x + Math.cos(rad) * MUZZLE;
  let y = shooter.y + THROW_LIFT - MOLE_LIFT + Math.sin(rad) * MUZZLE;
  let vx = Math.cos(rad) * power * SPEED_PER_POWER;
  let vy = Math.sin(rad) * power * SPEED_PER_POWER;
  const path = [round1(x), round1(y)];
  const done = (step: number, kind: Shot['end']['kind']): Shot => {
    if (step % SAMPLE_STEPS !== 0 || step === 0) path.push(round1(x), round1(y));
    return { path, ms: Math.round(step * dt * 1000), end: { kind, x: round1(x), y: round1(y) } };
  };

  for (let step = 0; ; step++) {
    const ground = heightAt(world.terrain, x);
    // Past the edge of the picture there is nothing to hit: what comes down there is lost, not a splash nobody sees.
    if (y <= Math.max(ground, world.water)) return done(step, x < 0 || x > WIDTH ? 'gone' : ground > world.water ? 'boom' : 'splash');
    const t = step * dt;
    if (world.targets.some((m) => (m.id !== shooterId || t > SAFE_S) && apart(m, x, y) < MOLE_RADIUS)) {
      return done(step, 'boom');
    }
    if (x < -20 || x > WIDTH + 20 || t >= MAX_FLIGHT_S) return done(step, 'gone');
    vx += world.wind * WIND_PUSH * dt;
    vy -= GRAVITY * dt;
    x += vx * dt;
    y += vy * dt;
    if (step % SAMPLE_STEPS === SAMPLE_STEPS - 1) path.push(round1(x), round1(y));
  }
}

const centre = (s: Hills, m: Mole) => ({ id: m.id, x: m.col * STEP, y: s.terrain[m.col]! + MOLE_LIFT });

const world = (s: Hills): World => ({
  terrain: s.terrain,
  water: s.water,
  wind: s.wind,
  targets: active(s).map((m) => centre(s, m)),
});

/** Takes health from a mole and credits whoever caused it. Returns the health actually lost. */
function hurt(mole: Mole, amount: number, by: Mole | undefined, out: Out, outlasted: number): number {
  const lost = Math.min(mole.hp, amount);
  mole.hp -= lost;
  if (mole.hp === 0) Object.assign(mole, { out, outlasted });
  if (by && by !== mole) by.dealt += lost;
  return lost;
}

/** Moles whose ground is under water are out. Returns them with the health they lost. */
function drown(s: Hills, by: Mole, gone: number): Blast['hits'] {
  return active(s)
    .filter((m) => s.terrain[m.col]! <= s.water)
    .map((m) => ({ id: m.id, damage: hurt(m, m.hp, by, 'drowned', gone) }));
}

/** Raises the water. It takes the lowest moles first and always spares the highest, so a flood names a winner. */
function flood(s: Hills): void {
  s.water += FLOOD_RISE;
  const standing = active(s);
  const sunk = standing.filter((m) => s.terrain[m.col]! <= s.water).sort((a, b) => s.terrain[a.col]! - s.terrain[b.col]!);
  if (sunk.length === standing.length) sunk.pop();
  const gone = out(s);
  for (const m of sunk) hurt(m, m.hp, undefined, 'drowned', gone);
}

function explode(s: Hills, end: Shot['end']): void {
  const by = s.moles[s.turn]!;
  const hits = new Map<string, number>();
  if (end.kind === 'boom') {
    // Everyone one blast takes went out together.
    const gone = out(s);
    for (const m of active(s)) {
      const reach = 1 - apart(centre(s, m), end.x, end.y) / BLAST_RADIUS;
      if (reach > 0) hits.set(m.id, hurt(m, Math.max(1, Math.round(MAX_DAMAGE * reach)), by, 'ko', gone));
    }
    carve(s.terrain, end.x, end.y, CRATER_RADIUS);
    for (const hit of drown(s, by, gone)) hits.set(hit.id, (hits.get(hit.id) ?? 0) + hit.damage);
  }
  s.blast = { n: s.turnsTaken, ...end, hits: [...hits].map(([id, damage]) => ({ id, damage })) };
}

/** Who the turn skips: the moles whose phone is `away`, unless no mole still in is here to take it. */
const skipped = (s: Hills, away: string[]): string[] => (active(s).some((m) => !away.includes(m.id)) ? away : []);

/** Hands the turn to the next mole still in that it does not skip, once the water has risen. */
function nextTurn(s: Hills, rng: () => number, away: string[]): void {
  s.blast = null;
  if (active(s).length > 1 && flooding(s)) flood(s);
  if (active(s).length < 2) return;
  const skip = skipped(s, away);
  const takes = (m: Mole) => m.out === null && !skip.includes(m.id);
  do s.turn = (s.turn + 1) % s.moles.length;
  while (!takes(s.moles[s.turn]!));
  s.wind = Math.round((rng() * 2 - 1) * 10 * (s.gust ?? 1)) / 10;
}

const flooding = (s: Hills) => s.turnsTaken >= FLOOD_AFTER_ROUNDS * s.players;
const winner = (s: Hills) => {
  const left = active(s);
  return left.length === 1 ? left[0]! : null;
};
const goOn = (s: Hills) => (active(s).length > 1 ? 'aim' : 'done');

export const burrowBlast = game({
  id: 'burrow-blast',
  name: 'Burrow Blast',
  blurb: 'Take turns lobbing turnips across the hills. Blow the ground away. Last mole standing wins.',
  players: [2, 8],
})
  .levels(LEVELS)
  .table<Hills>((land) => ({
    deal(players, rng) {
      const terrain = land.terrain(rng, players.length);
      const seats = [...players];
      for (let i = seats.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [seats[i], seats[j]] = [seats[j]!, seats[i]!];
      }
      const cols = new Map(seats.map((p, i) => [p.id, land.spot(rng, i, seats.length)]));
      // A small ledge under each mole, so nobody starts on a cliff face.
      for (const col of cols.values()) for (let i = col - 3; i <= col + 3; i++) terrain[i] = terrain[col]!;
      return {
        ...(land === HILLS ? {} : { look: land.look, gust: land.gust }),
        terrain,
        water: land.water,
        wind: 0,
        moles: players.map(({ id, name }) => {
          const col = cols.get(id)!;
          return { id, name, col, hp: MAX_HP, out: null, angle: col * STEP < WIDTH / 2 ? 60 : 120, power: 60, dealt: 0, outlasted: 0 };
        }),
        turn: players.length - 1,
        turnsTaken: 0,
        players: players.length,
        shot: null,
        blast: null,
      };
    },
    // The winner's bonus is the most anyone else can have dealt, so the last mole standing always tops the table.
    score(s, playerId) {
      const mole = s.moles.find((m) => m.id === playerId)!;
      return mole.dealt + OUTLAST * (mole.out ? (mole.outlasted ?? 0) : out(s)) + (winner(s)?.id === playerId ? MAX_HP * (s.players - 1) : 0);
    },
    // The last one standing is shown before the results.
    fewest: 1,
    leave(s, playerId) {
      const mole = s.moles.find((m) => m.id === playerId)!;
      if (mole.out === null) Object.assign(mole, { out: 'left', outlasted: out(s) });
      else mole.out = 'left';
    },
  }))
  .phases({
    aim: {
      ms: TURN_MS,
      controls: ['aim'],
      // A mole whose phone is gone is not waited for: the turn moves on.
      acts: (s, _, away) =>
        s.shot || active(s).length < 2 || s.moles[s.turn]!.out !== null || skipped(s, away).includes(s.moles[s.turn]!.id) ? [] : [s.moles[s.turn]!.id],
      start: (s, ctx) => nextTurn(s, ctx.rng, ctx.away),
      end: (s) => void s.turnsTaken++,
      next: (s) => (s.shot ? 'flight' : goOn(s)),
    },
    flight: {
      ms: (s) => LAUNCH_MS + s.shot!.ms,
      start: (s, ctx) => void (s.shot!.t0 = ctx.now() + LAUNCH_MS),
      end(s) {
        // Once everyone else has left, the last mole standing has won, even under their own shot.
        if (active(s).length > 1) explode(s, s.shot!.end);
        s.shot = null;
      },
      next: (s) => (s.blast ? 'boom' : 'done'),
    },
    boom: { ms: BOOM_MS, next: goOn },
    done: { ms: DONE_MS, next: () => 'results' },
  })
  .control('aim', aim('Drag, let go!'), (s, _playerId, { angle, power, fire }) => {
    const mole = s.moles[s.turn]!;
    Object.assign(mole, { angle, power });
    if (fire) s.shot = { ...simulateShot(world(s), mole.id, angle, power), t0: 0 };
  })
  .build({
    tv(s, { phase, deadline }) {
      const { id, angle, power } = s.moles[s.turn]!;
      return {
        look: s.look ?? 'hills',
        terrain: s.terrain,
        water: s.water,
        wind: s.wind,
        flood: flooding(s),
        phase,
        deadline,
        turn: phase === 'done' ? null : id,
        aim: phase === 'aim' ? { angle, power } : null,
        // `seat` stays put when someone leaves, so nobody else's character changes.
        moles: s.moles
          .map((m, seat) => ({ id: m.id, seat, x: m.col * STEP, y: s.terrain[m.col]!, hp: m.hp, out: m.out }))
          .filter((m) => m.out !== 'left'),
        shot: s.shot && { path: s.shot.path, ms: s.shot.ms, t0: s.shot.t0 },
        blast: s.blast,
        winner: phase === 'done' ? (winner(s)?.id ?? null) : null,
      };
    },
    phone(s, playerId, { phase }) {
      const { angle, power } = s.moles.find((m) => m.id === playerId)!;
      const mine = phase === 'aim' && s.moles[s.turn]!.id === playerId;
      return mine ? { buzz: true, aim: { angle, power } } : { note: 'Watch the TV' };
    },
  });
