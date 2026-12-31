import { useEffect, useId, useState, type CSSProperties, type FC } from 'react';
import { AvatarSprite } from './client/avatar';
import { GestureSurface } from './client/gestures';
import { CueSprite } from './client/sprites';
import type { PickOption } from './controls';

/**
 * How long the thumb rests before a deck that follows one its player just chose from can be chosen from. The swipe
 * again of a choice that seemed not to land arrives after the next deck has: it must not choose a card nobody has seen.
 */
const REST_MS = 700;

/** One option at a time: swipe sideways to go round them, up to choose the one on show. */
export function PickSurface({ label, options, chosen, shown, onShow, turn, again, disabled, send, Picture }: {
  label: string;
  options: PickOption[];
  chosen?: string;
  /** The id of the option on show, kept by the parent so it is still there after a phase without this control. */
  shown?: string;
  onShow: (id: string) => void;
  turn?: number;
  /** Its player chose from the deck of the phase before this one. */
  again?: boolean;
  /** Nothing to choose: the options can only be looked through. */
  disabled: boolean;
  send: (id: string, madeAt?: number) => void;
  /** The game's drawing of an option. */
  Picture?: FC<{ id: string }>;
}) {
  // Shown as locked from the swipe on, before the server's view says so. An option taken away in between was never chosen.
  const [cast, setCast] = useState<string>();
  useEffect(() => setCast(undefined), [turn, chosen]);
  // The phase whose deck the thumb has rested on, and the swipes up that came too soon: each starts the rest over.
  const [rested, setRested] = useState<number>();
  const [early, setEarly] = useState(0);
  useEffect(() => {
    if (!again) return;
    const id = window.setTimeout(() => setRested(turn), REST_MS);
    return () => clearTimeout(id);
  }, [again, turn, early]);
  const resting = !!again && rested !== turn;
  const pictureId = useId();
  const pick = chosen ?? options.find((option) => option.id === cast)?.id;
  const at = Math.max(0, options.findIndex((option) => option.id === (pick ?? shown)));
  const option = options[at];
  if (!option) return null;
  const locked = pick !== undefined;
  const off = disabled || locked || resting;

  const choose = () => {
    if (resting) setEarly((n) => n + 1);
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
        aria-label={locked ? `${option.label}, locked in` : off ? `${option.label}. Swipe left or right to look at the others` : `${option.label}. Swipe left or right to change, swipe up or activate: ${label}`}
        aria-describedby={Picture && pictureId}
        disabled={locked}
        onSwipe={(dir) => (dir === 'up' ? choose() : dir === 'left' ? turnBy(1) : dir === 'right' && turnBy(-1))}
      >
        {locked ? <i className="controller__lock" aria-hidden /> : !off && <CueSprite name="swipeUp" className="controller__cue" />}
        {option.avatar && <AvatarSprite className="controller__face" avatar={option.avatar} action={locked ? 'cheer' : 'idle'} play label={option.label} />}
        {Picture && <span id={pictureId} className="controller__picture" data-testid="controller-picture" data-id={option.id}><Picture id={option.id} /></span>}
        <span className="controller__option" data-testid="controller-option" style={{ '--chars': Math.max(...option.label.split(/\s+/).map((word) => word.length)) } as CSSProperties}>{option.label}</span>
        <span className="controller__dots" aria-hidden>
          {options.map(({ id }) => <i key={id} className={id === option.id ? 'on' : undefined} />)}
        </span>
      </GestureSurface>
    </div>
  );
}
