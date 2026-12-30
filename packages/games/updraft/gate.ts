import { X } from '@tapup/engine/avatar';
import type { Mark } from './logic';

/** Where a flyer's middle sits in the avatar cell. */
export const MIDDLE = [X, 42] as const;
/** Stage rows from a flyer's middle up to the tip of the tallest ears or hat, and down to the lowest feet. */
const HEAD = 32;
const FEET = 17;

/**
 * The stage rows where a gate's upper rock ends and its lower rock begins: a flyer's own height outside the opening its
 * middle has to pass through, so one that scores is seen to miss the rock. `toY` turns a height into a stage row.
 */
export function tips(mark: Mark, toY: (y: number) => number): { upper: number; lower: number } {
  return { upper: toY(mark.y + mark.half) - HEAD, lower: toY(mark.y - mark.half) + FEET + 1 };
}
