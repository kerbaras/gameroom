import { describe, expect, it } from 'vitest';
import { applyInk, drag, encodePoint, GRID, MAX_STROKES, inkOps, MAX_INK, MAX_POINTS, pointCount, svgPoints, type Stroke } from './ink';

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

describe('drag', () => {
  const line: readonly Stroke[] = [{ c: 2, p: encodePoint(100, 100) }];

  it('adds to the stroke while the finger stays on the paper', () => {
    expect(drag(line, 0, [100, 100], [150, 120])).toEqual([{ c: 2, p: encodePoint(100, 100) + encodePoint(150, 120) }]);
  });

  it('ends the stroke on the edge the finger crosses, not along it', () => {
    const left = drag(line, 0, [100, 100], [300, 100]);
    expect(left).toEqual([{ c: 2, p: encodePoint(100, 100) + encodePoint(GRID, 100) }]);
    expect(drag(left, 0, [300, 100], [300, 200])).toBe(left);
  });

  it('starts a stroke in the pen in hand where the finger comes back', () => {
    expect(drag(line, 4, [300, 200], [205, 200])).toEqual([...line, { c: 4, p: encodePoint(GRID, 200) + encodePoint(205, 200) }]);
  });

  it('keeps drawing after the finger comes back, wherever on the grid it lands', () => {
    const to = [0.1 + 0.2 + 100.2, 7.5] as const;
    const back = drag([], 0, [-3, 7.5], to);
    expect(drag(back, 0, to, [150, 7.5])).toEqual([{ c: 0, p: encodePoint(0, 7.5) + encodePoint(...to) + encodePoint(150, 7.5) }]);
  });

  it('inks only the part on the paper of a move from one side to the other', () => {
    expect(drag([], 1, [-50, 40], [GRID + 50, 40])).toEqual([{ c: 1, p: encodePoint(0, 40) + encodePoint(GRID, 40) }]);
    expect(drag([], 1, [-10, 15], [15, -10])).toEqual([{ c: 1, p: encodePoint(0, 5) + encodePoint(5, 0) }]);
    expect(drag([], 1, [-10, 2], [2, -10])).toEqual([]);
  });

  it('stays within the points and the strokes a drawing may hold', () => {
    const full = [{ c: 0, p: encodePoint(1, 1).repeat(MAX_POINTS) }];
    expect(drag(full, 0, [1, 1], [9, 9])).toBe(full);
    const many = Array.from({ length: MAX_STROKES }, () => ({ c: 0, p: encodePoint(1, 1) }));
    expect(drag(many, 0, [-9, 9], [9, 9])).toBe(many);
    // The stroke that could not start is not drawn on from the last one's end either.
    expect(drag(many, 0, [9, 9], [40, 9])).toBe(many);
  });
});
