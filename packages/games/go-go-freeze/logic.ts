import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';

const READY_MS = 4_000;
/** Metres from the start to the flag. */
export const GOAL = 100;
/** Metres per second while a thumb is down: the track is 12.5 s of running. */
export const SPEED = 8;
/** Metres lost by a runner who moves on red. */
export const SETBACK = 20;
const GREEN_MS = [1_800, 4_200] as const;
/** The warning before red. Phones are told the red deadline here, so every screen turns red together whatever its lag. */
const AMBER_MS = [600, 1_100] as const;
const RED_MS = [2_200, 3_800] as const;
/** A thumb that lifts this soon after red is still in time. */
export const GRACE_MS = 250;
/** How far in the past a phone may say its thumb moved; a release sent on time over a slow link still counts. */
export const LAG_MS = 600;
/** A press this close before green starts the run on green: the phone's clock is only nearly the server's. */
export const EARLY_MS = 150;
/** Once someone is home the rest have this long. */
const STRAGGLER_MS = 12_000;
const MAX_RACE_MS = 100_000;
/** Lets the TV show the last runner reach the flag before the results. */
const PHOTO_MS = 2_500;

export type Light = 'green' | 'amber' | 'red';

interface Runner {
  /** Metres banked, not counting the stretch being run now. */
  pos: number;
  /** When the current run began (server ms), or null while standing. */
  since: number | null;
  /** Caught moving on red; stuck until the next green. */
  out: boolean;
  busts: number;
  /** Time of this player's latest input, so inputs cannot be reordered into the past. */
  last: number;
}

interface State {
  startsAt: number;
  endsAt: number;
  light: Light;
  /** When the light changes next (server ms). Hidden (0) while green: nobody knows how long green lasts. */
  nextAt: number;
  /** When the light last turned red. */
  redAt: number;
  /** When the light last turned green; the start of the race until then. */
  greenAt: number;
  runners: Record<string, Runner>;
  /** Player ids in the order they reached the flag. */
  finished: string[];
}

type Timers = Pick<Ctx, 'now' | 'setTimer' | 'clearTimer'>;

const between = (ctx: Pick<Ctx, 'rng'>, [min, max]: readonly [number, number]) => Math.round(min + ctx.rng() * (max - min));
const round = (metres: number) => Math.round(metres * 100) / 100;

/** Banks the stretch run from `since` to `end` and stands the runner still. */
function bank(ctx: Timers, id: string, r: Runner, end: number): void {
  if (r.since === null) return;
  r.pos = round(Math.min(GOAL, r.pos + (SPEED * Math.max(0, end - r.since)) / 1000));
  r.since = null;
  ctx.clearTimer(`fin:${id}`);
}

function bust(s: State, ctx: Timers, id: string, r: Runner): void {
  bank(ctx, id, r, s.redAt);
  r.pos = Math.max(0, r.pos - SETBACK);
  r.out = true;
  r.busts++;
}

function reachFlag(s: State, ctx: Timers, id: string): void {
  s.finished.push(id);
  const everyone = s.finished.length === Object.keys(s.runners).length;
  const wait = everyone ? PHOTO_MS : STRAGGLER_MS;
  if (everyone || ctx.now() + wait < s.endsAt) s.endsAt = ctx.setTimer('end', wait);
}

/** Stops a run at `t`. Still moving after the grace on red is a bust. */
function stop(s: State, ctx: Timers, id: string, r: Runner, t: number): void {
  if (r.since === null) return;
  // A press queued just before green (`since` is the green deadline) and let go again never moved.
  const moving = s.light === 'red' && r.since < s.nextAt;
  if (moving && t > s.redAt + GRACE_MS) return bust(s, ctx, id, r);
  bank(ctx, id, r, moving ? Math.min(t, s.redAt) : t);
  if (r.pos >= GOAL) reachFlag(s, ctx, id);
}

/** Metres covered at `now`, counting the stretch being run; nobody gains ground after the light turned red. */
function reached(s: State, r: Runner, now: number): number {
  if (r.since === null) return r.pos;
  const until = s.light === 'red' && r.since < s.nextAt ? s.redAt : now;
  return round(Math.min(GOAL, r.pos + (SPEED * Math.max(0, until - r.since)) / 1000));
}

/** Finishers by arrival, then the rest by distance; equal distances share a place. */
export function placings(pos: Record<string, number>, finished: string[]): Record<string, number> {
  const place: Record<string, number> = {};
  finished.forEach((id, i) => (place[id] = i + 1));
  const rest = Object.keys(pos).filter((id) => !(id in place));
  for (const id of rest) {
    place[id] = finished.length + 1 + rest.filter((other) => pos[other]! > pos[id]!).length;
  }
  return place;
}

export const goGoFreeze = defineGame({
  id: 'go-go-freeze',
  name: 'Go Go Freeze',
  blurb: 'Hold to run on green. Move on red and you are sent back.',
  minPlayers: 2,
  maxPlayers: 8,
  /** `at` is the phone's reading of the server clock when the thumb went down or up. */
  input: z.object({ run: z.boolean(), at: z.number() }),

  init(ctx, players): State {
    const startsAt = ctx.setTimer('light', READY_MS);
    return {
      startsAt,
      endsAt: ctx.setTimer('end', READY_MS + MAX_RACE_MS),
      light: 'red',
      nextAt: startsAt,
      redAt: ctx.now(),
      greenAt: startsAt,
      runners: Object.fromEntries(
        players.map((p): [string, Runner] => [p.id, { pos: 0, since: null, out: false, busts: 0, last: 0 }]),
      ),
      finished: [],
    };
  },

  onInput(s, ctx, playerId, input) {
    const r = s.runners[playerId];
    if (!r || s.finished.includes(playerId)) return;
    const now = ctx.now();
    // Trust the phone's timestamp, but only so far back, and never before its previous input.
    const t = Math.max(r.last, Math.min(now, Math.max(input.at, now - LAG_MS)));
    r.last = t;
    if (!input.run) return stop(s, ctx, playerId, r, t);
    if (r.since !== null || r.out) return;
    // A press is judged by the light at the time it was made, which may not be the light it arrives under.
    if (s.light === 'red') {
      if (t >= s.nextAt - EARLY_MS) r.since = s.nextAt;
      // Before the race a press is only early.
      else if (now < s.startsAt) return;
      // Made before red and delivered late: running, and judged with everyone else still down.
      else if (t <= s.redAt) {
        r.since = t;
        // The finish timer does not fire on red, so a flag crossed before red is given here.
        if (reached(s, r, now) >= GOAL) {
          bank(ctx, playerId, r, s.redAt);
          return reachFlag(s, ctx, playerId);
        }
      }
      // A thumb that lands as the light turns is not punished.
      else if (t <= s.redAt + GRACE_MS) return;
      else return bust(s, ctx, playerId, r);
    } else {
      // A press from the red just gone that arrives on green is not judged twice: it starts with the green.
      r.since = Math.max(t, s.greenAt);
    }
    ctx.setTimer(`fin:${playerId}`, Math.max(0, r.since + ((GOAL - r.pos) / SPEED) * 1000 - now));
  },

  onTimer(s, ctx, name) {
    if (name === 'end') {
      const pos = Object.fromEntries(Object.entries(s.runners).map(([id, r]) => [id, reached(s, r, ctx.now())]));
      const place = placings(pos, s.finished);
      const racers = Object.keys(s.runners).length;
      return ctx.end(Object.fromEntries(Object.entries(place).map(([id, p]) => [id, racers + 1 - p])));
    }
    if (name === 'light') {
      if (s.light === 'red') {
        s.light = 'green';
        s.greenAt = ctx.now();
        s.nextAt = 0;
        for (const r of Object.values(s.runners)) r.out = false;
        ctx.setTimer('light', between(ctx, GREEN_MS));
      } else if (s.light === 'green') {
        s.light = 'amber';
        s.nextAt = ctx.setTimer('light', between(ctx, AMBER_MS));
      } else {
        s.light = 'red';
        s.redAt = ctx.now();
        s.nextAt = ctx.setTimer('light', between(ctx, RED_MS));
        // Judged late, so a release sent in time over a slow link has arrived by now.
        ctx.setTimer('judge', GRACE_MS + LAG_MS);
      }
      return;
    }
    if (name === 'judge') {
      for (const [id, r] of Object.entries(s.runners)) if (r.since !== null) bust(s, ctx, id, r);
      return;
    }
    const id = name.slice('fin:'.length);
    const r = s.runners[id];
    // On red the judge decides: the runner either let go in time short of the flag, or gets sent back.
    if (!r || r.since === null || s.light === 'red') return;
    bank(ctx, id, r, ctx.now());
    r.pos = GOAL;
    reachFlag(s, ctx, id);
  },

  onLeave(s, ctx, playerId) {
    if (s.finished.includes(playerId)) return;
    ctx.clearTimer(`fin:${playerId}`);
    delete s.runners[playerId];
    if (s.finished.length > 0 && s.finished.length === Object.keys(s.runners).length) {
      s.endsAt = ctx.setTimer('end', PHOTO_MS);
    }
  },

  tvView: (s) => ({
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    light: s.light,
    nextAt: s.nextAt,
    redAt: s.redAt,
    runners: Object.fromEntries(
      Object.entries(s.runners).map(([id, r]) => [id, { pos: r.pos, since: r.since, out: r.out, busts: r.busts }]),
    ),
    finished: s.finished,
  }),
  padView: (s, playerId) => {
    const r = s.runners[playerId];
    return {
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      light: s.light,
      nextAt: s.nextAt,
      redAt: s.redAt,
      pos: r?.pos ?? 0,
      since: r?.since ?? null,
      out: r?.out ?? false,
      busts: r?.busts ?? 0,
      /** 1-based finishing place, 0 while still running. */
      place: s.finished.indexOf(playerId) + 1,
    };
  },
});
