import { duration } from './motion';
import type { Point } from './pixel';

/**
 * Points on the character that things attach to, in cell pixels, given by `character(...).sockets` for each frame:
 * a one-handed prop goes on `pawB`, a two-handed one on `grip`, wings behind `chest`, dust under `footA` and `footB`.
 */
export const sockets = ['pawA', 'pawB', 'grip', 'footA', 'footB', 'chest', 'head', 'crown', 'mouth'] as const;
export type Socket = (typeof sockets)[number];
export type Sockets = Record<Socket, Point>;

/**
 * The events of the frames a clip enters from `from` up to, not including, `to` (ms on the clip's own clock), in order.
 * For a game that drives animation from its own clock: call it with the last and the current time each tick, and
 * a step, a landing or a punch connecting is reported exactly once however long the tick was.
 */
export function eventsBetween(clip: { loop: boolean; frames: { ms: number; event?: string }[] }, from: number, to: number): string[] {
  const total = duration(clip);
  const found: string[] = [];
  if (total <= 0) return found;
  const lastPass = clip.loop ? Math.floor(to / total) : 0;
  for (let pass = clip.loop ? Math.max(0, Math.floor(from / total)) : 0; pass <= lastPass; pass++) {
    let at = pass * total;
    for (const frame of clip.frames) {
      if (frame.event && at >= from && at < to) found.push(frame.event);
      at += frame.ms;
    }
  }
  return found;
}
