import { X } from '@tapup/engine/avatar';
import type { Mark } from './logic';

/** Where a flyer's middle sits in the avatar cell. */
export const MIDDLE = [X, 42] as const;
/** Half a flyer's height, in course heights: gates are drawn this much wider than they score. */
const FLYER_HALF = 0.035;

/** The stage rows where a gate's upper rock ends and its lower rock begins. `toY` turns a height into a stage row. */
export function tips(mark: Mark, toY: (y: number) => number): { upper: number; lower: number } {
  return { upper: toY(mark.y + mark.half + FLYER_HALF), lower: toY(mark.y - mark.half - FLYER_HALF) };
}
