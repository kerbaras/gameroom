import { memo } from 'react';
import { GRID, PENS, svgPoints, type Stroke } from '../ink';
import './drawing.css';

const Line = memo(function Line({ c, p }: Stroke) {
  return <polyline points={svgPoints(p)} stroke={PENS[c]} />;
});

/** What a player drew with a `draw`, filling the square it is put in. */
export function Drawing({ strokes }: { strokes: readonly Stroke[] }) {
  return (
    <svg className="drawing" viewBox={`0 0 ${GRID} ${GRID}`} aria-hidden="true">
      {strokes.map((s, i) => (
        <Line key={i} c={s.c} p={s.p} />
      ))}
    </svg>
  );
}
