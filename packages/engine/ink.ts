/**
 * The drawing, as it travels: each stroke is a color index and its points on a
 * 256 x 256 grid, two hex digits per coordinate (`xxyy` per point).
 */
export interface Stroke {
  c: number;
  p: string;
}

/** Pen colors by index; the paper is white. */
export const PENS = ['#14162a', '#e5383b', '#2f6fed', '#2a9d4b', '#f08c1a', '#8a5a2b'] as const;

export const GRID = 255;
const POINT = 4;
/** Ink runs out here, so the whole drawing stays a few KB. Clearing gives it all back. */
export const MAX_POINTS = 2_000;
export const MAX_STROKES = 200;
/** Points one message may carry. */
export const MAX_INK = 120;
export const POINTS = new RegExp(`^(?:[0-9a-f]{${POINT}}){1,${MAX_INK}}$`);

export type InkOp =
  /** Appends points to stroke `stroke` from point `at`; `stroke` is the last stroke or the next new one. */
  | { ink: { stroke: number; at: number; color: number; p: string } }
  /** Keeps the first `trim` strokes: undo drops one, clear drops all. */
  | { trim: number };

const hex = (n: number) => Math.max(0, Math.min(GRID, Math.round(n))).toString(16).padStart(2, '0');
export const encodePoint = (x: number, y: number): string => hex(x) + hex(y);

/** A spot on the grid before rounding. Off the paper it is below 0 or above `GRID`. */
export type Spot = readonly [number, number];

export const pointCount = (strokes: readonly Stroke[]): number =>
  strokes.reduce((n, s) => n + s.p.length / POINT, 0);

/** `[x, y]` of point `i`, or null when the stroke is shorter. */
export function pointAt(p: string, i: number): [number, number] | null {
  if (i < 0 || (i + 1) * POINT > p.length) return null;
  return [parseInt(p.slice(i * POINT, i * POINT + 2), 16), parseInt(p.slice(i * POINT + 2, (i + 1) * POINT), 16)];
}

const offPaper = ([x, y]: Spot) => x < 0 || x > GRID || y < 0 || y > GRID;

/** The part of the straight line from `from` to `to` that is on the paper, or null when none of it is. */
export function onPaper(from: Spot, to: Spot): [Spot, Spot] | null {
  // How far along the line, from 0 to 1, it comes onto the paper and goes off it.
  let enter = 0;
  let leave = 1;
  for (const axis of [0, 1] as const) {
    const by = to[axis] - from[axis];
    if (by === 0) {
      if (from[axis] < 0 || from[axis] > GRID) return null;
      continue;
    }
    const edges = [-from[axis] / by, (GRID - from[axis]) / by];
    enter = Math.max(enter, Math.min(...edges));
    leave = Math.min(leave, Math.max(...edges));
  }
  if (enter > leave) return null;
  const at = (t: number): Spot => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  // An end that is on the paper is given back as it came, not worked out again and a hair off.
  return [enter === 0 ? from : at(enter), leave === 1 ? to : at(leave)];
}

/**
 * The drawing after the finger moves from `from` to `to`. The pen is down only on the paper: a finger that
 * leaves ends its stroke at the edge it crossed, and one that comes back starts a stroke there, in `color`.
 */
export function drag(strokes: readonly Stroke[], color: number, from: Spot, to: Spot): readonly Stroke[] {
  const inked = onPaper(from, to);
  const room = MAX_POINTS - pointCount(strokes);
  if (!inked || room <= 0) return strokes;
  const [start, end] = inked.map(([x, y]) => encodePoint(x, y)) as [string, string];
  if (offPaper(from)) {
    if (strokes.length >= MAX_STROKES) return strokes;
    return [...strokes, { c: color, p: start === end || room === 1 ? start : start + end }];
  }
  // Only a stroke that ends where the finger was is the one it is drawing: a stroke there was no room to start is not.
  const line = strokes.at(-1);
  if (!line?.p.endsWith(encodePoint(...from)) || line.p.endsWith(end)) return strokes;
  return [...strokes.slice(0, -1), { c: line.c, p: line.p + end }];
}

/** The stroke as an SVG `points` list. */
export function svgPoints(p: string): string {
  const out: string[] = [];
  for (let i = 0; i < p.length / POINT; i++) out.push(pointAt(p, i)!.join(','));
  // One point alone draws nothing; doubled, its round caps make a dot.
  return out.length === 1 ? `${out[0]} ${out[0]}` : out.join(' ');
}

/** Applies one op to the drawing in place. Repeats and ops that leave a gap change nothing, so resending is safe. */
export function applyInk(strokes: Stroke[], op: InkOp): void {
  if ('trim' in op) {
    if (op.trim < strokes.length) strokes.length = op.trim;
    return;
  }
  const { stroke, at, color, p } = op.ink;
  const isNew = stroke === strokes.length;
  if (!isNew && stroke !== strokes.length - 1) return;
  if (isNew && strokes.length >= MAX_STROKES) return;
  const have = isNew ? 0 : strokes[stroke]!.p.length / POINT;
  if (at > have) return;
  const room = MAX_POINTS - pointCount(strokes);
  const fresh = p.slice((have - at) * POINT, (have - at + room) * POINT);
  if (!fresh) return;
  if (isNew) strokes.push({ c: color, p: fresh });
  else strokes[stroke]!.p += fresh;
}

/**
 * The ops that turn the drawing the server has into the one on the drawer's phone.
 * The phone sends these until the server's copy matches, so a batch lost on a bad link is sent again.
 */
export function inkOps(server: readonly Stroke[], local: readonly Stroke[]): InkOp[] {
  let keep = 0;
  while (keep < server.length && keep < local.length) {
    const theirs = server[keep]!;
    const mine = local[keep]!;
    const growing = keep === server.length - 1 && mine.p.startsWith(theirs.p);
    if (theirs.c !== mine.c || (theirs.p !== mine.p && !growing)) break;
    keep++;
  }
  const ops: InkOp[] = [];
  if (keep < server.length) ops.push({ trim: keep });
  for (let i = Math.max(keep - 1, 0); i < local.length; i++) {
    const { c, p } = local[i]!;
    const have = i < keep ? server[i]!.p.length : 0;
    for (let from = have; from < p.length; from += MAX_INK * POINT) {
      ops.push({ ink: { stroke: i, at: from / POINT, color: c, p: p.slice(from, from + MAX_INK * POINT) } });
    }
  }
  return ops;
}
