import type { CSSProperties } from 'react';
import { useClipFrame } from '@tapup/engine/client/pixel-art';

/** `art/churn.png`: the kit's barrel with butter rising out of it, one frame for each step from cream to full. */
const FULL = 16;

/** A barrel churn, with `butter` from 0 (cream) to 1 (heaped full). Its CSS box is the frame's, 36 by 56. */
export function Churn({ butter }: { butter: number }) {
  const step = Math.round(Math.min(1, Math.max(0, butter)) * FULL);
  return <span className="bc__churn" style={{ '--step': step } as CSSProperties} data-step={step} />;
}

/** `art/life.png`: a row for each animal, in cells of 72 by 72 that stand on (36, 60), with how long each frame is held. */
const clip = (...ms: number[]) => ({ loop: true, frames: ms.map((one) => ({ ms: one })) });
const ANIMALS = {
  chick: { row: 0, clip: clip(450, 260, 320, 180, 490, 95, 250, 410, 270, 160) },
  tabby: { row: 1, clip: clip(450, 115, 520, 170, 145, 550, 150) },
  bluebird: { row: 2, clip: clip(72, 72, 72, 72, 72, 72) },
};

/** One of the farm's animals, going about its day. */
export function Animal({ name, className }: { name: keyof typeof ANIMALS; className: string }) {
  const { row, clip } = ANIMALS[name];
  const frame = useClipFrame(clip, true);
  return <span className={`bc__animal ${className}`} style={{ '--row': row, '--frame': frame } as CSSProperties} />;
}
