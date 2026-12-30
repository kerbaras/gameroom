import { useEffect, useState } from 'react';
import { AvatarSprite } from './client/avatar';
import { GestureSurface } from './client/gestures';
import { CueSprite } from './client/sprites';
import type { PickOption } from './controls';

/** One option at a time: swipe sideways to go round them, up to choose the one on show. */
export function PickSurface({ label, options, chosen, shown, onShow, turn, disabled, send }: {
  label: string;
  options: PickOption[];
  chosen?: string;
  /** The id of the option on show, kept by the parent so it is still there after a phase without this control. */
  shown?: string;
  onShow: (id: string) => void;
  turn?: number;
  disabled: boolean;
  send: (id: string, madeAt?: number) => void;
}) {
  // Shown as locked from the swipe on, before the server's view says so. An option taken away in between was never chosen.
  const [cast, setCast] = useState<string>();
  useEffect(() => setCast(undefined), [turn, chosen]);
  const pick = chosen ?? options.find((option) => option.id === cast)?.id;
  const at = Math.max(0, options.findIndex((option) => option.id === (pick ?? shown)));
  const option = options[at];
  if (!option) return null;
  const locked = pick !== undefined;
  const off = disabled || locked;

  const choose = () => {
    if (off) return;
    navigator.vibrate?.(12);
    setCast(option.id);
    send(option.id);
  };
  const turnBy = (by: number) => {
    navigator.vibrate?.(6);
    onShow(options[(at + by + options.length) % options.length]!.id);
  };
  return (
    <div
      className="controller__pick"
      // A finger chooses only by swiping up, so a touch that falls short of a swipe never locks anything in.
      // Enter, Space and a screen reader's activation have no swipe, so they choose from here.
      onClick={(e) => e.detail === 0 && choose()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !e.repeat && choose()}
    >
      <GestureSurface
        className={`controller__control${locked ? ' controller__control--on' : ''}`}
        data-testid="gesture"
        data-state={locked ? 'locked' : off ? 'off' : 'open'}
        aria-label={locked ? `${option.label}, locked in` : `${option.label}. Swipe left or right to change, swipe up or activate: ${label}`}
        disabled={off}
        onSwipe={(dir) => (dir === 'up' ? choose() : dir === 'left' ? turnBy(1) : dir === 'right' && turnBy(-1))}
      >
        {locked ? <i className="controller__lock" aria-hidden /> : <CueSprite name="swipeUp" className="controller__cue" />}
        {option.avatar && <AvatarSprite className="controller__face" avatar={option.avatar} action={locked ? 'cheer' : 'idle'} play label={option.label} />}
        <span className="controller__option" data-testid="controller-option">{option.label}</span>
        <span className="controller__dots" aria-hidden>
          {options.map(({ id }) => <i key={id} className={id === option.id ? 'on' : undefined} />)}
        </span>
        {!locked && <span className="controller__how">{label}</span>}
      </GestureSurface>
    </div>
  );
}
