/** Original art drawn for this game (see CREDITS). The jar is drawn in code so it can fill up. */

const INK = '#3b1d2e';
const CREAM = '#fff8e7';

/** A jar of cream. `butter` is how much of it has turned, 0 to 1. */
export function Jar({ butter }: { butter: number }) {
  const top = 150 - Math.min(1, butter) * 96;
  return (
    <svg className="bc__jar-art" viewBox="0 0 120 170" aria-hidden="true">
      <clipPath id="bc-glass">
        <rect x="14" y="40" width="92" height="118" rx="22" />
      </clipPath>
      <rect x="10" y="36" width="100" height="126" rx="26" fill={INK} />
      <g clipPath="url(#bc-glass)">
        <rect x="14" y="40" width="92" height="118" fill="#bfeaff" />
        <rect x="14" y="52" width="92" height="110" fill={CREAM} />
        <path className="bc__butter" d={`M14 ${top}q23 -10 46 0t46 0V160H14z`} fill="#ffc81f" />
        <path d={`M14 ${top + 16}q23 -10 46 0t46 0V160H14z`} fill="#ffab0f" opacity={butter > 0.04 ? 0.55 : 0} />
        <rect x="22" y="48" width="12" height="74" rx="6" fill="#fff" opacity="0.75" />
      </g>
      <rect x="20" y="26" width="80" height="16" rx="6" fill="#bfeaff" stroke={INK} strokeWidth="6" />
      <rect x="8" y="6" width="104" height="26" rx="10" fill="var(--player)" stroke={INK} strokeWidth="6" />
      <path d="M22 14h76" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity="0.55" />
    </svg>
  );
}

export function Crown({ on }: { on: boolean }) {
  return (
    <svg className="bc__crown" data-on={on} viewBox="0 0 80 54" aria-hidden="true">
      <path d="M8 46L4 14l20 14L40 4l16 24l20-14l-4 32z" fill="#ffd23f" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <circle cx="40" cy="34" r="6" fill="#ff4d6d" stroke={INK} strokeWidth="4" />
    </svg>
  );
}
