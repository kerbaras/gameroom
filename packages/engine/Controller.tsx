import { useEffect, useRef, useState } from 'react';
import { useTicker } from '../../client/clock';
import { GestureSurface } from '../../client/gestures';
import { CueSprite } from '../../client/sprites';
import type { Control, ControlInput, Controls } from './controls';
import type { PhoneView } from './game';
import './controller.css';

const CUES = { hold: 'hold', tap: 'tap', swipe: 'swipeRight' } as const;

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
  return (
    <div className="controller">
      <div className="controller__status">
        <p className="controller__big" data-testid="controller-big">
          {waiting ? Math.ceil((view.startsAt - t) / 1000) : view.big}
        </p>
        <p className="controller__note">{over ? 'Finish!' : !waiting && view.note}</p>
      </div>
      <div className="controller__controls">
        {Object.entries(controls).map(([name, control]) => (
          <Surface
            key={name}
            control={control}
            stuck={view.held.includes(name)}
            disabled={over}
            // The phone's own clock orders its inputs, whenever each one arrives.
            send={(value) => send({ control: name, value, at: Date.now() })}
          />
        ))}
      </div>
    </div>
  );
}

function Surface({ control, stuck, disabled, send }: {
  control: Control;
  stuck: boolean;
  disabled: boolean;
  send: (value: ControlInput['value']) => void;
}) {
  const [down, setDown] = useState(false);
  // A phone that reloaded during a hold has no finger on it yet, and the lift it missed will never come.
  useEffect(() => {
    if (stuck) send(false);
  }, []);
  const lastHold = useRef(false);
  const press = (on: boolean) => {
    setDown(on);
    if (on) navigator.vibrate?.(12);
    if (control.kind === 'tap' && on) send(true);
    // Every finger on the surface presses it; the control changes once.
    if (control.kind === 'hold' && on !== lastHold.current) {
      lastHold.current = on;
      send(on);
    }
  };
  const on = down && !disabled;
  return (
    <GestureSurface
      className={`controller__control${on ? ' controller__control--on' : ''}`}
      data-testid="gesture"
      data-state={on ? 'on' : 'off'}
      aria-label={control.label}
      disabled={disabled}
      onPress={() => press(true)}
      onRelease={() => press(false)}
      onSwipe={(dir) => control.kind === 'swipe' && send(dir)}
    >
      <CueSprite name={CUES[control.kind]} className="controller__cue" />
      <span>{on && control.kind === 'hold' ? control.held : control.label}</span>
    </GestureSurface>
  );
}
