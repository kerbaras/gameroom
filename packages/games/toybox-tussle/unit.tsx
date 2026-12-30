import type { CSSProperties } from 'react';
import { useClipFrame } from '@tapup/engine/client/pixel-art';
import { TOYS } from './logic';
import sheet from './art/units.png';

/**
 * The toys are Life units from the Sunset Club kit. `art/units.png` holds one row per toy, weakest first, and in each
 * row the frames of the clips below, one 72 px cell each, feet at (36, 60). The timings are the kit's.
 */
const CLIPS = {
  idle: { start: 0, loop: true, ms: [450, 260, 320, 180, 490, 95, 250, 410, 270, 160] },
  jump: { start: 10, loop: false, ms: [92, 64, 85, 130, 90, 74, 86, 79, 94] },
  punch: { start: 19, loop: false, ms: [82, 49, 45, 83, 63, 78, 104] },
  hit: { start: 26, loop: false, ms: [49, 81, 100, 82, 99, 91] },
  down: { start: 32, loop: false, ms: [60, 93, 100, 75, 300] },
  win: { start: 37, loop: true, ms: [130, 81, 165, 121, 98, 102, 156, 590, 140] },
  lose: { start: 46, loop: false, ms: [310, 140, 160, 120, 410] },
} as const;
const COLUMNS = 51;
const TIMINGS = Object.fromEntries(
  Object.entries(CLIPS).map(([name, { loop, ms }]) => [name, { loop, frames: ms.map((one) => ({ ms: one })) }]),
) as Record<keyof typeof CLIPS, { loop: boolean; frames: { ms: number }[] }>;

export type UnitClip = keyof typeof CLIPS;

/**
 * A toy, as a square whose width comes from CSS. With `play` it acts out `clip` (a one-shot stops on its last frame
 * and calls `onEnd`); without it the toy stands still.
 */
export function Unit({
  toy,
  clip = 'idle',
  play = false,
  onEnd,
  label,
  className,
}: {
  /** Strength, 1 to 6. */
  toy: number;
  clip?: UnitClip;
  play?: boolean;
  onEnd?: () => void;
  /** Read out; leave it off for decoration. */
  label?: boolean;
  className?: string;
}) {
  const { start, ms } = CLIPS[clip];
  // The frame counter restarts a render after the clip changes, so it may still point past a shorter clip's end.
  const frame = Math.min(useClipFrame(TIMINGS[clip], play, undefined, onEnd), ms.length - 1);
  const style: CSSProperties = {
    backgroundImage: `url(${sheet})`,
    backgroundSize: `${COLUMNS * 100}% ${TOYS.length * 100}%`,
    backgroundPosition: `${((start + frame) / (COLUMNS - 1)) * 100}% ${((toy - 1) / (TOYS.length - 1)) * 100}%`,
  };
  return (
    <span
      className={className ? `tt-unit ${className}` : 'tt-unit'}
      style={style}
      role={label ? 'img' : undefined}
      aria-label={label ? TOYS[toy - 1]!.name : undefined}
      aria-hidden={label ? undefined : true}
      data-clip={clip}
    />
  );
}
