import type { Action } from '@tapup/engine/avatar';
import type { Dir, Move } from './logic';

export const TRAVEL_MS: Record<Move['kind'], number> = { none: 0, hop: 230, leap: 330, shoved: 260, teeter: 380 };

export interface Point {
  x: number;
  y: number;
}

/** A skater as the TV last drew them: the move under way and where it set off from. */
export interface Shown {
  n: number;
  kind: Move['kind'];
  dir: Dir;
  from: Point;
  /** The tile they were last heading for or standing on. */
  to: Point;
  since: number;
  fellAt: number;
  stompAt: number;
  landed: boolean;
}

/** A skater standing on their tile, as a round starts or they first appear. */
export function standing(move: Move, at: Point, now: number, fellAt = 0, stompAt = 0): Shown {
  return { n: move.n, kind: 'none', dir: 'down', from: at, to: at, since: now, fellAt, stompAt, landed: true };
}

/** Where a skater is on the way to their tile, and how far along, 0 to 1. */
export function whereIs(s: Shown, now: number): Point & { done: number } {
  const ms = TRAVEL_MS[s.kind];
  const done = ms ? Math.min(1, (now - s.since) / ms) : 1;
  const ease = 1 - (1 - done) ** 2;
  return { x: s.from.x + (s.to.x - s.from.x) * ease, y: s.from.y + (s.to.y - s.from.y) * ease, done };
}

/** Starts the server's newest move towards `to`, from wherever the last one had got to. */
export function setOff(s: Shown, move: Move, to: Point, now: number): void {
  const { x, y } = whereIs(s, now);
  Object.assign(s, { n: move.n, kind: move.kind, dir: move.dir, from: { x, y }, to, since: now, landed: false });
}

/** What a skater on the ice is doing, as the clip to play. */
export function clipFor(k: {
  waiting: boolean;
  over: boolean;
  /** Fell in, though still on the way to the water. */
  fell: boolean;
  stomping: boolean;
  doomed: boolean;
  moving: boolean;
  kind: Move['kind'];
  dir: Dir;
  shaky: boolean;
}): Action {
  if (k.waiting) return 'ready';
  if (k.over && !k.fell) return 'win';
  if (k.stomping) return 'jump';
  if (k.doomed) return 'fall';
  if (k.moving && k.kind === 'shoved') return 'hit';
  if (k.moving && k.kind === 'teeter') return 'fall';
  if (k.moving) return k.dir === 'left' ? 'hopLeft' : k.dir === 'right' ? 'hopRight' : 'jump';
  return k.shaky ? 'shake' : 'idle';
}
