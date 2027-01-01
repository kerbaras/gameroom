import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Written } from './controls';
import type { Returned } from './game';

/** The TV hears of what is being typed at most this often. */
const SHARE_MS = 300;

/** A line of text to send. It stays on the phone while there is nobody to write for, so the keyboard stays up between turns. */
export function WriteSurface({ label, max, share, back, turn, disabled, alone, flush, send }: {
  label: string;
  max: number;
  /** Send what is being typed too. */
  share?: boolean;
  back?: Returned;
  turn?: number;
  disabled: boolean;
  /** Nothing beside it: with another control, that one ends the turn and takes the room of the button. */
  alone: boolean;
  /** Set to what sends the text not shared yet, for a control whose use may end the turn. */
  flush: RefObject<(() => void) | null>;
  send: (written: Written) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  // What the TV has. It is unknown at first, since the phone may have reloaded in the middle of a word.
  const shared = useRef<string | null>(null);
  const typedFor = useRef(turn);
  // Whether the field sent what was typed in the phase now showing, or the one before while that is found out.
  const live = useRef(!disabled);
  useEffect(() => {
    if (typedFor.current === turn) return;
    typedFor.current = turn;
    // What was typed for a turn goes with it; what was typed while waiting for one is its first letters.
    if (live.current) setText('');
    shared.current = '';
  }, [turn]);
  useEffect(() => void (live.current = !disabled));
  useEffect(() => {
    // Whoever has started on another word by now keeps it.
    if (back) setText((now) => now || back.text);
    // The TV shows why the text came back: it must not be typed over until the player changes it.
    if (back) shared.current = back.text;
  }, [back?.n]);
  const shareNow = () => {
    if (!share || disabled || shared.current === text) return;
    shared.current = text;
    send({ text, done: false });
  };
  useEffect(() => {
    flush.current = shareNow;
    return () => void (flush.current = null);
  });
  // A throttle: steady typing must not put the share off, or the TV has nothing until the player stops.
  const due = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!share || disabled || shared.current === text || due.current !== undefined) return;
    due.current = window.setTimeout(() => {
      due.current = undefined;
      flush.current?.();
    }, SHARE_MS);
  }, [text, share, disabled]);
  useEffect(() => () => {
    clearTimeout(due.current);
    due.current = undefined;
  }, []);
  const ready = !disabled && !!text.trim();
  return (
    <form
      className="controller__write"
      onSubmit={(e) => {
        e.preventDefault();
        field.current?.focus();
        if (!ready) return;
        navigator.vibrate?.(12);
        send({ text: text.trim(), done: true });
        shared.current = '';
        setText('');
      }}
    >
      <input
        ref={field}
        className="controller__field"
        data-testid="controller-field"
        aria-label={label}
        placeholder={disabled ? 'Get ready…' : label}
        value={text}
        maxLength={max}
        onChange={(e) => setText(e.target.value)}
        type="text"
        enterKeyHint="send"
        autoCapitalize="none"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
      />
      {/* Keeps the keyboard open: the button never takes focus from the field. */}
      {alone && (
        <button className="controller__send" disabled={!ready} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
          Send
        </button>
      )}
    </form>
  );
}
