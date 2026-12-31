import { useEffect, useRef, useState } from 'react';
import { readFlick, readSwing, type Motion, type Touch } from './client/fling';
import { GestureSurface, useMotionAccess } from './client/gestures';
import { CueSprite } from './client/sprites';
import type { Fling, SwipeDir } from './controls';

/** A keyboard has no speed to read: an arrow key throws firmly, straight or to one side. */
const KEY_FLINGS: Partial<Record<SwipeDir, Fling>> = {
  up: { power: 0.6, aim: 0 },
  left: { power: 0.6, aim: -0.3 },
  right: { power: 0.6, aim: 0.3 },
};

/**
 * Hold, swing the phone and let go to throw, or flick up. A swing too soft to count throws nothing and says so. After
 * a throw the surface is shut until the server has answered it: on a slow link a second one would be felt and then lost.
 */
export function FlingSurface({ label, flick, heard, disabled: off, send }: {
  label: string;
  flick: string;
  /** How many of this phone's throws have reached the server. */
  heard: number;
  disabled: boolean;
  send: (value: Fling) => void;
}) {
  /** What `heard` was when the throw still on its way was made. */
  const [thrownAt, setThrownAt] = useState<number>();
  const disabled = off || thrownAt === heard;
  // An answer opens the surface, and so does a new round: its count starts again, and a throw too late for the last one has no answer.
  useEffect(() => setThrownAt(undefined), [heard, off]);
  const canSwing = useMotionAccess() === 'granted';
  const surface = useRef<HTMLDivElement>(null);
  const path = useRef<Touch[] | null>(null);
  const finger = useRef(-1);
  const motion = useRef<Motion[]>([]);
  const [weak, setWeak] = useState(false);

  useEffect(() => {
    if (!canSwing || disabled) return;
    const onMotion = (e: DeviceMotionEvent) => {
      const rate = e.rotationRate;
      if (!rate || rate.alpha === null || rate.beta === null || rate.gamma === null) return;
      // Phones report the turn about their x, y and z axes as alpha, beta and gamma.
      motion.current.push({ t: performance.now(), pitch: rate.alpha, roll: rate.beta, yaw: rate.gamma });
      if (motion.current.length > 240) motion.current.splice(0, 120);
    };
    window.addEventListener('devicemotion', onMotion);
    return () => {
      window.removeEventListener('devicemotion', onMotion);
      motion.current = [];
    };
  }, [canSwing, disabled]);

  const fling = (thrown: Fling | null) => {
    if (disabled) return;
    setWeak(!thrown);
    // The hand tells a throw from a swing too soft to count, without a look at the phone.
    navigator.vibrate?.(thrown ? 30 : [20, 60, 20]);
    if (!thrown) return;
    setThrownAt(heard);
    send(thrown);
  };
  /** The finger lifted: a flick up the screen is a throw, and so is letting go at the end of a swing. */
  const letGo = () => {
    const stroke = path.current;
    path.current = null;
    if (stroke) fling(readFlick(stroke, surface.current?.clientHeight ?? 0) ?? readSwing(motion.current, performance.now()));
  };
  const how = weak ? (canSwing ? 'Swing harder, or flick up!' : 'Flick up, faster!') : canSwing && label;
  return (
    <div
      ref={surface}
      className="controller__fling"
      // One finger throws: a second one resting on the phone neither bends the stroke nor holds the throw back.
      onPointerDownCapture={(e) => {
        if (disabled || path.current) return;
        path.current = [{ t: e.timeStamp, x: e.clientX, y: e.clientY }];
        finger.current = e.pointerId;
      }}
      onPointerMoveCapture={(e) => {
        if (e.pointerId === finger.current) path.current?.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
      }}
      onPointerUpCapture={(e) => {
        if (e.pointerId !== finger.current) return;
        // The finger can lift somewhere it was never reported moving through.
        path.current?.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
        letGo();
      }}
      onPointerCancelCapture={(e) => {
        if (e.pointerId === finger.current) path.current = null;
      }}
    >
      <GestureSurface
        className="controller__control"
        data-testid="gesture"
        data-state={disabled ? 'off' : 'open'}
        aria-label={canSwing ? `${label}. ${flick}` : flick}
        disabled={disabled}
        // A finger's swipe is read as a flick when it lifts; only an arrow key throws from here.
        onSwipe={(dir) => !path.current && fling(KEY_FLINGS[dir] ?? null)}
      >
        {!disabled && (
          <span className="controller__cues">
            <CueSprite name={canSwing ? 'hold' : 'swipeUp'} className="controller__cue" />
          </span>
        )}
        {how && <span>{how}</span>}
      </GestureSurface>
    </div>
  );
}
