import { MAX_POWER, MIN_POWER } from './logic';

export type Aim = { angle: number; power: number };

/** A drag shorter than this is no aim yet, so a resting or tapping thumb throws nothing. */
export const DEAD_PX = 24;
/** Full power is a drag this far across the phone, as a share of its width. */
export const FULL_DRAG = 0.5;

/** The aim a drag of (dx, dy) px, y up, reads as: it points the way the finger went and its length is the power. */
export function readDrag(dx: number, dy: number, full: number): Aim | null {
  const length = Math.hypot(dx, dy);
  if (length < DEAD_PX) return null;
  return {
    angle: Math.round((Math.atan2(Math.max(0, dy), dx) * 180) / Math.PI),
    power: Math.min(MAX_POWER, Math.max(MIN_POWER, Math.round((length / full) * MAX_POWER))),
  };
}
