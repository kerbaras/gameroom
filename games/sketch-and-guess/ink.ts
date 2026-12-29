/**
 * The drawing, as it travels: each stroke is a color index and its points on a
 * 256 x 256 grid, two hex digits per coordinate (`xxyy` per point).
 */
export interface Stroke {
  c: number;
  p: string;
}

/** Pen colors by index; the paper is white. */
export const COLORS = ['#14162a', '#e5383b', '#2f6fed', '#2a9d4b', '#f08c1a', '#8a5a2b'] as const;

export const GRID = 255;
const POINT = 4;
/** Ink runs out here, so the whole drawing stays a few KB. Clearing gives it all back. */
export const MAX_POINTS = 2_000;
export const MAX_STROKES = 200;
/** Points one message may carry. */
export const MAX_BATCH = 120;
export const POINTS = new RegExp(`^(?:[0-9a-f]{${POINT}}){1,${MAX_BATCH}}$`);

export type InkOp =
  /** Appends points to stroke `stroke` from point `at`; `stroke` is the last stroke or the next new one. */
  | { ink: { stroke: number; at: number; color: number; p: string } }
  /** Keeps the first `trim` strokes: undo drops one, clear drops all. */
  | { trim: number };

const hex = (n: number) => Math.max(0, Math.min(GRID, Math.round(n))).toString(16).padStart(2, '0');
export const encodePoint = (x: number, y: number): string => hex(x) + hex(y);

export const pointCount = (strokes: readonly Stroke[]): number =>
  strokes.reduce((n, s) => n + s.p.length / POINT, 0);

/** `[x, y]` of point `i`, or null when the stroke is shorter. */
export function pointAt(p: string, i: number): [number, number] | null {
  if (i < 0 || (i + 1) * POINT > p.length) return null;
  return [parseInt(p.slice(i * POINT, i * POINT + 2), 16), parseInt(p.slice(i * POINT + 2, (i + 1) * POINT), 16)];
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
    for (let from = have; from < p.length; from += MAX_BATCH * POINT) {
      ops.push({ ink: { stroke: i, at: from / POINT, color: c, p: p.slice(from, from + MAX_BATCH * POINT) } });
    }
  }
  return ops;
}
