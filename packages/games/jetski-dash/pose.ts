import { clips, frameAt, type Action } from '@tapup/engine/avatar';
import { SPIN_MS, type Rider } from './logic';
import type { View } from './sprites';

/** The four views a hit jetski turns through, ending the way it rides. */
const SPIN: View[] = ['right', 'front', 'left', 'back'];

/** Who crossed the line and what everyone scored, once the race is called. */
interface Called {
  final: Record<string, number>;
  id: string;
  runMs: number;
}

/**
 * How a rider and their jetski are posed at race time `raced`: riding seen from behind, turning through `SPIN` while hit, and
 * turned to the screen once over the line. `now` only keeps the loops going.
 */
export function riderPose(f: Rider, raced: number, now: number, called: Called | null): { turn: View; action: Action; pose: number } {
  const spin = raced < f.spinUntil;
  const done = called !== null && f.d >= called.runMs;
  const turn = spin ? SPIN[Math.min(3, Math.floor((1 - (f.spinUntil - raced) / SPIN_MS) * 4))]! : done ? 'front' : 'back';
  const action: Action = done ? 'win' : spin ? 'hit' : 'walkBack';
  const pose = action === 'walkBack' ? Math.floor(now / 212) % 2 : frameAt(clips[action], now);
  return { turn, action, pose };
}
