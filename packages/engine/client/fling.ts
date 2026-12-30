import type { Fling } from '../controls';

/**
 * Reading a throw off the phone. The player holds a thumb on the screen, swings the phone like a
 * bowling ball and lifts the thumb to let go: the gyroscope's turn rate at the release is how hard the
 * throw is, and how far the phone turned sideways during the swing is its direction. A phone without
 * motion access flicks a finger up the screen instead.
 */

/** One `devicemotion` reading. Turn rates are in degrees per second about the phone's own axes. */
export interface Motion {
  /** ms, on any clock that `release` shares. */
  t: number;
  /** About the screen's left-to-right axis: the swing itself. */
  pitch: number;
  /** About the screen's bottom-to-top axis: the wrist rolling over. Positive rolls to the right. */
  roll: number;
  /** About the axis out of the screen: the phone turning like a compass needle. Positive turns left. */
  yaw: number;
}

/** Only the end of the swing counts: the arm is at its fastest as it lets go. */
const SWING_WINDOW_MS = 350;
/** Slower than this is a phone being held, not swung. */
export const SWING_MIN_DPS = 140;
/** A full-blooded swing. */
const SWING_MAX_DPS = 620;
/** Turning the phone this far sideways during the swing is as far to the side as a throw goes. */
const SWING_FULL_TURN_DEG = 28;

const unit = (v: number) => Math.max(0, Math.min(1, v));

/** The throw in a swing that ended at `release`, or null when the phone was not really swung. */
export function readSwing(samples: readonly Motion[], release: number): Fling | null {
  const swing = samples.filter((m) => m.t > release - SWING_WINDOW_MS && m.t <= release);
  if (swing.length < 2) return null;
  const fastest = Math.max(...swing.map((m) => Math.hypot(m.pitch, m.roll, m.yaw)));
  if (fastest < SWING_MIN_DPS) return null;
  let turned = 0;
  for (let i = 1; i < swing.length; i++) {
    const dt = (swing[i]!.t - swing[i - 1]!.t) / 1000;
    turned += (swing[i]!.roll - swing[i]!.yaw) * dt;
  }
  return {
    power: unit((fastest - SWING_MIN_DPS) / (SWING_MAX_DPS - SWING_MIN_DPS)),
    aim: Math.max(-1, Math.min(1, turned / SWING_FULL_TURN_DEG)),
  };
}

/** A finger's position on the screen, in px, at `t` ms. */
export interface Touch {
  t: number;
  x: number;
  y: number;
}

const FLICK_WINDOW_MS = 140;
const FLICK_MIN_PX = 28;
/** Flick speeds, in screen heights per second, for the gentlest and the hardest throw. */
const FLICK_SLOW = 0.5;
const FLICK_FAST = 3.6;
/** A flick this far off straight up is as far to the side as a throw goes. */
const FLICK_FULL_SLANT = 0.6;

/** The throw in a finger's path that ended with a flick up the screen, or null when it did not. */
export function readFlick(path: readonly Touch[], screenHeight: number): Fling | null {
  const first = path[0];
  const last = path[path.length - 1];
  if (!first || !last || first.y - last.y < FLICK_MIN_PX || screenHeight <= 0) return null;
  // Speed is measured over the last moments of the stroke: a slow drag that ends in a snap is a hard throw.
  const from = path.find((p) => p.t >= last.t - FLICK_WINDOW_MS) ?? first;
  const start = from === last ? first : from;
  const seconds = Math.max(0.016, (last.t - start.t) / 1000);
  const speed = Math.hypot(last.x - start.x, last.y - start.y) / screenHeight / seconds;
  const slant = Math.atan2(last.x - first.x, first.y - last.y);
  return {
    power: unit((speed - FLICK_SLOW) / (FLICK_FAST - FLICK_SLOW)),
    aim: Math.max(-1, Math.min(1, slant / FLICK_FULL_SLANT)),
  };
}
