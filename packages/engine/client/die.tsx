import type { CSSProperties } from 'react';
import './die.css';

/** Which of the nine cells of a die face hold a pip. */
const PIPS: Record<number, readonly number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

/** A die sized by its font size. Without a value it is face down. */
export function Die({ value, hit }: { value?: number; hit?: boolean }) {
  if (value === undefined) return <span className="die die--down" aria-label="Hidden die" />;
  return (
    <span
      className={hit ? 'die die--hit' : 'die'}
      role="img"
      aria-label={`${value}`}
      data-face={value}
      style={{ '--face': value } as CSSProperties}
    >
      {Array.from({ length: 9 }, (_, cell) => (
        <i key={cell} className={PIPS[value]!.includes(cell) ? 'die__pip' : undefined} />
      ))}
    </span>
  );
}
