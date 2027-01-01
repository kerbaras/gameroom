import { fling, game, type World } from '@tapup/engine';
import { ALL_PINS, PIN_COUNT, pinsIn, roll } from './physics';
import { setupOf, type Alleys } from './racks';

export const LEVELS: Array<{ id: string; name: string; is: { lane?: Alleys } }> = [
  { id: 'boardwalk', name: 'Ten Pins', is: {} },
  { id: 'racks', name: 'Trick Racks', is: { lane: 'racks' } },
  { id: 'bumpers', name: 'Bumper Lane', is: { lane: 'bumpers' } },
];

export const FRAMES = 5;
const READY_MS = 3_500;
/** Everyone bowls the frame at once; whoever has not finished by now scores nothing for the balls left. */
const FRAME_MS = 35_000;
/** The last frame can take three balls. */
const LAST_FRAME_MS = 45_000;
/** The bowler's run-up, before the ball leaves the hand: the "release" event of the avatars' `bowl` clip. */
export const RELEASE_MS = 139;
/** The sweep clears the fallen pins before the next ball. */
export const SWEEP_MS = 1_100;
/** A look at the lanes between frames, and at the final scores before the results. */
const PAUSE_MS = 1_800;
const FINAL_MS = 3_500;
const STEP_MS = 20;

export interface Shot {
  /** Counts the bowler's balls, so a screen can tell a new one from the one it has drawn. */
  n: number;
  /** When it was thrown. In the world times are in ms since the game started; the TV gets them by the server's clock. */
  at: number;
  power: number;
  aim: number;
  /** The pins standing before and after, a bit per spot. */
  before: number;
  after: number;
  /** Whether this was the first ball at a full rack: clearing it is a strike, not a spare. */
  fresh: boolean;
  /** How long the ball and pins take, from the release. */
  ms: number;
}

export interface Bowler {
  /** The pins knocked down by each ball, frame by frame. */
  frames: number[][];
  /** The pins standing for the next ball, a bit per spot. */
  standing: number;
  shot: Shot | null;
  /** When the lane is set for the next ball. */
  readyAt: number;
}

type Phase = 'ready' | 'bowling' | 'pause' | 'over';

interface Alley {
  phase: Phase;
  /** 0-based. */
  frame: number;
  /** When the phase ends: the first ball, the frame's time limit, the next frame. */
  until: number;
  /** The last ball has come to rest. */
  done: boolean;
  /** What is on the lanes, when it is not the plain ten pins. */
  lane?: Alleys;
}

type Lanes = World<Alley, Bowler>;

const isLast = (frame: number) => frame === FRAMES - 1;

/** Whether a frame has had all its balls. */
export function frameDone(balls: number[], last: boolean): boolean {
  if (!last) return balls[0] === PIN_COUNT || balls.length === 2;
  // A strike or a spare in the last frame earns its bonus balls there and then.
  return balls.length === 3 || (balls.length === 2 && balls[0]! + balls[1]! < PIN_COUNT);
}

/** Ten-pin scoring: a strike adds the next two balls, a spare the next one. Bonuses still to be bowled count as 0. */
export function scoreOf(frames: number[][]): number {
  const later = (from: number, n: number) => frames.slice(from).flat().slice(0, n).reduce((a, b) => a + b, 0);
  return frames.reduce((total, balls, i) => {
    const pins = balls.reduce((a, b) => a + b, 0);
    if (isLast(i) || pins < PIN_COUNT) return total + pins;
    return total + PIN_COUNT + later(i + 1, balls.length === 1 ? 2 : 1);
  }, 0);
}

const finished = ({ frame }: Alley, { frames }: Bowler) => frameDone(frames[frame] ?? [], isLast(frame));

/** Bowls gutter balls for whatever a lane has left of the frame. */
function forfeit({ frame }: Alley, { frames }: Bowler): void {
  const balls = frames[frame]!;
  while (!frameDone(balls, isLast(frame))) balls.push(0);
}

/**
 * Once every lane has finished the frame, the game moves on when the last ball has come to rest. A lane whose phone is
 * gone is not waited for: it may bowl while the others still do, and forfeits what it has left of the frame.
 */
function closeFrameIfDone({ map, bodies, away }: Lanes, t: number): void {
  if (map.phase !== 'bowling') return;
  const bowlers = Object.values(bodies);
  const gone = away.map((id) => bodies[id]!);
  if (!bowlers.every((b) => finished(map, b) || gone.includes(b))) return;
  for (const bowler of gone) forfeit(map, bowler);
  const settled = Math.max(t, ...bowlers.map((b) => b.readyAt));
  map.phase = isLast(map.frame) ? 'over' : 'pause';
  map.until = settled + (isLast(map.frame) ? 0 : PAUSE_MS);
}

function startFrame({ map, bodies }: Lanes, frame: number, t: number): void {
  Object.assign(map, { phase: 'bowling', frame, until: t + (isLast(frame) ? LAST_FRAME_MS : FRAME_MS) });
  for (const bowler of Object.values(bodies)) {
    bowler.frames[frame] = [];
    bowler.standing = ALL_PINS;
  }
}

export const boardwalkBowl = game({
  id: 'boardwalk-bowl',
  name: 'Boardwalk Bowl',
  blurb: 'Swing your phone or flick up to bowl. Five frames, most pins wins.',
  players: [1, 8],
})
  .levels(LEVELS)
  .world<Alley, Bowler>((level) => ({
    map: () => ({ phase: 'ready', frame: 0, until: 0, done: false, ...level }),
    spawn: () => ({ frames: [], standing: ALL_PINS, shot: null, readyAt: 0 }),
    leave(world, playerId, { t }) {
      delete world.bodies[playerId];
      if (Object.keys(world.bodies).length) closeFrameIfDone(world, t);
      else world.map.done = true;
    },
    physics: {
      stepMs: STEP_MS,
      step(world, t) {
        const { map, bodies } = world;
        // A phone can be gone for good at any time.
        if (!map.done && t < map.until) closeFrameIfDone(world, t);
        if (map.done || t < map.until) return;
        if (map.phase === 'over') map.done = true;
        else if (map.phase !== 'bowling') startFrame(world, map.phase === 'ready' ? 0 : map.frame + 1, t);
        else {
          for (const bowler of Object.values(bodies)) forfeit(map, bowler);
          closeFrameIfDone(world, t);
        }
      },
    },
  }))
  .round({
    readyMs: READY_MS,
    // Longer than five frames can take; the last ball ends the game.
    playMs: FRAMES * (LAST_FRAME_MS + 15_000),
    outroMs: FINAL_MS,
    score: ({ frames }) => scoreOf(frames),
    over: ({ map }) => map.done,
  })
  .control('bowl', fling('Hold, swing, let go!', 'Flick up to bowl!'), (bowler, { power, aim }, world, { t }) => {
    const { map } = world;
    // A throw sent while the last ball was still rolling is dropped: the phone only offers one once the lane is set.
    if (map.phase !== 'bowling' || finished(map, bowler) || t < bowler.readyAt) return;
    const balls = bowler.frames[map.frame]!;
    const before = bowler.standing;
    // In the last frame a cleared deck is set again, so a later ball can be a first ball too.
    const fresh = balls.length === 0 || bowler.shot?.after === 0;
    const { standing: after, ms } = roll({ power, aim }, before, false, { ...setupOf(map.lane, map.frame), from: t + RELEASE_MS });
    balls.push(pinsIn(before) - pinsIn(after));
    bowler.shot = { n: (bowler.shot?.n ?? 0) + 1, at: t, power, aim, before, after, fresh, ms };
    bowler.readyAt = t + RELEASE_MS + ms + SWEEP_MS;
    // A cleared deck is set again only for a bonus ball in the last frame: a lane with no ball left stays empty.
    bowler.standing = after === 0 && !finished(map, bowler) ? ALL_PINS : after;
    closeFrameIfDone(world, t);
  })
  .seats({ bowl: ['bowl'], watch: [] })
  .build({
    tv: ({ map: { phase, frame, until, lane }, bodies }, { startsAt }) => ({
      lane,
      startsAt,
      phase,
      frame,
      frames: FRAMES,
      until: startsAt + until,
      bowlers: Object.fromEntries(
        Object.entries(bodies).map(([id, { shot, readyAt, ...bowler }]): [string, Bowler] => [
          id,
          { ...bowler, shot: shot && { ...shot, at: startsAt + shot.at }, readyAt: startsAt + readyAt },
        ]),
      ),
    }),
    phone(bowler, { map }, { t }) {
      const waits = map.phase !== 'bowling' || finished(map, bowler) || t < bowler.readyAt;
      return waits ? { note: 'Watch the TV', seat: 'watch' } : { seat: 'bowl' };
    },
  });
