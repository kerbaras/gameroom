import { z } from 'zod';
import { defineGame, type Ctx } from '../../shared/game-sdk';

export const LANES = 7;
const READY_MS = 4_000;
const PLAY_MS = 45_000;
/** Lets the TV show the last catch before the results. */
const OUTRO_MS = 2_000;
/** How long a drop is on screen before it reaches the ships. */
export const FALL_MS = 2_600;
/**
 * A wave is judged this long after it lands, and a move may be dated this far back. A press made
 * in time on the phone therefore counts even when the internet delivers it late.
 */
export const GRACE_MS = 350;
const FIRST_GAP_MS = 1_000;
const LAST_GAP_MS = 520;

export type Kind = 'star' | 'gold' | 'rock';
export const POINTS: Record<Kind, number> = { star: 1, gold: 3, rock: -2 };
const KINDS: Kind[] = ['star', 'gold', 'rock'];

/** One falling thing: its lane, what it is, and when it reaches the ships (ms after `startsAt`). */
export type Drop = [lane: number, kind: number, at: number];

interface Ship {
  lane: number;
  score: number;
  /** Where the ship has been, oldest first: it was in `lane` from `at` on. */
  moves: Array<{ at: number; lane: number }>;
  /** The latest thing that hit this ship. */
  last: { at: number; kind: Kind } | null;
}

interface State {
  startsAt: number;
  drops: Drop[];
  /** Drops before this index have been judged. */
  judged: number;
  /** Indexes of judged drops that at least one ship caught or hit. */
  taken: number[];
  ships: Record<string, Ship>;
}

const pick = (ctx: Ctx, n: number) => Math.floor(ctx.rng() * n);

/**
 * The whole sky, decided up front so every screen can draw it ahead of time. Each wave has one
 * star within reach of the previous one; rocks appear more often as the round goes on and aim at
 * where the last star was, so standing still stops being safe.
 */
function sky(ctx: Ctx): Drop[] {
  const drops: Drop[] = [];
  let starLane = Math.floor(LANES / 2);
  for (let at = FIRST_GAP_MS; at <= PLAY_MS; ) {
    const progress = at / PLAY_MS;
    const reach = progress < 0.4 ? 2 : 3;
    const before = starLane;
    const lo = Math.max(0, before - reach);
    starLane = lo + pick(ctx, Math.min(LANES - 1, before + reach) - lo + 1);
    drops.push([starLane, ctx.rng() < 0.14 ? 1 : 0, at]);

    const rocks = ctx.rng() < 0.2 + 0.6 * progress ? 1 + (ctx.rng() < progress ? 1 : 0) : 0;
    const free = Array.from({ length: LANES }, (_, lane) => lane).filter((lane) => lane !== starLane);
    for (let i = 0; i < rocks; i++) {
      const aimed = i === 0 && before !== starLane && ctx.rng() < 0.6;
      const lane = aimed ? before : free[pick(ctx, free.length)]!;
      free.splice(free.indexOf(lane), 1);
      drops.push([lane, 2, at]);
    }
    at += Math.round(FIRST_GAP_MS + (LAST_GAP_MS - FIRST_GAP_MS) * progress);
  }
  return drops;
}

/** The lane a ship was in at `at`. */
function laneAt(ship: Ship, at: number): number {
  let lane = ship.moves[0]!.lane;
  for (const move of ship.moves) {
    if (move.at > at) break;
    lane = move.lane;
  }
  return lane;
}

/** Judges every drop that landed at least `GRACE_MS` ago, then waits for the next wave. */
function judge(s: State, ctx: Ctx): void {
  const now = ctx.now();
  while (s.judged < s.drops.length) {
    const [lane, kind, offset] = s.drops[s.judged]!;
    const at = s.startsAt + offset;
    if (at + GRACE_MS > now) break;
    const what = KINDS[kind]!;
    let hit = false;
    for (const ship of Object.values(s.ships)) {
      if (laneAt(ship, at) !== lane) continue;
      hit = true;
      ship.score = Math.max(0, ship.score + POINTS[what]);
      ship.last = { at, kind: what };
    }
    if (hit) s.taken.push(s.judged);
    s.judged++;
  }
  // Only what is still on screen matters to the TV.
  s.taken = s.taken.filter((i) => s.startsAt + s.drops[i]![2] > now - 3_000);
  for (const ship of Object.values(s.ships)) {
    // Keep the newest move that is older than anything still to be judged, and all after it.
    while (ship.moves.length > 1 && ship.moves[1]!.at <= now - 2 * GRACE_MS) ship.moves.shift();
  }
  const next = s.drops[s.judged];
  if (next) ctx.setTimer('wave', s.startsAt + next[2] + GRACE_MS - now);
  else ctx.setTimer('end', OUTRO_MS);
}

export const starScoop = defineGame({
  id: 'star-scoop',
  name: 'Star Scoop',
  blurb: 'Steer left and right. Scoop the stars, dodge the rocks.',
  minPlayers: 1,
  maxPlayers: 8,
  /** The lane the ship moved to and when, on the server clock as the phone knows it. */
  input: z.object({ lane: z.number().int().min(0).max(LANES - 1), at: z.number().finite() }),

  init(ctx, players): State {
    const now = ctx.now();
    const startsAt = now + READY_MS;
    const drops = sky(ctx);
    ctx.setTimer('wave', READY_MS + drops[0]![2] + GRACE_MS);
    return {
      startsAt,
      drops,
      judged: 0,
      taken: [],
      // Ships start spread out so everyone can find theirs.
      ships: Object.fromEntries(
        players.map((p, i) => {
          const lane = Math.floor(((i + 0.5) * LANES) / players.length);
          return [p.id, { lane, score: 0, moves: [{ at: now, lane }], last: null }];
        }),
      ),
    };
  },

  onInput(s, ctx, playerId, input) {
    const ship = s.ships[playerId];
    if (!ship) return;
    const now = ctx.now();
    // The phone's own time is trusted only within the grace window.
    const at = Math.min(now, Math.max(now - GRACE_MS, input.at));
    // Moves can overtake each other on the way here, so each goes where its time puts it.
    const after = ship.moves.findIndex((move) => move.at > at);
    ship.moves.splice(after < 0 ? ship.moves.length : after, 0, { at, lane: input.lane });
    ship.lane = ship.moves.at(-1)!.lane;
  },

  onTimer(s, ctx, name) {
    if (name === 'wave') judge(s, ctx);
    else if (name === 'end') ctx.end(Object.fromEntries(Object.entries(s.ships).map(([id, ship]) => [id, ship.score])));
  },

  onLeave(s, _ctx, playerId) {
    delete s.ships[playerId];
  },

  tvView: (s) => ({
    startsAt: s.startsAt,
    playUntil: s.startsAt + PLAY_MS,
    drops: s.drops,
    judged: s.judged,
    taken: s.taken,
    ships: Object.fromEntries(
      Object.entries(s.ships).map(([id, ship]) => [id, { lane: ship.lane, score: ship.score, last: ship.last }]),
    ),
  }),
  padView: (s, playerId) => {
    const ship = s.ships[playerId];
    return {
      startsAt: s.startsAt,
      playUntil: s.startsAt + PLAY_MS,
      lane: ship?.lane ?? 0,
      score: ship?.score ?? 0,
      last: ship?.last ?? null,
      best: Math.max(0, ...Object.values(s.ships).map((other) => other.score)),
    };
  },
});
