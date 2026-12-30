import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

const HOLD_MS = 800;

/**
 * A button that acts for the whole room: ending the game, starting the next one, going home. A thumb that
 * strays onto it while its owner watches the TV, or is still tapping from the game that just ended, must not
 * set it off, so it takes a hold and fills while it is held.
 */
export function HoldButton({ onHeld, className, disabled, children, ...rest }: {
  onHeld: () => void;
  className: string;
  disabled?: boolean;
  children: ReactNode;
  'data-testid'?: string;
  'aria-label'?: string;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(0);
  const stop = () => {
    clearTimeout(timer.current);
    setHolding(false);
  };
  useEffect(() => stop, []);
  useEffect(() => {
    if (disabled) stop();
  }, [disabled]);
  return (
    <button
      {...rest}
      className={`hold ${className}${holding ? ' hold--holding' : ''}`}
      style={{ '--hold': `${HOLD_MS}ms` } as CSSProperties}
      disabled={disabled}
      onPointerDown={() => {
        stop();
        if (disabled) return;
        setHolding(true);
        timer.current = window.setTimeout(() => {
          navigator.vibrate?.(30);
          onHeld();
        }, HOLD_MS);
      }}
      // A touch stays this button's wherever the thumb slides, so leaving it is read from where the thumb is.
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) stop();
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      // A keyboard or screen reader activates it with a click that no pointer made.
      onClick={(e) => e.detail === 0 && onHeld()}
    >
      {children}
    </button>
  );
}
