/** The letters of the wordmark on a 12-pixel-tall grid. */
const GLYPHS: Record<string, string> = {
  T: 'M0 0H9V3H6V12H3V3H0Z',
  A: 'M2 0H8V1H9V2H10V12H7V8H3V12H0V2H1V1H2ZM3 3V6H7V3Z',
  P: 'M0 0H9V1H10V7H9V8H3V12H0ZM3 3V5H7V3Z',
  U: 'M0 0H3V9H7V0H10V10H9V11H8V12H2V11H1V10H0Z',
};
const LETTERS = Array.from('TAPUP', (letter, i) => ({
  d: GLYPHS[letter]!,
  x: [0, 10.25, 21.5, 32.75, 44][i]!,
  y: [1.4, 0.4, 0, 0.4, 1.4][i]!,
  // "TAP" is painted warm, "UP" cool.
  warm: i < 3,
}));
const GRADIENTS = [
  ['#fffed0', '#fff36f', '#ffdc3a', '#ffb51d', '#ff911d', '#ff6420'],
  ['#fff', '#e1ffff', '#92f8ff', '#51e1ff', '#2db8ff', '#4374ff'],
];
const STOPS = [0, 0.18, 0.47, 0.51, 0.85, 1];
const OUTLINE = '#200f42';
/** Back to front: three outlined copies for the dark edge, two flat ones for the depth, then the painted face. */
const LAYERS: Array<{ dy: number; stroke?: number; fill?: [warm: string, cool: string] }> = [
  { dy: 3.5, stroke: 1.65 },
  { dy: 1.8, stroke: 1.75 },
  { dy: 0, stroke: 1.8 },
  { dy: 2.45, fill: ['#b83335', '#423bb1'] },
  { dy: 1.25, fill: ['#f45324', '#386bea'] },
  { dy: 0, fill: ['url(#logo-warm)', 'url(#logo-cool)'] },
];

/** The console's wordmark, drawn as pixel art. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg className={className} role="img" aria-label="TapUp" viewBox="-11 -2 76 22" fillRule="evenodd">
      <defs>
        {GRADIENTS.map((colors, i) => (
          <linearGradient key={i} id={i === 0 ? 'logo-warm' : 'logo-cool'} x2="0" y2="100%">
            {colors.map((color, j) => (
              <stop key={j} offset={STOPS[j]} stopColor={color} />
            ))}
          </linearGradient>
        ))}
      </defs>
      {LAYERS.map(({ dy, stroke, fill }, layer) => (
        <g key={layer}>
          {LETTERS.map(({ d, x, y, warm }, i) => (
            <path
              key={i}
              transform={`translate(${x} ${y + dy})`}
              d={d}
              stroke={stroke ? OUTLINE : 'none'}
              strokeWidth={stroke}
              fill={fill ? fill[warm ? 0 : 1] : OUTLINE}
            />
          ))}
        </g>
      ))}
      {[false, true].map((mirrored) => (
        <path
          key={String(mirrored)}
          transform={mirrored ? 'translate(54 0) scale(-1 1)' : undefined}
          d="M-8 3H-6V4H-4V6H-6V5H-8ZM-10 8H-5V10H-10ZM-8 13H-6V12H-4V14H-6V15H-8Z"
          stroke="#231142"
          strokeWidth="1.25"
          fill="#ffdb34"
          paintOrder="stroke"
        />
      ))}
    </svg>
  );
}
