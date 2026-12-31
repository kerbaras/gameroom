import type { CSSProperties } from 'react';
import { useClipFrame } from '@tapup/engine/client/pixel-art';
import { FACES, TWIN, TWINS } from './logic';
import sheet from './art/faces.png';
import twins from './art/twins.png';

/**
 * The card faces are Life creatures from the Sunset Club kit. `art/faces.png` holds one row per face, in the order of
 * `FACES`, and in each row the frames of the clips below, one 60 px cell each. The timings are the kit's.
 * `art/twins.png` holds the first `TWINS` of them again in the opposite colours.
 */
const CLIPS = {
  idle: { start: 0, loop: true, ms: [450, 260, 320, 180, 490, 95, 250, 410, 270, 160] },
  cheer: { start: 10, loop: true, ms: [180, 120, 95, 180, 96, 91, 140, 230] },
  refuse: { start: 18, loop: false, ms: [95, 100, 100, 100, 100, 180] },
} as const;
const COLUMNS = 24;
const TIMINGS = Object.fromEntries(
  Object.entries(CLIPS).map(([name, { loop, ms }]) => [name, { loop, frames: ms.map((one) => ({ ms: one })) }]),
) as Record<FaceClip, { loop: boolean; frames: { ms: number }[] }>;

export type FaceClip = keyof typeof CLIPS;

/** A card's creature, as a square whose width comes from CSS. With `play` it acts out `clip`; without it, it stands still. */
export function Face({ face, clip = 'idle', play = false }: { face: string; clip?: FaceClip; play?: boolean }) {
  const { start, ms } = CLIPS[clip];
  // The frame counter restarts a render after the clip changes, so it may still point past a shorter clip's end.
  const frame = Math.min(useClipFrame(TIMINGS[clip], play), ms.length - 1);
  const twin = face.endsWith(TWIN);
  const row = FACES.indexOf((twin ? face.slice(0, -TWIN.length) : face) as (typeof FACES)[number]);
  const rows = twin ? TWINS : FACES.length;
  const style: CSSProperties = {
    backgroundImage: `url(${twin ? twins : sheet})`,
    backgroundSize: `${COLUMNS * 100}% ${rows * 100}%`,
    backgroundPosition: `${((start + frame) / (COLUMNS - 1)) * 100}% ${(row / (rows - 1)) * 100}%`,
  };
  return <span className="mm-card__sprite" style={style} role="img" aria-label={face} data-face={face} data-clip={clip} />;
}
