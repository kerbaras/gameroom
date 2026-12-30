import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { CueSprite } from './client/sprites';
import { MAX_POWER, MIN_POWER, type Aim } from './controls';

/** A drag shorter than this is no aim yet, so a resting or tapping thumb fires nothing. */
export const DEAD_PX = 24;
/** Full power is a drag this long, as a share of the screen's short side. */
const FULL_DRAG = 0.5;
/** The TV hears about a moving aim this often at most. */
const SEND_MS = 80;
/** Degrees of angle and points of power each arrow key adds. */
const KEY_AIM: Record<string, readonly [number, number]> = {
  ArrowLeft: [5, 0],
  ArrowRight: [-5, 0],
  ArrowUp: [0, 5],
  ArrowDown: [0, -5],
};

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** The aim a drag of (dx, dy) px, y up, reads as: it points the way the finger went and its length is the power. */
export function readDrag(dx: number, dy: number, full: number): Aim | null {
  const length = Math.hypot(dx, dy);
  if (length < DEAD_PX) return null;
  return {
    angle: Math.round((Math.atan2(Math.max(0, dy), dx) * 180) / Math.PI),
    power: clamp(Math.round((length / full) * MAX_POWER), MIN_POWER, MAX_POWER),
  };
}

/** Drag from anywhere on it to aim, let go to fire; back where the drag began, letting go fires nothing. */
export function AimSurface({ label, from = { angle: 90, power: 50 }, disabled, send }: {
  label: string;
  from?: Aim;
  disabled: boolean;
  send: (value: Aim & { fire: boolean }) => void;
}) {
  const stroke = useRef<{ id: number; x: number; y: number; aim: Aim | null } | null>(null);
  const keyed = useRef(from);
  const unsent = useRef<{ aim: Aim; timer: number } | null>(null);
  const latest = useRef(send);
  latest.current = send;
  const [aiming, setAiming] = useState(false);

  const drop = () => {
    if (unsent.current) clearTimeout(unsent.current.timer);
    unsent.current = null;
    stroke.current = null;
    setAiming(false);
  };
  useEffect(() => drop, []);
  useEffect(() => {
    if (disabled) drop();
  }, [disabled]);

  /** Lets the TV follow without sending every pixel of the drag. */
  const show = (aim: Aim) => {
    if (unsent.current) {
      unsent.current.aim = aim;
      return;
    }
    const timer = window.setTimeout(() => {
      const { aim: last } = unsent.current!;
      unsent.current = null;
      keyed.current = last;
      latest.current({ ...last, fire: false });
    }, SEND_MS);
    unsent.current = { aim, timer };
  };
  const fire = (aim: Aim) => {
    keyed.current = aim;
    drop();
    send({ ...aim, fire: true });
    navigator.vibrate?.(30);
  };
  const read = ({ x, y }: { x: number; y: number }, e: PointerEvent) =>
    readDrag(e.clientX - x, y - e.clientY, Math.min(window.innerWidth, window.innerHeight) * FULL_DRAG);

  return (
    <div
      className={`gesture controller__control${aiming ? ' controller__control--on' : ''}`}
      role="button"
      tabIndex={0}
      aria-disabled={disabled || undefined}
      aria-label={label}
      data-testid="gesture"
      data-state={disabled ? 'off' : aiming ? 'on' : 'open'}
      onPointerDown={(e) => {
        if (disabled || stroke.current) return;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // a pointer that cannot be captured still aims while it stays on the surface
        }
        stroke.current = { id: e.pointerId, x: e.clientX, y: e.clientY, aim: null };
      }}
      onPointerMove={(e) => {
        const s = stroke.current;
        if (!s || s.id !== e.pointerId) return;
        const aim = read(s, e);
        if (aim && !s.aim) navigator.vibrate?.(8);
        s.aim = aim;
        setAiming(aim !== null);
        if (aim) show(aim);
      }}
      onPointerUp={(e) => {
        const s = stroke.current;
        if (!s || s.id !== e.pointerId) return;
        // The finger may have moved since the last move event: what counts is where it lifted.
        const aim = read(s, e);
        if (aim) fire(aim);
        else drop();
      }}
      onPointerCancel={drop}
      onKeyDown={(e) => {
        if (disabled || e.repeat) return;
        const step = KEY_AIM[e.key];
        const at = unsent.current?.aim ?? keyed.current;
        if (step) show({ angle: clamp(at.angle + step[0], 0, 180), power: clamp(at.power + step[1], MIN_POWER, MAX_POWER) });
        else if (e.key === 'Enter' || e.key === ' ') fire(at);
        else return;
        e.preventDefault();
      }}
    >
      <span className="controller__cues">
        <CueSprite name="swipeUp" className="controller__cue" />
      </span>
      <span>{label}</span>
    </div>
  );
}
