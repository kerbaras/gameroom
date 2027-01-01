import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

/**
 * The gesture kit: what a phone uses instead of buttons. A control renders one `GestureSurface`
 * and reads motion with `useShake` / `useTilt`. Motion is optional on every phone, so a game must
 * stay playable with touch alone.
 */

export type SwipeDir = 'left' | 'right' | 'up' | 'down';

/** When and where a finger landed. `at` is on the `performance.now()` clock. */
export interface Press {
  at: number;
  /** 0..1 across and down the surface. */
  x: number;
  y: number;
}

const SWIPE_MIN_PX = 28;
/**
 * A swipe travels at least this many times further along its direction than across it: up to 38 degrees
 * off straight, which is how a thumb swipes when its owner is watching the TV.
 */
const SWIPE_AXIS_RATIO = 1.25;
/** Travel past which a `carefulTap` is taken for a swipe that fell short. */
const CAREFUL_TAP_PX = 10;
const HOLD_MS = 450;
const KEY_DIRS: Record<string, SwipeDir> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

/** The direction of a stroke that moved (dx, dy) px, or null while it is too short or too diagonal to tell. */
export function swipeDir(dx: number, dy: number): SwipeDir | null {
  const across = Math.abs(dx);
  const down = Math.abs(dy);
  if (Math.max(across, down) < SWIPE_MIN_PX) return null;
  if (across >= down * SWIPE_AXIS_RATIO) return dx > 0 ? 'right' : 'left';
  if (down >= across * SWIPE_AXIS_RATIO) return dy > 0 ? 'down' : 'up';
  return null;
}

/**
 * Tells the strokes of one touch that began at (x, y) apart: fed each place the finger moves to, it answers true when
 * that completes a stroke. A stroke is a swipe's length in a straight line, diagonal included, and the next one begins
 * where the finger turns back, so rubbing the screen without lifting counts once each way.
 */
export function strokesOf(x: number, y: number): (x: number, y: number) => boolean {
  let from = { x, y };
  // The furthest the stroke being made has got from where it began.
  let far = { x, y, reach: 0 };
  let counted = false;
  return (x, y) => {
    const reach = Math.hypot(x - from.x, y - from.y);
    if (reach > far.reach) {
      far = { x, y, reach };
      if (counted || reach < SWIPE_MIN_PX) return false;
    } else {
      // Coming back: a new stroke once it is a swipe's length from the turn, wherever the touch began.
      if (Math.hypot(x - far.x, y - far.y) < SWIPE_MIN_PX) return false;
      from = far;
      far = { x, y, reach: Math.hypot(x - from.x, y - from.y) };
    }
    counted = true;
    return true;
  };
}

/** One finger on the surface, from where and when it landed. Only the first one down has a `hold` to become. */
interface Touch {
  x: number;
  y: number;
  moved: boolean;
  /** It has swiped or become a hold, so it is no tap and swipes no more. */
  done: boolean;
  stroke: (x: number, y: number) => boolean;
  hold?: number;
}

/** Where a pointer is on `surface`, 0..1 across and down it. */
function placeOn(surface: Element, at: { clientX: number; clientY: number }): { x: number; y: number } {
  const box = surface.getBoundingClientRect();
  return {
    x: box.width ? (at.clientX - box.left) / box.width : 0,
    y: box.height ? (at.clientY - box.top) / box.height : 0,
  };
}

/** When the finger or key moved, on `performance.now()`'s clock, which is earlier than when a busy phone handles it. */
const madeAt = (e: { timeStamp: number }) => {
  const now = performance.now();
  return e.timeStamp > 0 && e.timeStamp <= now ? e.timeStamp : now;
};

export interface GestureSurfaceProps {
  /** The finger touched down. Fires at once: use it where speed counts (mashing, reaction time). */
  onPress?: (press: Press) => void;
  /** The last finger lifted, at `at` on `performance.now()`'s clock, however long it stayed. With `onPress`, a hold with no wait. */
  onRelease?: (at: number) => void;
  /**
   * A finger lifted while others stay down: `press` is the latest one still down, which now speaks for the hold.
   * Its `x` and `y` are where that finger is now, which is not where it landed if it has slid since. The other lifted at `at`.
   */
  onHandover?: (press: Press, at: number) => void;
  /** The finger that speaks for the hold, the latest one down, moved: `press` is where it is now. */
  onSlide?: (press: Press) => void;
  /** A touch that lifted without moving, however long it stayed, unless it became a hold. */
  onTap?: () => void;
  /** For a tap that cannot be taken back: a swipe too short to count is not one either. */
  carefulTap?: boolean;
  /** A finger moved far enough in one direction; fires once per touch of each finger. A diagonal stroke is no swipe. */
  onSwipe?: (dir: SwipeDir) => void;
  /** The arrow key that made a swipe came back up. */
  onArrowUp?: (dir: SwipeDir, at: number) => void;
  /** A finger travelled a swipe's length in any direction, diagonal included; fires again each time it turns back and does so again. */
  onStroke?: () => void;
  /** The first finger down stayed there without moving. */
  onHoldStart?: () => void;
  onHoldEnd?: () => void;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  'data-testid'?: string;
  'data-state'?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
  children?: ReactNode;
}

/** A touch area that turns fingers into taps, swipes and holds. Arrow keys, Enter and Space do the same on a keyboard. */
export function GestureSurface(props: GestureSurfaceProps) {
  const latest = useRef(props);
  latest.current = props;
  const touches = useRef(new Map<number, Touch>());
  const fingers = useRef(new Map<number, Press>());
  const keys = useRef(new Set<string>());
  const [held, setHeld] = useState(false);

  const endHold = () => {
    setHeld((was) => {
      if (was) latest.current.onHoldEnd?.();
      return false;
    });
  };
  const forget = (id: number) => {
    const touch = touches.current.get(id);
    if (!touch?.hold) return;
    clearTimeout(touch.hold);
    endHold();
  };
  const lift = (id: number, at: number) => {
    forget(id);
    touches.current.delete(id);
    if (!fingers.current.delete(id)) return;
    const still = [...fingers.current.values()].pop();
    if (still) latest.current.onHandover?.(still, at);
    else latest.current.onRelease?.(at);
  };
  const release = () => {
    touches.current.forEach((_, id) => forget(id));
    touches.current.clear();
    if (!fingers.current.size) return;
    fingers.current.clear();
    latest.current.onRelease?.(performance.now());
  };
  const keyUp = (key: string, at: number) => {
    keys.current.delete(key);
    if (props.disabled) return;
    const dir = KEY_DIRS[key];
    if (dir) props.onArrowUp?.(dir, at);
    else if (key === 'Enter' || key === ' ') props.onRelease?.(at);
  };
  useEffect(() => {
    // A page that is hidden or loses the focus may never be told that its fingers lifted.
    const hide = () => {
      if (document.hidden) release();
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', release);
    window.addEventListener('blur', release);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', release);
      window.removeEventListener('blur', release);
      release();
    };
  }, []);
  useEffect(() => {
    if (props.disabled) release();
  }, [props.disabled]);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-disabled={props.disabled || undefined}
      aria-label={props['aria-label']}
      aria-describedby={props['aria-describedby']}
      className={`gesture${held ? ' gesture--held' : ''}${props.className ? ` ${props.className}` : ''}`}
      style={props.style}
      data-testid={props['data-testid'] ?? 'gesture'}
      data-state={props['data-state']}
      onPointerDown={(e) => {
        if (props.disabled) return;
        const at = madeAt(e);
        const press = { at, ...placeOn(e.currentTarget, e) };
        fingers.current.set(e.pointerId, press);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // a pointer that cannot be captured still taps and swipes while it stays on the surface
        }
        props.onPress?.(press);
        // Every finger presses, taps, swipes and strokes for itself; only the first one down can become a hold.
        const touch: Touch = { x: e.clientX, y: e.clientY, moved: false, done: false, stroke: strokesOf(e.clientX, e.clientY) };
        if (!touches.current.size) {
          touch.hold = window.setTimeout(() => {
            if (touch.done || touch.moved || !latest.current.onHoldStart) return;
            touch.done = true;
            setHeld(true);
            latest.current.onHoldStart();
          }, HOLD_MS);
        }
        touches.current.set(e.pointerId, touch);
      }}
      onPointerMove={(e) => {
        const finger = fingers.current.get(e.pointerId);
        // Kept in place, so the order the fingers came down in still tells which one is the latest.
        if (finger) {
          const now = { at: finger.at, ...placeOn(e.currentTarget, e) };
          fingers.current.set(e.pointerId, now);
          if ([...fingers.current.keys()].pop() === e.pointerId) latest.current.onSlide?.(now);
        }
        const t = touches.current.get(e.pointerId);
        if (!t) return;
        // A stroke is measured in a straight line, so a diagonal one counts as soon as a straight one of its length would.
        if (t.stroke(e.clientX, e.clientY)) props.onStroke?.();
        if (t.done) return;
        const dx = e.clientX - t.x;
        const dy = e.clientY - t.y;
        if (props.carefulTap && Math.hypot(dx, dy) >= CAREFUL_TAP_PX) t.moved = true;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_MIN_PX) return;
        // A finger that has travelled is neither tapping nor holding, whether or not its direction is clear yet.
        t.moved = true;
        clearTimeout(t.hold);
        const dir = swipeDir(dx, dy);
        if (!dir) return;
        t.done = true;
        props.onSwipe?.(dir);
      }}
      onPointerUp={(e) => {
        const t = touches.current.get(e.pointerId);
        const tapped = !!t && !t.done && !t.moved;
        lift(e.pointerId, madeAt(e));
        if (tapped) props.onTap?.();
      }}
      onPointerCancel={(e) => lift(e.pointerId, madeAt(e))}
      onClick={(e) => {
        // A screen reader activates the surface with a click that no pointer made; a finger's click is already a tap.
        if (props.disabled || e.detail !== 0) return;
        const at = madeAt(e);
        props.onPress?.({ at, x: 0.5, y: 0.5 });
        props.onTap?.();
        props.onRelease?.(at);
      }}
      onKeyDown={(e) => {
        if (props.disabled || e.repeat) return;
        const dir = KEY_DIRS[e.key];
        if (dir) {
          props.onStroke?.();
          props.onSwipe?.(dir);
        } else if (e.key === 'Enter' || e.key === ' ') {
          props.onPress?.({ at: madeAt(e), x: 0.5, y: 0.5 });
          props.onTap?.();
        } else return;
        keys.current.add(e.key);
        e.preventDefault();
      }}
      onKeyUp={(e) => keyUp(e.key, madeAt(e))}
      // Once the focus has moved on, the key comes up somewhere else.
      onBlur={(e) => keys.current.forEach((key) => keyUp(key, madeAt(e)))}
    >
      {props.children}
    </div>
  );
}

// ---------- Motion: tilt and shake ----------

export type MotionAccess = 'unknown' | 'granted' | 'denied' | 'unsupported';

type Askable = { requestPermission?: () => Promise<'granted' | 'denied'> };

let access: MotionAccess =
  typeof window === 'undefined' || typeof DeviceMotionEvent === 'undefined'
    ? 'unsupported'
    : typeof (DeviceMotionEvent as Askable).requestPermission === 'function'
      ? 'unknown'
      : 'granted';
const watchers = new Set<(access: MotionAccess) => void>();
const settle = (answer: MotionAccess) => {
  access = answer;
  watchers.forEach((watch) => watch(access));
};
let recalled = false;

/**
 * A reloaded page starts without the access its phone gave before. An iPhone that has answered gives the same answer
 * again without a tap, so it is asked at once; one that has not refuses to be asked outside a tap, and the next tap asks.
 */
function recallMotion(): void {
  if (access !== 'unknown' || recalled) return;
  recalled = true;
  (DeviceMotionEvent as Askable).requestPermission!().then(
    // Only a yes is taken from an answer no tap asked for: anything else leaves the next tap to ask.
    (answer) => access === 'unknown' && answer === 'granted' && settle('granted'),
    () => {},
  );
}

/**
 * Asks for motion access where the phone needs asking (iPhone). Must run inside a tap handler.
 * The shell calls it once on the Join tap, so games never have to.
 */
export async function requestMotion(): Promise<MotionAccess> {
  if (access !== 'unknown') return access;
  let answer: MotionAccess;
  try {
    answer = (await (DeviceMotionEvent as Askable).requestPermission!()) === 'granted' ? 'granted' : 'denied';
  } catch {
    answer = 'denied';
  }
  settle(answer);
  return access;
}

/** Whether tilt and shake will arrive. Offer the motion control only while this is 'granted'. */
export function useMotionAccess(): MotionAccess {
  const [value, setValue] = useState(access);
  useEffect(() => {
    watchers.add(setValue);
    setValue(access);
    recallMotion();
    return () => void watchers.delete(setValue);
  }, []);
  return value;
}

export const SHAKE_MIN = 9; // m/s² of change across `SHAKE_SPAN_MS`
// Just under a tenth of a second, which sensors reading 10, 20, 50, 60 and 100 times a second all land on.
const SHAKE_GAP_MS = 95;
/** A jolt is the change across this long, whatever the sensor's rate: phones read from 10 to 100 times a second. */
const SHAKE_SPAN_MS = 100;

type MotionSource = Pick<Window, 'addEventListener' | 'removeEventListener'>;

/**
 * Calls `onShake` for each jolt `source` feels, a few times per second at most. `force` is how hard the jolt was, in
 * m/s² of change from the reading nearest to `SHAKE_SPAN_MS` earlier: `SHAKE_MIN` for the gentlest one counted.
 * Returns the function that stops it.
 */
export function watchShake(onShake: (force: number) => void, source: MotionSource = window): () => void {
  let past: { x: number; y: number; z: number; at: number }[] = [];
  let lastAt = 0;
  let peak = 0;
  const onMotion = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x === null || a.y === null || a.z === null) return;
    const now = { x: a.x, y: a.y, z: a.z, at: e.timeStamp };
    const off = (reading: { at: number }) => Math.abs(now.at - reading.at - SHAKE_SPAN_MS);
    const then = past.reduce<(typeof past)[number] | null>((best, reading) => (best && off(best) < off(reading) ? best : reading), null);
    // The one before this is always kept: a slow sensor has no other to compare with.
    past = [...past.filter((reading, i) => now.at - reading.at <= SHAKE_SPAN_MS * 2 && i < past.length - 1), ...past.slice(-1), now];
    // The hardest it has been since the last jolt counted: readings that come faster than jolts are counted are not lost.
    peak = Math.max(peak, then ? Math.hypot(now.x - then.x, now.y - then.y, now.z - then.z) : 0);
    if (now.at - lastAt < SHAKE_GAP_MS) return;
    if (peak >= SHAKE_MIN) {
      lastAt = now.at;
      onShake(peak);
    }
    peak = 0;
  };
  source.addEventListener('devicemotion', onMotion);
  return () => source.removeEventListener('devicemotion', onMotion);
}

/** Calls `onShake` for each jolt of the phone, as `watchShake` does, while motion is allowed and `enabled`. */
export function useShake(onShake: (force: number) => void, enabled = true): void {
  const cb = useRef(onShake);
  cb.current = onShake;
  const granted = useMotionAccess() === 'granted';
  useEffect(() => {
    if (!enabled || !granted) return;
    return watchShake((force) => cb.current(force));
  }, [enabled, granted]);
}

const TILT_FULL_DEG = 35;
// Adding 0 turns the -0 of a flipped axis at rest into 0.
const clamp = (v: number) => Math.max(-1, Math.min(1, v)) + 0;

type Tilt = { x: number; y: number };

/** Degrees the browser has turned the page from the phone's upright pose: 0, 90, 180 or 270. */
function screenAngle(): number {
  const angle =
    (typeof screen === 'undefined' ? undefined : screen.orientation?.angle) ??
    // iPhones before 16.4 have no screen.orientation.
    (typeof window === 'undefined' ? undefined : (window as { orientation?: number }).orientation) ??
    0;
  return (((Math.round(angle / 90) * 90) % 360) + 360) % 360;
}

/**
 * The sensors measure against the phone's own edges, the player steers against the picture: turns
 * `beta` (top edge raised) and `gamma` (right edge dropped) into degrees of lean as seen on a
 * page turned by `angle`.
 */
function leanOnScreen(beta: number, gamma: number, angle: number): Tilt {
  if (angle === 90) return { x: beta, y: -gamma };
  if (angle === 180) return { x: -gamma, y: -beta };
  if (angle === 270) return { x: -beta, y: gamma };
  return { x: gamma, y: beta };
}

/**
 * Reports each reading of `source` as a lean from -1 to 1: `x` left to right, `y` away to toward
 * the player, both as the player sees the screen however the phone is turned. `y` is measured
 * from how the phone was first held, and again from the new pose after each turn of the screen.
 * Returns the function that stops it.
 */
export function watchTilt(onTilt: (tilt: Tilt) => void, source: MotionSource = window): () => void {
  let rest: { angle: number; y: number } | null = null;
  const onOrientation = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return;
    const angle = screenAngle();
    const lean = leanOnScreen(e.beta, e.gamma, angle);
    if (rest?.angle !== angle) rest = { angle, y: lean.y };
    onTilt({ x: clamp(lean.x / TILT_FULL_DEG), y: clamp((lean.y - rest.y) / TILT_FULL_DEG) });
  };
  source.addEventListener('deviceorientation', onOrientation);
  return () => source.removeEventListener('deviceorientation', onOrientation);
}

/**
 * Calls `onTilt` with how far the phone leans, each from -1 to 1: `x` left to right, `y` away to
 * toward the player, as the player sees the screen in portrait and in either landscape. `y` is
 * measured from how the phone was held when the hook started.
 */
export function useTilt(onTilt: (tilt: Tilt) => void, enabled = true): void {
  const cb = useRef(onTilt);
  cb.current = onTilt;
  const granted = useMotionAccess() === 'granted';
  useEffect(() => {
    if (!enabled || !granted) return;
    return watchTilt((tilt) => cb.current(tilt));
  }, [enabled, granted]);
}
