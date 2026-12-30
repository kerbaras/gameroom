import { z } from 'zod';
import { defineGame, type Ctx } from '@tapup/engine/game-sdk';
import { ALL_PINS, PIN_COUNT, pinsIn, roll } from './physics';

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

export interface Shot {
  /** Counts the bowler's balls, so a screen can tell a new one from the one it has drawn. */
  n: number;
  /** Server time of the throw. */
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

interface State {
  phase: Phase;
  /** 0-based. */
  frame: number;
  /** When the phase ends: the first ball, the frame's time limit, the next frame. */
  until: number;
  bowlers: Record<string, Bowler>;
}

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

const bowlingDone = (s: State) =>
  Object.values(s.bowlers).every((b) => frameDone(b.frames[s.frame] ?? [], isLast(s.frame)));

/** Once every lane has finished the frame, the game moves on when the last ball has come to rest. */
function closeFrameIfDone(s: State, ctx: Ctx): void {
  if (s.phase !== 'bowling' || !bowlingDone(s)) return;
  const settled = Math.max(ctx.now(), ...Object.values(s.bowlers).map((b) => b.readyAt));
  ctx.clearTimer('frame');
  s.phase = isLast(s.frame) ? 'over' : 'pause';
  s.until = ctx.setTimer('next', settled - ctx.now() + (isLast(s.frame) ? FINAL_MS : PAUSE_MS));
}

function startFrame(s: State, ctx: Ctx, frame: number): void {
  s.phase = 'bowling';
  s.frame = frame;
  s.until = ctx.setTimer('frame', isLast(frame) ? LAST_FRAME_MS : FRAME_MS);
  for (const bowler of Object.values(s.bowlers)) {
    bowler.frames[frame] = [];
    bowler.standing = ALL_PINS;
  }
}

const totals = (s: State) => Object.fromEntries(Object.entries(s.bowlers).map(([id, b]) => [id, scoreOf(b.frames)]));

export const boardwalkBowl = defineGame({
  id: 'boardwalk-bowl',
  name: 'Boardwalk Bowl',
  blurb: 'Swing your phone to bowl. Five frames, most pins wins.',
  minPlayers: 1,
  maxPlayers: 8,
  input: z.object({ power: z.number().min(0).max(1), aim: z.number().min(-1).max(1) }),

  init(ctx, players): State {
    return {
      phase: 'ready',
      frame: 0,
      until: ctx.setTimer('start', READY_MS),
      bowlers: Object.fromEntries(
        players.map((p) => [p.id, { frames: [], standing: ALL_PINS, shot: null, readyAt: 0 } satisfies Bowler]),
      ),
    };
  },

  onInput(s, ctx, playerId, input) {
    const bowler = s.bowlers[playerId];
    const balls = bowler?.frames[s.frame];
    if (s.phase !== 'bowling' || !bowler || !balls || frameDone(balls, isLast(s.frame))) return;
    // A throw sent while the last ball was still rolling is dropped: the phone only offers one once the lane is set.
    if (ctx.now() < bowler.readyAt) return;
    const before = bowler.standing;
    // In the last frame a cleared deck is set again, so a later ball can be a first ball too.
    const fresh = balls.length === 0 || bowler.shot?.after === 0;
    const { standing: after, ms } = roll(input, before);
    balls.push(pinsIn(before) - pinsIn(after));
    bowler.shot = { n: (bowler.shot?.n ?? 0) + 1, at: ctx.now(), power: input.power, aim: input.aim, before, after, fresh, ms };
    bowler.readyAt = ctx.now() + RELEASE_MS + ms + SWEEP_MS;
    // A cleared deck in the last frame is set again for the bonus ball.
    bowler.standing = after === 0 ? ALL_PINS : after;
    closeFrameIfDone(s, ctx);
  },

  onTimer(s, ctx, name) {
    if (name === 'start') return startFrame(s, ctx, 0);
    if (name === 'frame') {
      for (const bowler of Object.values(s.bowlers)) {
        const balls = bowler.frames[s.frame]!;
        while (!frameDone(balls, isLast(s.frame))) balls.push(0);
      }
      return closeFrameIfDone(s, ctx);
    }
    if (name !== 'next') return;
    if (isLast(s.frame)) return ctx.end(totals(s));
    startFrame(s, ctx, s.frame + 1);
  },

  onLeave(s, ctx, playerId) {
    delete s.bowlers[playerId];
    if (Object.keys(s.bowlers).length === 0) return ctx.end({});
    closeFrameIfDone(s, ctx);
  },

  tvView: (s) => ({ phase: s.phase, frame: s.frame, frames: FRAMES, until: s.until, bowlers: s.bowlers }),
  padView: (s, playerId) => {
    const scores = totals(s);
    const mine = scores[playerId] ?? 0;
    return {
      phase: s.phase,
      frame: s.frame,
      frames: FRAMES,
      until: s.until,
      bowler: s.bowlers[playerId] ?? null,
      score: mine,
      /** 1-based; equal scores share a place. */
      place: 1 + Object.values(scores).filter((score) => score > mine).length,
    };
  },
});
