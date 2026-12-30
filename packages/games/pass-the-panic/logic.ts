import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';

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
const BOOM_MS = 3_200;
const DONE_MS = 4_000;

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

interface State {
  phase: Phase;
  round: number;
  startsAt: number;
  /** Everyone still in the room, in the order they stand on the TV, left to right. */
  seats: string[];
  names: Record<string, string>;
  /** Blown up, first out first. */
  out: string[];
  /** How many players each of them outlasted; kept when they leave the room. */
  outlasted: Record<string, number>;
  /** How many bombs have gone off. */
  booms: number;
  /** Who still has this round's deflection. */
  shields: Record<string, boolean>;
  holder: string | null;
  /** Who threw the bomb the holder caught; null when it was dealt. */
  cameFrom: string | null;
  heldAt: number;
  /** When the holder may pass. */
  freeAt: number;
  /** The holder's swipe made before `freeAt`. */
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
  boom: string | null;
  winner: string | null;
}

const alive = (s: State) => s.seats.filter((id) => !s.out.includes(id));

/** The next player still standing on that side, around the ends of the row, and whether the throw goes around. */
export function neighbour(seats: string[], out: string[], id: string, dir: Dir): { id: string; wraps: boolean } | null {
  const step = dir === 'left' ? -1 : 1;
  const from = seats.indexOf(id);
  for (let n = 1; n < seats.length; n++) {
    const at = from + step * n;
    const other = seats[((at % seats.length) + seats.length) % seats.length]!;
    if (!out.includes(other)) return { id: other, wraps: at < 0 || at >= seats.length };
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

function hold(s: State, ctx: Ctx, id: string, cameFrom: string | null): void {
  s.holder = id;
  s.cameFrom = cameFrom;
  s.flight = null;
  s.guard = false;
  s.queued = null;
  s.heldAt = ctx.now();
  s.freeAt = ctx.setTimer('free', HOLD_MS);
}

function fly(s: State, ctx: Ctx, from: string, to: string, ms: number, bounced: boolean): void {
  ctx.clearTimer('free');
  s.holder = null;
  s.queued = null;
  s.guard = false;
  s.flight = { from, to, startAt: ctx.now(), landAt: ctx.setTimer('land', ms), bounced };
}

function pass(s: State, ctx: Ctx, from: string, dir: Dir): void {
  const to = neighbour(s.seats, s.out, from, dir);
  if (to) fly(s, ctx, from, to.id, to.wraps ? WRAP_MS : FLIGHT_MS, false);
}

function startRound(s: State, ctx: Ctx, readyMs: number): void {
  const standing = alive(s);
  s.round++;
  s.phase = 'ready';
  s.boom = null;
  s.swell = false;
  s.heat = 0;
  s.flight = null;
  s.guard = false;
  s.queued = null;
  s.cameFrom = null;
  s.shields = Object.fromEntries(standing.map((id) => [id, true]));
  s.holder = standing[Math.floor(ctx.rng() * standing.length)]!;
  s.startsAt = ctx.setTimer('start', readyMs);
}

function finish(s: State, ctx: Ctx): void {
  for (const timer of ['start', 'free', 'land', 'hiss', 'red', 'fuse', 'judge', 'next']) ctx.clearTimer(timer);
  s.phase = 'done';
  s.winner = alive(s)[0] ?? null;
  s.holder = null;
  s.flight = null;
  ctx.setTimer('end', DONE_MS);
}

function explode(s: State, ctx: Ctx, id: string): void {
  for (const timer of ['free', 'land', 'hiss', 'red', 'fuse', 'judge']) ctx.clearTimer(timer);
  s.phase = 'boom';
  s.boom = id;
  s.out.push(id);
  s.outlasted[id] = s.booms++;
  s.holder = null;
  s.flight = null;
  s.swell = false;
  ctx.fx('all', 'boom', { playerId: id });
  ctx.setTimer('next', BOOM_MS);
}

/** One point for every player outlasted. */
function scores(s: State): Record<string, number> {
  const result: Record<string, number> = {};
  for (const id of s.out) result[id] = s.outlasted[id]!;
  for (const id of alive(s)) result[id] = s.booms;
  return result;
}

export const passThePanic = defineGame({
  id: 'pass-the-panic',
  name: 'Pass the Panic',
  blurb: 'Swipe the bomb left or right before it blows. One deflection each per round.',
  minPlayers: 2,
  maxPlayers: 8,
  /** `at` is the phone's reading of the server clock when the finger moved. */
  input: z.object({ act: z.enum(['left', 'right', 'shield']), at: z.number() }),

  init(ctx, players): State {
    const s: State = {
      phase: 'ready',
      round: 0,
      startsAt: 0,
      seats: players.map((p) => p.id),
      names: Object.fromEntries(players.map((p) => [p.id, p.name])),
      out: [],
      outlasted: {},
      booms: 0,
      shields: {},
      holder: null,
      cameFrom: null,
      heldAt: 0,
      freeAt: 0,
      queued: null,
      flight: null,
      guard: false,
      heat: 0,
      blowAt: 0,
      heatAt: [0, 0],
      swell: false,
      boom: null,
      winner: null,
    };
    startRound(s, ctx, READY_MS);
    return s;
  },

  onInput(s, ctx, playerId, input) {
    if (s.phase !== 'play') return;
    const now = ctx.now();
    // Never later than now, never further back than a slow link explains.
    const at = Math.min(now, Math.max(input.at, now - LAG_MS));

    if (input.act === 'shield') {
      if (!s.shields[playerId]) return;
      if (s.flight?.to === playerId && !s.guard) {
        s.guard = true;
        s.shields[playerId] = false;
      } else if (s.holder === playerId && s.cameFrom && at <= s.heldAt + CATCH_MS && (!s.swell || at <= Math.max(s.blowAt, s.heldAt))) {
        // The tap was made as the bomb arrived and reached the server just after the catch.
        s.shields[playerId] = false;
        fly(s, ctx, playerId, s.cameFrom, FLIGHT_MS, true);
      }
      return;
    }

    if (s.holder !== playerId) return;
    if (s.swell) {
      // The fuse is out. Only a pass made before that, by a holder who was free to pass, still goes.
      if (at <= s.blowAt && s.freeAt <= s.blowAt) pass(s, ctx, playerId, input.act);
    } else if (now < s.freeAt) {
      s.queued = input.act;
    } else {
      pass(s, ctx, playerId, input.act);
    }
  },

  onTimer(s, ctx, name) {
    switch (name) {
      case 'start': {
        const fuse = fuseFor(s.round, ctx.rng);
        const now = ctx.now();
        s.phase = 'play';
        s.blowAt = ctx.setTimer('fuse', fuse.ms);
        s.heatAt = [now + fuse.hiss, now + fuse.red];
        if (fuse.hiss < fuse.ms) ctx.setTimer('hiss', fuse.hiss);
        if (fuse.red < fuse.ms) ctx.setTimer('red', fuse.red);
        hold(s, ctx, s.holder!, null);
        return;
      }
      case 'hiss':
        s.heat = Math.max(s.heat, 1) as Heat;
        return;
      case 'red':
        s.heat = 2;
        return;
      case 'free':
        // Hands that come free after the fuse ran out were not free in time.
        if (s.holder && s.queued && !s.swell) pass(s, ctx, s.holder, s.queued);
        return;
      case 'land': {
        const flight = s.flight;
        if (!flight) return;
        if (s.guard && !s.out.includes(flight.from) && s.seats.includes(flight.from)) {
          fly(s, ctx, flight.to, flight.from, FLIGHT_MS, true);
        } else if (s.swell && !(s.shields[flight.to] && s.seats.includes(flight.from) && !s.out.includes(flight.from))) {
          explode(s, ctx, flight.to);
        } else {
          hold(s, ctx, flight.to, flight.from);
          // A spent fuse waits only for a deflection tapped while the bomb was in the air and still on its way.
          if (s.swell) ctx.setTimer('judge', LAG_MS);
        }
        return;
      }
      case 'fuse':
        s.swell = true;
        // A bomb in the air goes off where it comes down; a held one waits for a pass still on its way.
        if (s.holder) ctx.setTimer('judge', LAG_MS);
        return;
      case 'judge':
        if (s.holder) explode(s, ctx, s.holder);
        return;
      case 'next':
        if (alive(s).length < 2) finish(s, ctx);
        else startRound(s, ctx, NEXT_READY_MS);
        return;
      case 'end':
        ctx.end(scores(s));
        return;
    }
  },

  onLeave(s, ctx, playerId) {
    if (s.phase === 'done') return;
    const wasOut = s.out.includes(playerId);
    // Whoever stood next to them takes over a bomb that was theirs or on its way to them.
    const heir = wasOut ? null : neighbour(s.seats, s.out, playerId, 'right')?.id ?? null;
    s.seats = s.seats.filter((id) => id !== playerId);
    s.out = s.out.filter((id) => id !== playerId);
    delete s.names[playerId];
    delete s.shields[playerId];
    if (s.cameFrom === playerId) s.cameFrom = null;
    if (wasOut) return;
    if (alive(s).length < 2) {
      if (s.phase !== 'boom') finish(s, ctx);
      return;
    }
    if (s.phase === 'ready') {
      if (s.holder === playerId) s.holder = heir;
    } else if (s.phase === 'play' && (s.holder === playerId || s.flight?.to === playerId)) {
      ctx.clearTimer('land');
      hold(s, ctx, heir!, null);
      if (s.swell) ctx.setTimer('judge', LAG_MS);
    }
  },

  tvView: (s) => ({
    phase: s.phase,
    round: s.round,
    startsAt: s.startsAt,
    seats: s.seats,
    out: s.out,
    shields: s.shields,
    holder: s.holder,
    freeAt: s.freeAt,
    flight: s.flight,
    guard: s.guard,
    heat: s.heat,
    swell: s.swell,
    boom: s.boom,
    winner: s.winner,
  }),

  padView: (s, playerId) => {
    const standing = s.seats.includes(playerId) && !s.out.includes(playerId);
    const name = (dir: Dir) => (standing ? s.names[neighbour(s.seats, s.out, playerId, dir)?.id ?? ''] ?? null : null);
    return {
      phase: s.phase,
      round: s.round,
      startsAt: s.startsAt,
      /** What the bomb is to this player right now. */
      role: !standing ? ('out' as const) : s.holder === playerId ? ('holder' as const) : s.flight?.to === playerId ? ('incoming' as const) : ('safe' as const),
      left: name('left'),
      right: name('right'),
      shield: s.shields[playerId] ?? false,
      shieldUp: s.guard && s.flight?.to === playerId,
      freeAt: s.freeAt,
      queued: s.holder === playerId ? s.queued : null,
      heat: s.heat,
      swell: s.swell,
      /** Where the bomb is, for players it is not with. */
      with: s.names[s.holder ?? s.flight?.to ?? ''] ?? null,
      boom: s.boom === null ? null : s.boom === playerId ? ('me' as const) : s.names[s.boom] ?? null,
      won: s.winner === playerId,
      standing: alive(s).length,
    };
  },
});
