import type { Light } from './logic';

const LAMPS: Light[] = ['red', 'amber', 'green'];

/** The traffic light that watches the race: eyes open on amber and red, shut while everyone may run. */
export function Signal({ light }: { light: Light }) {
  return (
    <svg className="ggf__signal" viewBox="0 0 20 30" shapeRendering="crispEdges" aria-hidden>
      <path className="ggf-ink" d="M4 0h12v1h1v26h-1v3h-5v-3h-2v3h-5v-3h-1v-26h1z" />
      <path fill="#7a5fd8" d="M4 1h12v25h-12z" />
      <path fill="#a68bff" d="M4 1h12v1h-11v24h-1z" />
      <path fill="#ffdf4d" d="M5 27h3v2h-3zM12 27h3v2h-3z" />
      {light === 'green' ? (
        <path className="ggf-ink" d="M6 5h1v-1h1v1h1v1h-1v-1h-1v1h-1zM11 5h1v-1h1v1h1v1h-1v-1h-1v1h-1z" />
      ) : (
        <>
          <path fill="#fff" d="M6 3h3v3h-3zM11 3h3v3h-3z" />
          <path className="ggf-ink" d="M8 4h1v2h-1zM13 4h1v2h-1z" />
        </>
      )}
      <path className="ggf-ink" d="M6 7h8v18h-8z" />
      {LAMPS.map((lamp, i) => (
        <g key={lamp} className="ggf-lamp" data-lamp={lamp} data-on={lamp === light} transform={`translate(7 ${8 + i * 6})`}>
          <path d="M1 0h4v1h1v2h-1v1h-4v-1h-1v-2h1z" />
          <path fill="#fff" d="M1 1h1v1h-1z" />
        </g>
      ))}
    </svg>
  );
}

/** A block of ice over a runner who stands still on red, on the avatar's own 44-pixel grid. */
export function Ice() {
  return (
    <svg className="ggf-ice" viewBox="0 0 44 44" shapeRendering="crispEdges" aria-hidden>
      <path className="ggf-ice__block" d="M8 3h28v2h2v2h1v33h-2v2h-30v-2h-2v-33h1v-2h2z" />
      <path
        className="ggf-ink"
        fillRule="evenodd"
        d="M8 2h28v1h2v2h2v35h-1v2h-2v1h-30v-1h-2v-2h-1v-35h2v-2h2zM8 3v2h-2v2h-1v33h2v2h30v-2h2v-33h-1v-2h-2v-2z"
      />
      <path fill="#7edcff" d="M8 3h28v1h-28zM6 5h2v1h-2zM5 7h1v33h-1zM7 40h30v1h-30zM38 7h1v31h-1z" />
      <path fill="#fff" d="M9 6h7v2h-7zM8 8h2v8h-2zM8 18h2v3h-2zM33 34h2v3h-2zM29 37h4v2h-4z" />
    </svg>
  );
}
