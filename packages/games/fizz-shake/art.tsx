/** Original art drawn for this game (see CREDITS). Drawn in code so the bottle can fizz up and pop. */

const INK = '#1b0d3c';
const GLASS = 'M29 30h22v30q0 13 11 22q10 9 10 24v66q0 16-16 16H24q-16 0-16-16v-66q0-15 10-24q11-9 11-22z';

/** Soda flavours, one after another: the drink and the darker shade at its bottom. */
export const FLAVOURS = [
  ['#ff4f8b', '#d81e6a'],
  ['#ffb01f', '#f07a00'],
  ['#3ddc6f', '#12a55a'],
  ['#3fb6ff', '#1d7bea'],
  ['#b06bff', '#7a36e0'],
] as const;

/** A soda bottle with the player's cap on. `pressure` is how close it is to popping, 0 to 1: the foam climbs the neck. */
export function Bottle({ pressure, flavour }: { pressure: number; flavour: number }) {
  const [drink, deep] = FLAVOURS[flavour % FLAVOURS.length]!;
  const p = Math.max(0, Math.min(1, pressure));
  const foamTop = 100 - p * 66;
  return (
    <svg className="fz__bottle-art" viewBox="0 0 80 200" aria-hidden="true">
      <clipPath id="fz-glass">
        <path d={GLASS} />
      </clipPath>
      <path d={GLASS} fill="#d9f6ff" stroke={INK} strokeWidth="8" strokeLinejoin="round" />
      <g clipPath="url(#fz-glass)">
        <rect x="0" y="104" width="80" height="96" fill={drink} />
        <rect x="0" y="166" width="80" height="34" fill={deep} />
        <path className="fz__foam" d={`M0 ${foamTop}q10-8 20 0t20 0t20 0t20 0V108H0z`} fill="#fffdf2" />
        <g fill="#fff" opacity={0.35 + p * 0.55}>
          <circle className="fz__bubble" cx="24" cy="176" r="4" />
          <circle className="fz__bubble" cx="50" cy="160" r="5" />
          <circle className="fz__bubble" cx="36" cy="140" r="3.5" />
          <circle className="fz__bubble" cx="58" cy="184" r="3" />
        </g>
        <rect x="16" y="118" width="48" height="36" rx="6" fill="#fffdf2" stroke={INK} strokeWidth="4" />
        <path d="M40 124l4 8l9 1l-7 6l2 9l-8-5l-8 5l2-9l-7-6l9-1z" fill={drink} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
        <rect x="15" y="92" width="7" height="84" rx="3.5" fill="#fff" opacity="0.6" />
      </g>
      <rect x="23" y="14" width="34" height="18" rx="5" fill="var(--player)" stroke={INK} strokeWidth="6" />
      <path d="M30 21h20" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity="0.6" />
    </svg>
  );
}

/** The pop: the cap flies off on a geyser of foam. Mount it with a new key for each pop so it plays once. */
export function Pop({ flavour }: { flavour: number }) {
  const [drink] = FLAVOURS[flavour % FLAVOURS.length]!;
  return (
    <svg className="fz__pop" viewBox="0 0 160 240" aria-hidden="true">
      <g className="fz__geyser">
        <path
          d="M64 240V96q-26-4-26-28q0-22 22-26q2-26 26-26q22 0 26 22q20 4 20 26q0 24-26 30v146z"
          fill="#fffdf2" stroke={INK} strokeWidth="8" strokeLinejoin="round"
        />
        <path d="M76 232V110M90 232V132" stroke={drink} strokeWidth="6" strokeLinecap="round" opacity="0.7" />
      </g>
      <g className="fz__drops" fill={drink} stroke={INK} strokeWidth="5">
        <circle cx="22" cy="120" r="9" />
        <circle cx="140" cy="104" r="11" />
        <circle cx="34" cy="60" r="7" />
        <circle cx="128" cy="44" r="8" />
      </g>
      <g className="fz__cap">
        <rect x="60" y="0" width="40" height="20" rx="6" fill="var(--player)" stroke={INK} strokeWidth="7" />
      </g>
    </svg>
  );
}

/** A bottle cap, for the count of bottles popped. */
export function Cap() {
  return (
    <svg className="fz__cap-icon" viewBox="0 0 48 48" aria-hidden="true">
      <path
        d="M24 3l5 4l6-1l3 5l6 2l-1 6l4 5l-4 5l1 6l-6 2l-3 5l-6-1l-5 4l-5-4l-6 1l-3-5l-6-2l1-6l-4-5l4-5l-1-6l6-2l3-5l6 1z"
        fill="var(--player)" stroke={INK} strokeWidth="5" strokeLinejoin="round"
      />
      <circle cx="24" cy="24" r="8" fill="#fff" opacity="0.55" />
    </svg>
  );
}

export function Crown({ on }: { on: boolean }) {
  return (
    <svg className="fz__crown" data-on={on} viewBox="0 0 80 54" aria-hidden="true">
      <path d="M8 46L4 14l20 14L40 4l16 24l20-14l-4 32z" fill="#ffd23f" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <circle cx="40" cy="34" r="6" fill="#ff4f8b" stroke={INK} strokeWidth="4" />
    </svg>
  );
}
