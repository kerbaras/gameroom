import { describe, expect, it } from 'vitest';
import { applyInk, encodePoint, inkOps, MAX_INK, MAX_POINTS, pointCount, svgPoints, type Stroke } from './ink';

const line = (points: number, from = 0) =>
  Array.from({ length: points }, (_, i) => encodePoint((from + i) % 256, 7)).join('');

describe('ink', () => {
  it('appends to the last stroke, starts the next one, and ignores repeats and gaps', () => {
    const strokes: Stroke[] = [];
    applyInk(strokes, { ink: { stroke: 0, at: 0, color: 1, p: line(3) } });
    applyInk(strokes, { ink: { stroke: 0, at: 3, color: 1, p: line(2, 3) } });
    expect(strokes).toEqual([{ c: 1, p: line(5) }]);

    applyInk(strokes, { ink: { stroke: 0, at: 0, color: 1, p: line(3) } }); // sent twice
    applyInk(strokes, { ink: { stroke: 0, at: 9, color: 1, p: line(2, 9) } }); // a batch before it was lost
    applyInk(strokes, { ink: { stroke: 2, at: 0, color: 1, p: line(2) } }); // stroke 1 never arrived
    expect(strokes).toEqual([{ c: 1, p: line(5) }]);

    applyInk(strokes, { ink: { stroke: 0, at: 3, color: 1, p: line(4, 3) } }); // overlaps what is there
    expect(strokes).toEqual([{ c: 1, p: line(7) }]);

    applyInk(strokes, { ink: { stroke: 1, at: 0, color: 2, p: line(1) } });
    applyInk(strokes, { trim: 1 });
    expect(strokes).toEqual([{ c: 1, p: line(7) }]);
    applyInk(strokes, { trim: 0 });
    expect(strokes).toEqual([]);
  });

  it('runs out of ink at the cap', () => {
    const strokes: Stroke[] = [];
    for (let at = 0; at < MAX_POINTS + MAX_INK; at += MAX_INK) {
      applyInk(strokes, { ink: { stroke: 0, at, color: 0, p: line(MAX_INK, at) } });
    }
    expect(pointCount(strokes)).toBe(MAX_POINTS);
    applyInk(strokes, { ink: { stroke: 1, at: 0, color: 0, p: line(1) } });
    expect(strokes).toHaveLength(1);
  });

  it('works out what the server is missing, whatever was lost on the way', () => {
    const local: Stroke[] = [
      { c: 0, p: line(4) },
      { c: 2, p: line(MAX_INK + 5) },
    ];
    const cases: Stroke[][] = [
      [],
      [{ c: 0, p: line(2) }],
      [{ c: 0, p: line(4) }],
      [{ c: 0, p: line(4) }, { c: 2, p: line(30) }],
      [{ c: 0, p: line(4) }, { c: 2, p: line(MAX_INK + 5) }, { c: 1, p: line(3) }], // an undo was lost
      [{ c: 3, p: line(9) }, { c: 3, p: line(9) }], // a clear was lost
      [{ c: 0, p: line(2) }, { c: 2, p: line(30) }], // a stroke's tail was lost before the next began
    ];
    for (const server of cases) {
      const copy = structuredClone(server);
      for (const op of inkOps(copy, local)) applyInk(copy, op);
      expect(copy).toEqual(local);
    }
    expect(inkOps(local, local)).toEqual([]);
    expect(inkOps(local, [])).toEqual([{ trim: 0 }]);
  });

  it('draws a single point as a dot', () => {
    expect(svgPoints(encodePoint(10, 255))).toBe('10,255 10,255');
    expect(svgPoints(encodePoint(0, 1) + encodePoint(2, 3))).toBe('0,1 2,3');
  });
});
