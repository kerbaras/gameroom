import { useMemo } from 'react';
import { colors } from '@tapup/engine/avatar';
import { Art, WHITE, X } from '@tapup/engine/avatar/pixel';
import { pixelPaths } from '@tapup/engine/client/pixel-art';

/**
 * The sprite kit's balloon (`balloon` in `packages/engine/sprites`), drawn here at every size so it can grow a pixel
 * at a time: the same ink outline, shaded side, highlight and knot, in the player's avatar colours.
 */

/** The balloon's box: 44 pixels wide like an avatar, with the knot at the bottom centre. */
const W = 44;
const H = 60;
const KNOT_Y = 49;
/** Half its width in pixels, limp and about to burst. The kit's own balloon is 11. */
export const LIMP = 3;
export const TAUT = 19;
/** Where the box is in the sprite cell. */
const LEFT = X - W / 2;
const TOP = 6;

/** Half the width of each row of an ellipse `rx` by `ry` pixels, top to bottom. */
const halves = (rx: number, ry: number) =>
  Array.from({ length: ry * 2 }, (_, i) => Math.max(1, Math.round(rx * Math.sqrt(1 - ((i + 0.5 - ry) / ry) ** 2))));

function balloonPaths(r: number, color: number) {
  const [, main, shade] = colors[color]!;
  const art = new Art();
  art.origin(X, TOP + KNOT_Y);
  const { rect } = art;
  const ry = Math.round(r * 1.15);
  const body = halves(r, ry);
  const top = -ry * 2;
  body.forEach((half, i) => rect(-half, top + i, half * 2, 1, shade));
  // As on the kit's balloon, the shaded side is what the lit one, moved up and to the left, leaves uncovered.
  const dx = Math.max(1, Math.round(r / 8));
  const dy = Math.max(1, Math.round(r / 5));
  body.forEach((half, i) => {
    const lit = body[i + dy];
    if (lit) rect(-half, top + i, Math.min(half, lit - dx) + half, 1, main);
  });
  rect(-2, 0, 4, 2, shade);
  art.outline();
  if (r >= 5) {
    const x = -Math.round(r * 0.64);
    const y = top + Math.round(ry * 0.36);
    const thick = Math.max(1, Math.round(r / 5.5));
    rect(x, y, Math.round(r * 0.45), thick, WHITE);
    rect(x - 1, y + thick, thick, thick, WHITE);
  }
  return pixelPaths(art.pixels, LEFT, TOP);
}

/** A balloon on its string. `full` is how much of its air it holds, 0 to 1; `color` is an avatar colour index. */
export function Balloon({ full, color, className }: { full: number; color: number; className?: string }) {
  const r = LIMP + Math.round(Math.max(0, Math.min(1, full)) * (TAUT - LIMP));
  const art = useMemo(() => balloonPaths(r, color), [r, color]);
  return (
    <svg className={className} viewBox={`0 0 ${W} ${H}`} shapeRendering="crispEdges" aria-hidden data-size={r}>
      <path className="pf-art__string" d="M21 52h1v2h1v3h-1v3h-1v-3h1v-3h-1z" />
      {art.map(({ fill, d }) => (
        <path key={fill} fill={fill} d={d} />
      ))}
    </svg>
  );
}
