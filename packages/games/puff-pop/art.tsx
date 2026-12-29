/** Original pixel art drawn for this game (see CREDITS). The balloon is drawn in code so it can grow a pixel at a time. */

/** The balloon's grid: 44 pixels wide like an avatar, with the knot at the bottom centre. */
const W = 44;
const H = 60;
const KNOT_Y = 49;
/** Half its width in pixels, limp and about to burst. */
export const LIMP = 3;
export const TAUT = 19;

/** One row of pixels as a path. */
const row = (x: number, y: number, w: number) => (w > 0 ? `M${x} ${y}h${w}v1h${-w}z` : '');

/** Half the width of each row of an ellipse `rx` by `ry` pixels, top to bottom. */
const halves = (rx: number, ry: number) =>
  Array.from({ length: ry * 2 }, (_, i) => Math.max(1, Math.round(rx * Math.sqrt(1 - ((i + 0.5 - ry) / ry) ** 2))));

function balloonPaths(r: number) {
  const ry = Math.round(r * 1.15);
  const top = KNOT_Y - ry * 2;
  const cx = W / 2;
  const body = halves(r, ry);
  const rim = halves(r + 1, ry + 1);
  // The shaded side is what a copy of the body moved up and to the left does not cover.
  const lit = (i: number) => (i >= 2 ? body[i - 2]! : 0);
  return {
    ink: rim.map((half, i) => row(cx - half, top - 1 + i, half * 2)).join(''),
    skin: body.map((half, i) => row(cx - half, top + i, half * 2)).join(''),
    shade: body
      .map((half, i) => {
        const from = Math.max(-half, Math.min(half, lit(i) - 2));
        return row(cx + from, top + i, half - from);
      })
      .join(''),
    shine: r >= 5 ? `M${cx - Math.round(r * 0.55)} ${top + Math.round(ry * 0.35)}h${Math.max(1, Math.round(r / 5))}v${Math.max(2, Math.round(r / 2.5))}h${-Math.max(1, Math.round(r / 5))}z` : '',
  };
}

const drawn = new Map<number, ReturnType<typeof balloonPaths>>();

/** A balloon on its string. `full` is how much of its air it holds, 0 to 1; its colour is `--pf-skin`. */
export function Balloon({ full, className }: { full: number; className?: string }) {
  const r = LIMP + Math.round(Math.max(0, Math.min(1, full)) * (TAUT - LIMP));
  let art = drawn.get(r);
  if (!art) drawn.set(r, (art = balloonPaths(r)));
  return (
    <svg className={className} viewBox={`0 0 ${W} ${H}`} shapeRendering="crispEdges" aria-hidden data-size={r}>
      <path className="pf-art__ink" d="M21 52h1v2h1v3h-1v3h-1v-3h1v-3h-1z" />
      <path className="pf-art__ink" d={`${art.ink}M20 49h4v1h1v2h-6v-2h1z`} />
      <path className="pf-art__skin" d={`${art.skin}M21 49h2v2h-2z`} />
      <path className="pf-art__shade" d={`${art.shade}M22 50h1v1h-1z`} />
      <path className="pf-art__shine" d={art.shine} />
    </svg>
  );
}

/** What is left of a balloon the moment it bursts: a star and the scraps flying off it. */
export function Burst({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 44 44" shapeRendering="crispEdges" aria-hidden>
      <path
        className="pf-art__ink"
        d="M20 1h4v9h3v-3h3v-3h4v4h-3v3h-2v3h4v-2h9v4h-9v2h-3v3h3v3h3v4h-4v-3h-3v-3h-2v3h-1v9h-4v-9h-2v-3h-3v3h-3v3h-4v-4h3v-3h3v-3h-3v-2h-9v-4h9v2h4v-3h-3v-3h-3v-4h4v3h3v3h3z"
      />
      <path fill="#fff" d="M21 2h2v10h5v-3h3v-3h2v2h-3v3h-3v5h14v2h-14v4h3v3h3v2h-2v-3h-3v-3h-5v11h-2v-11h-5v3h-3v3h-2v-2h3v-3h3v-4h-14v-2h14v-5h-3v-3h-3v-2h2v3h3v3h5z" />
      <path className="pf-art__skin" d="M19 15h6v2h2v6h-2v2h-6v-2h-2v-6h2z" />
      <g className="pf-art__scraps">
        <path className="pf-art__skin" d="M5 6h3v3h-3zM36 5h3v3h-3zM4 34h3v3h-3zM37 35h3v3h-3zM21 39h2v3h-2z" />
      </g>
    </svg>
  );
}
