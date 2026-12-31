import { game, hold, LATE_MS, type World } from '@tapup/engine';
import { ordinal } from '@tapup/shared/results';

const READY_MS = 4_000;
const STEP_MS = 10;
/** Metres from the start to the flag on the first level. */
export const GOAL = 100;
/** Metres per second while a thumb is down: the track is 12.5 s of running. */
export const SPEED = 8;
/** Metres lost by a runner who moves on red. */
export const SETBACK = 20;
type Span = readonly [min: number, max: number];
/** A track and its lights: how far the flag is, how long each light stays lit, and how often amber is a bluff. */
export interface Course {
  /** Metres from the start to the flag. */
  goal: number;
  greenMs: Span;
  /** The warning before red. Screens are told when it ends, so every one turns together whatever its lag. */
  amberMs: Span;
  redMs: Span;
  /** The chance that an amber after a real one goes back to green instead of red. Two never bluff in a row. */
  fakes: number;
  /** The hour the TV paints it at. */
  sky: Sky;
}
export type Sky = 'dusk' | 'sundown' | 'night';

export const LEVELS: Array<{ id: string; name: string; is: Course }> = [
  { id: 'classic', name: 'Classic', is: { goal: GOAL, greenMs: [1_800, 4_200], amberMs: [600, 1_100], redMs: [2_200, 3_800], fakes: 0, sky: 'dusk' } },
  // Half the green and less warning: more reds to be caught on, and less time to bank ground between them.
  { id: 'quick-lights', name: 'Quick Lights', is: { goal: GOAL, greenMs: [900, 2_200], amberMs: [450, 800], redMs: [1_400, 2_600], fakes: 0, sky: 'sundown' } },
  // A longer run where about two ambers in seven are a bluff: letting go on every one loses the race, holding through the wrong one loses 20 m.
  { id: 'fake-out', name: 'Fake Out', is: { goal: 130, greenMs: [1_400, 3_200], amberMs: [600, 1_000], redMs: [2_000, 3_200], fakes: 0.4, sky: 'night' } },
];
/** A thumb that lifts this soon after red is still in time. */
export const GRACE_MS = 250;
/** A press this close before green starts the run on green: the phone's clock is only nearly the server's. */
export const EARLY_MS = 150;
/** Once someone is home the rest have this long. */
const STRAGGLER_MS = 12_000;
const MAX_RACE_MS = 100_000;
/** Lets the TV show the last runner reach the flag before the results. */
const PHOTO_MS = 2_500;

export type Light = 'green' | 'amber' | 'red';

/** Every time in here is in ms since the race started. */
interface Runner {
  /** Metres banked, not counting the stretch being run now. */
  pos: number;
  /** When the current run began, or null while standing. */
  since: number | null;
  /** Caught moving on red; stuck until the next green. */
  out: boolean;
  /** Caught with a thumb that has not lifted since. */
  spent: boolean;
  busts: number;
}

/** The light from `from` until `next`. */
interface Lit {
  light: Light;
  from: number;
  next: number;
}

interface Track {
  /** Metres to the flag. A race saved before there were levels has none: it is on the first. */
  goal?: number;
  sky?: Sky;
  /** The whole race's lights, green first. Screens are never told when green ends. */
  lights: Lit[];
  /** Player ids in the order they reached the flag. */
  finished: string[];
  /** When the rest run out of time, once someone is home. */
  lastCall: number | null;
  over: boolean;
}

type Race = World<Track, Runner>;

const round = (metres: number) => Math.round(metres * 100) / 100;

function schedule(rng: () => number, { greenMs, amberMs, redMs, fakes }: Course): Lit[] {
  const lights: Lit[] = [];
  for (let from = 0, bluffed = false; from <= MAX_RACE_MS; ) {
    for (const [light, [min, max]] of [['green', greenMs], ['amber', amberMs], ['red', redMs]] as const) {
      // An amber that was a bluff is followed by green again; the next one is real, so red is never two bluffs away.
      if (light === 'red' && (bluffed = !bluffed && fakes > 0 && rng() < fakes)) break;
      const next = from + Math.round(min + rng() * (max - min));
      lights.push({ light, from, next });
      from = next;
    }
  }
  return lights;
}

const goalOf = (map: Track) => map.goal ?? GOAL;

/** Red until the race starts. */
const litAt = ({ lights }: Track, t: number): Lit => lights.find((lit) => lit.from <= t && t < lit.next) ?? { light: 'red', from: -READY_MS, next: 0 };

/** When running was last allowed again before this green: its own start, or that of the green before a bluff. */
function goFrom({ lights }: Track, green: Lit): number {
  let i = lights.indexOf(green);
  while (i > 0 && lights[i - 1]!.light !== 'red') i--;
  return lights[i]?.from ?? green.from;
}

/** A run that began on this red; one queued for the next green has not moved yet. */
const onRed = (lit: Lit, since: number) => lit.light === 'red' && since < lit.next;

/** Metres covered at `t`, counting the stretch being run; nobody gains ground after the light turned red. */
function reached(r: Runner, goal: number, lit: Lit, t: number): number {
  if (r.since === null) return r.pos;
  const until = onRed(lit, r.since) ? Math.min(lit.from, t) : t;
  return round(Math.min(goal, r.pos + (SPEED * Math.max(0, until - r.since)) / 1000));
}

function stand(r: Runner, pos: number): void {
  r.pos = pos;
  r.since = null;
}

/** `held` says whether the thumb is still down: a late release is caught with it already up. */
function bust(r: Runner, goal: number, lit: Lit, held: boolean): void {
  stand(r, Math.max(0, reached(r, goal, lit, lit.from) - SETBACK));
  r.out = true;
  r.spent = held;
  r.busts++;
}

/** Brings home everyone who has reached the flag, first come first. */
function finish({ map, bodies }: Race, lit: Lit, t: number): void {
  const goal = goalOf(map);
  const home = Object.entries(bodies)
    .flatMap(([id, r]) => {
      if (r.since === null) return [];
      return reached(r, goal, lit, t) >= goal ? [{ id, r, at: r.since + ((goal - r.pos) / SPEED) * 1000 }] : [];
    })
    .sort((a, b) => a.at - b.at);
  for (const { id, r } of home) {
    stand(r, goal);
    map.finished.push(id);
    map.lastCall ??= t + STRAGGLER_MS;
  }
}

function step(race: Race, t: number): void {
  const { map, bodies } = race;
  if (map.over) return;
  const now = t + STEP_MS;
  const lit = litAt(map, now);
  const passed = (at: number) => at > t && at <= now;
  const runners = Object.values(bodies);
  if (lit.light === 'green' && passed(lit.from)) for (const r of runners) r.out = false;
  // Judged late, so a release sent in time over a slow link has arrived by now.
  if (lit.light === 'red' && passed(lit.from + GRACE_MS + LATE_MS)) {
    for (const r of runners) if (r.since !== null && onRed(lit, r.since)) bust(r, goalOf(map), lit, true);
  }
  finish(race, lit, now);
  map.over = now >= Math.min(map.lastCall ?? Infinity, MAX_RACE_MS) || map.finished.length === runners.length;
  if (map.over) for (const r of runners) stand(r, reached(r, goalOf(map), lit, now));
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

export const goGoFreeze = game({
  id: 'go-go-freeze',
  name: 'Go Go Freeze',
  blurb: 'Hold to run on green. Move on red and you are sent back.',
  players: [2, 8],
})
  .levels(LEVELS)
  .world((course) => ({
    map: (rng): Track => ({ goal: course.goal, sky: course.sky, lights: schedule(rng, course), finished: [], lastCall: null, over: false }),
    spawn: (): Runner => ({ pos: 0, since: null, out: false, spent: false, busts: 0 }),
    leave({ map, bodies }, playerId) {
      if (map.finished.includes(playerId)) return;
      delete bodies[playerId];
      map.over ||= map.finished.length > 0 && map.finished.length === Object.keys(bodies).length;
    },
    physics: { stepMs: STEP_MS, viewMs: 50, step },
  }))
  .round({
    readyMs: READY_MS,
    playMs: MAX_RACE_MS,
    outroMs: PHOTO_MS,
    score(r, { map, bodies }) {
      // A race that ends with every runner on the start line has no winner, whether they never ran or were sent back.
      if (Object.values(bodies).every((o) => o.pos <= 0)) return 0;
      const place = placings(Object.fromEntries(Object.entries(bodies).map(([id, o]) => [id, o.pos])), map.finished);
      return Object.keys(bodies).length + 1 - place[Object.keys(bodies).find((id) => bodies[id] === r)!]!;
    },
    // A runner who leaves short of the flag did not place; one who is home stays in the race and keeps their place.
    kept: () => 0,
    over: ({ map }) => map.over,
  })
  .control('run', hold('Hold to run', 'Let go before red'), (r, held, race, { t, madeAt }) => {
    const { map } = race;
    const goal = goalOf(map);
    if (map.over || r.pos >= goal) return;
    const lit = litAt(map, t);
    if (!held) {
      r.spent = false;
      if (r.since === null) return;
      const moving = onRed(lit, r.since);
      if (moving && madeAt > lit.from + GRACE_MS) return bust(r, goal, lit, false);
      const pos = reached(r, goal, lit, madeAt);
      // The thumb was down past the flag, which no step has seen yet.
      if (pos >= goal) finish(race, lit, t);
      else stand(r, pos);
      return;
    }
    if (r.since !== null) return;
    if (r.out) {
      // Caught runners get the same head start as the rest; a thumb down any earlier has to lift, and is told so.
      if (madeAt >= lit.next - EARLY_MS) r.since = lit.next;
      else r.spent = true;
      return;
    }
    // A press is judged by the light at the time it was made, which may not be the light it arrives under.
    // A thumb that is down before the race runs on the first green; on red a press may be only just early.
    if (lit.light !== 'red') r.since = Math.max(madeAt, lit.light === 'green' ? goFrom(map, lit) : 0);
    else if (t < 0 || madeAt >= lit.next - EARLY_MS) r.since = lit.next;
    else if (madeAt <= lit.from) r.since = madeAt;
    else if (madeAt > lit.from + GRACE_MS) bust(r, goal, lit, true);
    // A thumb that lands as the light turns is not punished, and runs on the next green if it stays down.
    else r.since = lit.next;
    finish(race, lit, t);
  })
  .build({
    tv({ map, bodies }, { startsAt, finishAt, t }) {
      const lit = litAt(map, t > 0 ? t : -1);
      const [before, after] = [-1, 1].map((by) => map.lights[map.lights.indexOf(lit) + by]?.light);
      return {
        startsAt,
        goal: goalOf(map),
        sky: map.sky ?? 'dusk',
        endsAt: map.lastCall === null ? finishAt : Math.min(finishAt, startsAt + map.lastCall),
        light: lit.light,
        /** Hidden (0) while green: nobody knows how long green lasts. */
        nextAt: lit.light === 'green' ? 0 : startsAt + lit.next,
        redAt: lit.light === 'red' ? startsAt + lit.from : 0,
        /** An amber that goes back to green says so, so a screen does not turn red on its own; nobody is shown it before it ends. */
        bluff: lit.light === 'amber' && after === 'green',
        /** When the amber before this green turned out a bluff. */
        bluffedAt: lit.light === 'green' && before === 'amber' ? startsAt + lit.from : 0,
        runners: Object.fromEntries(
          Object.entries(bodies).map(([id, { pos, since, out, busts }]) => [id, { pos, since: since === null ? null : startsAt + since, out, busts }]),
        ),
        finished: map.finished,
        over: map.over,
      };
    },
    phone(r, { map, bodies }) {
      const place = map.finished.findIndex((id) => bodies[id] === r) + 1;
      if (place) return { big: ordinal(place), note: 'You made it home!', done: true };
      // The light is on the TV, which turns it on time whatever this phone's lag.
      return { big: r.out ? 'Caught!' : undefined, note: r.spent ? 'Lift your thumb' : r.out ? 'Wait for green' : 'Watch the light on the TV', buzz: r.out, fill: r.pos / goalOf(map) };
    },
  });
