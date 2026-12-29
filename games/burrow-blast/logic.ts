import { z } from 'zod';
import { defineGame, type Ctx } from '../../shared/game-sdk';

/** The world is 320 x 180 units, y up, with the ground stored as one height per column. */
export const WIDTH = 320;
export const HEIGHT = 180;
export const STEP = 2;
export const COLUMNS = WIDTH / STEP + 1;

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
/** A mole's centre sits this far above the ground under it. */
export const MOLE_LIFT = 4;
export const MIN_POWER = 10;
export const MAX_POWER = 100;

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

const START_WATER = 10;
/** After this many turns each, the water rises before every turn so the match always ends. */
export const FLOOD_AFTER_ROUNDS = 4;
export const FLOOD_RISE = 5;

type Out = 'ko' | 'drowned' | 'left';

interface Mole {
  id: string;
  name: string;
  /** Column it stands on. */
  col: number;
  hp: number;
  out: Out | null;
  angle: number;
  power: number;
  /** Health taken from other moles. */
  dealt: number;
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

interface State {
  terrain: number[];
  water: number;
  /** -1 (hard left) to 1 (hard right). */
  wind: number;
  moles: Mole[];
  /** Index into `moles` of whoever is aiming. */
  turn: number;
  turnsTaken: number;
  players: number;
  phase: 'aim' | 'flight' | 'boom' | 'done';
  /** When the current phase times out, in server epoch ms. */
  deadline: number;
  shooter: string | null;
  shot: (Shot & { t0: number }) | null;
  blast: Blast | null;
  winner: string | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const active = (s: State) => s.moles.filter((m) => m.out === null);

/** Ground height at any x, 0 outside the world. */
export function heightAt(terrain: readonly number[], x: number): number {
  if (x < 0 || x > WIDTH) return 0;
  const i = Math.min(Math.floor(x / STEP), COLUMNS - 2);
  const f = x / STEP - i;
  return terrain[i]! * (1 - f) + terrain[i + 1]! * f;
}

/** Rolling hills from three sine waves. */
export function makeTerrain(rng: () => number): number[] {
  const waves = [
    { amp: 22, turns: 1 + rng() },
    { amp: 12, turns: 2.5 + rng() * 1.5 },
    { amp: 5, turns: 6 + rng() * 3 },
  ].map((w) => ({ ...w, phase: rng() * Math.PI * 2 }));
  return Array.from({ length: COLUMNS }, (_, i) =>
    round1(62 + waves.reduce((h, w) => h + w.amp * Math.sin((i / COLUMNS) * w.turns * Math.PI * 2 + w.phase), 0)),
  );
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
  /** Centres of the moles a turnip can hit. */
  targets: ReadonlyArray<{ id: string; x: number; y: number }>;
}

/** Flies one turnip from a mole's centre. The whole flight is decided here, on the server, before anyone sees it. */
export function simulateShot(world: World, shooterId: string, angle: number, power: number): Shot {
  const shooter = world.targets.find((t) => t.id === shooterId);
  if (!shooter) throw new Error(`no mole ${shooterId}`);
  const rad = (angle * Math.PI) / 180;
  const dt = 1 / SIM_HZ;
  let x = shooter.x + Math.cos(rad) * MUZZLE;
  let y = shooter.y + Math.sin(rad) * MUZZLE;
  let vx = Math.cos(rad) * power * SPEED_PER_POWER;
  let vy = Math.sin(rad) * power * SPEED_PER_POWER;
  const path = [round1(x), round1(y)];
  const done = (step: number, kind: Shot['end']['kind']): Shot => {
    if (step % SAMPLE_STEPS !== 0 || step === 0) path.push(round1(x), round1(y));
    return { path, ms: Math.round(step * dt * 1000), end: { kind, x: round1(x), y: round1(y) } };
  };

  for (let step = 0; ; step++) {
    const ground = heightAt(world.terrain, x);
    if (y <= Math.max(ground, world.water)) return done(step, ground > world.water ? 'boom' : 'splash');
    const t = step * dt;
    if (world.targets.some((m) => (m.id !== shooterId || t > SAFE_S) && Math.hypot(m.x - x, m.y - y) < MOLE_RADIUS)) {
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

const centre = (s: State, m: Mole) => ({ id: m.id, x: m.col * STEP, y: s.terrain[m.col]! + MOLE_LIFT });

const world = (s: State): World => ({
  terrain: s.terrain,
  water: s.water,
  wind: s.wind,
  targets: active(s).map((m) => centre(s, m)),
});

/** Takes health from a mole and credits whoever caused it. Returns the health actually lost. */
function hurt(mole: Mole, amount: number, by: Mole | undefined, out: Out): number {
  const lost = Math.min(mole.hp, amount);
  mole.hp -= lost;
  if (mole.hp === 0) mole.out = out;
  if (by && by !== mole) by.dealt += lost;
  return lost;
}

/** Moles whose ground is under water are out. Returns them with the health they lost. */
function drown(s: State, by?: Mole): Blast['hits'] {
  return active(s)
    .filter((m) => s.terrain[m.col]! <= s.water)
    .map((m) => ({ id: m.id, damage: hurt(m, m.hp, by, 'drowned') }));
}

/** Raises the water. It takes the lowest moles first and always spares the highest, so a flood names a winner. */
function flood(s: State): void {
  s.water += FLOOD_RISE;
  const standing = active(s);
  const sunk = standing.filter((m) => s.terrain[m.col]! <= s.water).sort((a, b) => s.terrain[a.col]! - s.terrain[b.col]!);
  if (sunk.length === standing.length) sunk.pop();
  for (const m of sunk) hurt(m, m.hp, undefined, 'drowned');
}

function explode(s: State, end: Shot['end']): void {
  const by = s.moles.find((m) => m.id === s.shooter);
  const hits = new Map<string, number>();
  if (end.kind === 'boom') {
    for (const m of active(s)) {
      const at = centre(s, m);
      const reach = 1 - Math.hypot(at.x - end.x, at.y - end.y) / BLAST_RADIUS;
      if (reach > 0) hits.set(m.id, hurt(m, Math.max(1, Math.round(MAX_DAMAGE * reach)), by, 'ko'));
    }
    carve(s.terrain, end.x, end.y, CRATER_RADIUS);
    for (const hit of drown(s, by)) hits.set(hit.id, (hits.get(hit.id) ?? 0) + hit.damage);
  }
  s.blast = { n: s.turnsTaken, ...end, hits: [...hits].map(([id, damage]) => ({ id, damage })) };
}

function finish(s: State, ctx: Ctx): void {
  for (const timer of ['turn', 'impact', 'next']) ctx.clearTimer(timer);
  const left = active(s);
  s.winner = left.length === 1 ? left[0]!.id : null;
  s.shot = null;
  s.phase = 'done';
  s.deadline = ctx.setTimer('end', DONE_MS);
}

/** Hands the turn to the next mole still in, or ends the match when fewer than two are. */
function nextTurn(s: State, ctx: Ctx): void {
  s.shot = null;
  s.blast = null;
  if (active(s).length > 1 && s.turnsTaken >= FLOOD_AFTER_ROUNDS * s.players) flood(s);
  if (active(s).length < 2) {
    finish(s, ctx);
    return;
  }
  do s.turn = (s.turn + 1) % s.moles.length;
  while (s.moles[s.turn]!.out !== null);
  s.wind = Math.round((ctx.rng() * 2 - 1) * 10) / 10;
  s.phase = 'aim';
  s.deadline = ctx.setTimer('turn', TURN_MS);
}

function scores(s: State): Record<string, number> {
  // The winner's bonus is the most anyone else can have dealt, so the last mole standing always tops the table.
  const bonus = MAX_HP * (s.players - 1);
  return Object.fromEntries(
    s.moles.filter((m) => m.out !== 'left').map((m) => [m.id, m.dealt + (m.id === s.winner ? bonus : 0)]),
  );
}

export const burrowBlast = defineGame({
  id: 'burrow-blast',
  name: 'Burrow Blast',
  blurb: 'Take turns lobbing turnips across the hills. Blow the ground away. Last mole standing wins.',
  minPlayers: 2,
  maxPlayers: 8,
  input: z.object({
    angle: z.number().int().min(0).max(180),
    power: z.number().int().min(MIN_POWER).max(MAX_POWER),
    fire: z.boolean(),
  }),

  init(ctx, players): State {
    const terrain = makeTerrain(ctx.rng);
    const seats = players.map((p) => p);
    for (let i = seats.length - 1; i > 0; i--) {
      const j = Math.floor(ctx.rng() * (i + 1));
      [seats[i], seats[j]] = [seats[j]!, seats[i]!];
    }
    const margin = 8;
    const slot = (COLUMNS - 1 - margin * 2) / seats.length;
    const cols = new Map(
      seats.map((p, i) => [p.id, Math.round(margin + slot * (i + 0.5) + (ctx.rng() - 0.5) * slot * 0.5)]),
    );
    // A small ledge under each mole, so nobody starts on a cliff face.
    for (const col of cols.values()) for (let i = col - 3; i <= col + 3; i++) terrain[i] = terrain[col]!;

    const s: State = {
      terrain,
      water: START_WATER,
      wind: 0,
      moles: players.map((p) => {
        const col = cols.get(p.id)!;
        return { id: p.id, name: p.name, col, hp: MAX_HP, out: null, angle: col * STEP < WIDTH / 2 ? 60 : 120, power: 60, dealt: 0 };
      }),
      turn: players.length - 1,
      turnsTaken: 0,
      players: players.length,
      phase: 'aim',
      deadline: 0,
      shooter: null,
      shot: null,
      blast: null,
      winner: null,
    };
    nextTurn(s, ctx);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    const mole = s.moles.find((m) => m.id === playerId);
    if (!mole || mole.out !== null || s.phase === 'done') return;
    // Anyone still in may line up their next shot while they wait.
    mole.angle = input.angle;
    mole.power = input.power;
    if (!input.fire || s.phase !== 'aim' || s.moles[s.turn] !== mole) return;

    ctx.clearTimer('turn');
    const shot = simulateShot(world(s), mole.id, mole.angle, mole.power);
    s.turnsTaken++;
    s.shooter = mole.id;
    s.shot = { ...shot, t0: ctx.now() + LAUNCH_MS };
    s.phase = 'flight';
    s.deadline = ctx.setTimer('impact', LAUNCH_MS + shot.ms);
  },

  onTimer(s, ctx, name) {
    if (name === 'end') ctx.end(scores(s));
    else if (name === 'turn') {
      s.turnsTaken++;
      nextTurn(s, ctx);
    } else if (name === 'impact' && s.shot) {
      explode(s, s.shot.end);
      s.shot = null;
      s.phase = 'boom';
      s.deadline = ctx.setTimer('next', BOOM_MS);
    } else if (name === 'next') nextTurn(s, ctx);
  },

  onLeave(s, ctx, playerId) {
    const mole = s.moles.find((m) => m.id === playerId);
    if (!mole || mole.out === 'left') return;
    const wasIn = mole.out === null;
    mole.out = 'left';
    if (!wasIn || s.phase === 'done') return;
    if (active(s).length < 2) finish(s, ctx);
    else if (s.phase === 'aim' && s.moles[s.turn] === mole) {
      s.turnsTaken++;
      nextTurn(s, ctx);
    }
  },

  tvView(s) {
    const aiming = s.phase === 'aim' ? s.moles[s.turn]! : null;
    return {
      terrain: s.terrain,
      water: s.water,
      wind: s.wind,
      flood: s.turnsTaken >= FLOOD_AFTER_ROUNDS * s.players,
      phase: s.phase,
      deadline: s.deadline,
      turn: s.phase === 'done' ? null : s.moles[s.turn]!.id,
      // Only the aiming mole's barrel is live, so a room of phones lining up shots does not flood the TV.
      aim: aiming && { angle: aiming.angle, power: aiming.power },
      // `seat` stays put when someone leaves, so nobody else's character changes.
      moles: s.moles
        .map((m, seat) => ({ id: m.id, seat, x: m.col * STEP, y: s.terrain[m.col]!, hp: m.hp, out: m.out }))
        .filter((m) => m.out !== 'left'),
      shot: s.shot && { path: s.shot.path, ms: s.shot.ms, t0: s.shot.t0 },
      blast: s.blast,
      winner: s.winner,
    };
  },

  padView(s, playerId) {
    const mole = s.moles.find((m) => m.id === playerId);
    const turn = s.phase === 'done' ? null : s.moles[s.turn]!;
    return {
      phase: s.phase,
      deadline: s.deadline,
      myTurn: turn?.id === playerId,
      // Picks the weapon the TV shows this player with.
      seat: s.moles.findIndex((m) => m.id === playerId),
      turnName: turn?.name ?? null,
      wind: s.wind,
      hp: mole?.hp ?? 0,
      out: mole?.out ?? null,
      angle: mole?.angle ?? 90,
      power: mole?.power ?? 60,
      won: s.phase === 'done' ? s.winner === playerId : null,
      winnerName: s.moles.find((m) => m.id === s.winner)?.name ?? null,
    };
  },
});
