import { useEffect, useRef, useState } from 'react';
import { useTicker } from './client/clock';
import { GestureSurface, SHAKE_MIN, useMotionAccess, useShake } from './client/gestures';
import { CueSprite } from './client/sprites';
import { MAX_BATCH, type Control, type ControlInput, type Controls, type ShakeOptions } from './controls';
import type { PhoneView } from './game';
import './controller.css';

const CUES = { hold: 'hold', tap: 'tap', swipe: 'swipeRight', mash: 'tap', shake: 'shake' } as const;
const SEND_EVERY_MS = 150;

/** One to three by how hard the jolt was. */
const countOf = (force: number) => Math.max(1, Math.min(3, Math.floor(force / SHAKE_MIN)));

interface Props {
  controls: Controls;
  view: PhoneView;
  send: (input: ControlInput) => void;
  now: () => number;
}

/**
 * The phone of a game that declares its controls: one touch area for each, sharing the screen, so a single control is
 * the whole phone. Before the round it counts down, and after it the controls are off.
 */
export function Controller({ controls, view, send, now }: Props) {
  useTicker();
  const t = now();
  const waiting = t < view.startsAt;
  const over = t >= view.finishAt;
  const big = waiting ? Math.ceil((view.startsAt - t) / 1000) : view.big;
  return (
    <div className="controller">
      <div className="controller__status">
        {big !== undefined && (
          <p className="controller__big" data-testid="controller-big">
            {big}
          </p>
        )}
        <p className="controller__note">{over ? 'Finish!' : !waiting && view.note}</p>
      </div>
      <div className="controller__controls">
        {Object.entries(controls).map(([name, control]) => (
          <Surface
            key={name}
            control={control}
            stuck={view.held.includes(name)}
            made={view.made[name] ?? 0}
            waiting={waiting}
            disabled={over}
            // The phone's own clock orders its inputs, whenever each one arrives.
            send={(value) => send({ control: name, value, at: Date.now() })}
          />
        ))}
      </div>
    </div>
  );
}

function Surface({ control, stuck, made, waiting, disabled: over, send }: {
  control: Control;
  stuck: boolean;
  made: number;
  waiting: boolean;
  disabled: boolean;
  send: (value: ControlInput['value']) => void;
}) {
  const { kind } = control;
  const effort = kind === 'mash' || kind === 'shake';
  // Effort made before the start would not count.
  const disabled = over || (effort && waiting);
  const [down, setDown] = useState(false);
  const [total, add] = useEffort(kind === 'mash' ? MAX_BATCH.mash : MAX_BATCH.shake, made, send);
  const full = kind === 'shake' && 'full' in control.shows ? control.shows.full : Infinity;
  const make = (count: number) => {
    // A long buzz when the bar fills up, a tick otherwise.
    navigator.vibrate?.(Math.floor((total + count) / full) > Math.floor(total / full) ? 120 : 8);
    add(count);
  };
  useShake((force) => make(countOf(force)), kind === 'shake' && !disabled);
  const canShake = useMotionAccess() === 'granted';
  // A phone that reloaded during a hold has no finger on it yet, and the lift it missed will never come.
  useEffect(() => {
    if (stuck) send(false);
  }, []);
  const lastHold = useRef(false);
  const press = (on: boolean) => {
    setDown(on);
    if (effort) return void (on && make(1));
    if (on) navigator.vibrate?.(12);
    if (kind === 'tap' && on) send(true);
    // Every finger on the surface presses it; the control changes once.
    if (kind === 'hold' && on !== lastHold.current) {
      lastHold.current = on;
      send(on);
    }
  };
  const on = down && !disabled;
  const bySwipe = kind === 'shake' && !canShake;
  const text = kind === 'mash' ? null
    : effort && waiting ? 'Get ready…'
    : bySwipe ? control.swipe
    : on && kind === 'hold' ? control.held
    : control.label;
  return (
    <GestureSurface
      className={`controller__control${on ? ' controller__control--on' : ''}`}
      data-testid="gesture"
      data-state={on ? 'on' : 'off'}
      aria-label={control.label}
      disabled={disabled}
      onPress={() => press(true)}
      onRelease={() => press(false)}
      onSwipe={(dir) => kind === 'swipe' && send(dir)}
      onStroke={() => kind === 'shake' && make(1)}
    >
      {kind === 'shake' && !waiting && <Total shows={control.shows} total={total} />}
      {!over && <CueSprite name={bySwipe ? 'swipeUp' : CUES[kind]} className="controller__cue" />}
      {!over && text && <span>{text}</span>}
    </GestureSurface>
  );
}

function Total({ shows, total }: { shows: ShakeOptions['shows']; total: number }) {
  if ('unit' in shows) {
    return (
      <span className="controller__total" data-testid="controller-total">
        {total} {shows.unit}
      </span>
    );
  }
  const filled = Math.floor(total / shows.full);
  const percent = ((total % shows.full) / shows.full) * 100;
  return (
    <span className="controller__bar" data-testid="controller-bar" data-filled={filled} data-percent={Math.round(percent)}>
      {/* Keyed so it starts over from empty instead of sliding back. */}
      <span key={filled} className="controller__fill" style={{ width: `${percent}%` }} />
    </span>
  );
}

/** Counts what the phone makes ahead of the server's `made`, and sends what is new in batches of up to `max`. */
function useEffort(max: number, made: number, send: (batch: number) => void): [total: number, add: (count: number) => void] {
  const pending = useRef(0);
  const [total, setTotal] = useState(made);
  useEffect(() => setTotal((n) => Math.max(n, made)), [made]);
  // `send` changes with every view; the timer must not restart with it.
  const latest = useRef(send);
  latest.current = send;
  useEffect(() => {
    const id = setInterval(() => {
      const batch = Math.min(pending.current, max);
      if (!batch) return;
      pending.current -= batch;
      latest.current(batch);
    }, SEND_EVERY_MS);
    return () => clearInterval(id);
  }, [max]);
  const add = (count: number) => {
    pending.current += count;
    setTotal((n) => n + count);
  };
  return [total, add];
}
