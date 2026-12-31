import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Drawing } from './client/drawing';
import { GRID, inkOps, MAX_POINTS, MAX_STROKES, encodePoint, PENS, pointAt, pointCount, type InkOp, type Stroke } from './ink';

/** New points leave the phone this often, one batch at a time. */
const SEND_EVERY_MS = 250;
/** A batch the server has not answered by now is taken as lost and sent again. */
const RESEND_MS = 2_000;
/** Grid units a finger must travel before the stroke gets another point. */
const MIN_STEP = 3;
const SWIPE_PX = 30;
const HOLD_MS = 600;

/** A sheet of paper, a tray of pens to swipe through, and an undo that clears the sheet when it is held. */
export function DrawSurface({ label, drawing, disabled, send }: {
  label: string;
  /** What the server has. A phone that reloads goes on from it. */
  drawing: Stroke[];
  disabled: boolean;
  send: (op: InkOp) => void;
}) {
  // The phone's own copy is what the drawer sees: no waiting for the server between finger and line.
  const [strokes, setStrokes] = useState(drawing);
  const [pen, setPen] = useState(0);
  const down = useRef(false);
  const swipedFrom = useRef<number | null>(null);
  const held = useRef<number | undefined>(undefined);
  const cleared = useRef(false);

  // Stop and wait: send what the server's copy lacks, then hold until it answers or the batch is given up as lost.
  const sync = useRef({ local: strokes, server: drawing, send, sentAt: 0 });
  useEffect(() => {
    sync.current = { ...sync.current, local: strokes, send };
  }, [strokes, send]);
  useEffect(() => {
    sync.current = { ...sync.current, server: drawing, sentAt: 0 };
  }, [drawing]);
  useEffect(() => {
    if (disabled) return;
    const id = window.setInterval(() => {
      const { local, server, send, sentAt } = sync.current;
      if (sentAt && Date.now() - sentAt < RESEND_MS) return;
      const ops = inkOps(server, local);
      if (!ops.length) return;
      ops.forEach((op) => send(op));
      sync.current.sentAt = Date.now();
    }, SEND_EVERY_MS);
    return () => clearInterval(id);
  }, [disabled]);
  useEffect(() => () => clearTimeout(held.current), []);

  const inkLeft = 1 - Math.max(pointCount(strokes) / MAX_POINTS, strokes.length / MAX_STROKES);
  const dry = inkLeft <= 0;

  const pointOf = (e: PointerEvent<HTMLElement>): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    const on = (v: number) => Math.max(0, Math.min(GRID, Math.round(v * GRID)));
    return [on((e.clientX - box.left) / box.width), on((e.clientY - box.top) / box.height)];
  };

  return (
    <div className="controller__draw">
      <div
        className="controller__paper"
        data-testid="controller-paper"
        aria-label={label}
        onPointerDown={(e) => {
          if (dry || disabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          down.current = true;
          const [x, y] = pointOf(e);
          setStrokes((all) => [...all, { c: pen, p: encodePoint(x, y) }]);
        }}
        onPointerMove={(e) => {
          if (!down.current) return;
          const [x, y] = pointOf(e);
          setStrokes((all) => {
            const line = all.at(-1);
            if (!line || pointCount(all) >= MAX_POINTS) return all;
            const [lastX, lastY] = pointAt(line.p, line.p.length / 4 - 1)!;
            if (Math.hypot(x - lastX, y - lastY) < MIN_STEP) return all;
            return [...all.slice(0, -1), { c: line.c, p: line.p + encodePoint(x, y) }];
          });
        }}
        onPointerUp={() => (down.current = false)}
        onPointerCancel={() => (down.current = false)}
      >
        <Drawing strokes={strokes} />
      </div>
      <div className="controller__tools">
        <div
          className="controller__tray"
          data-testid="controller-tray"
          aria-label="Pen color: swipe to change"
          onPointerDown={(e) => {
            swipedFrom.current = e.clientX;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerUp={(e) => {
            const by = e.clientX - (swipedFrom.current ?? e.clientX);
            if (Math.abs(by) >= SWIPE_PX) setPen((at) => (at + (by < 0 ? 1 : -1) + PENS.length) % PENS.length);
          }}
        >
          {PENS.map((color, i) => (
            <i key={color} className={i === pen ? 'on' : undefined} style={{ background: color }} />
          ))}
          <span className="controller__ink" role="img" aria-label={`${Math.round(inkLeft * 100)}% ink left`}>
            <span style={{ width: `${inkLeft * 100}%`, background: PENS[pen] }} />
          </span>
        </div>
        <button
          className="controller__undo"
          disabled={disabled || !strokes.length}
          onPointerDown={() => {
            cleared.current = false;
            held.current = window.setTimeout(() => {
              cleared.current = true;
              setStrokes([]);
              navigator.vibrate?.(30);
            }, HOLD_MS);
          }}
          onPointerUp={() => clearTimeout(held.current)}
          onPointerLeave={() => clearTimeout(held.current)}
          onPointerCancel={() => clearTimeout(held.current)}
          onContextMenu={(e) => e.preventDefault()}
          onClick={() => {
            if (!cleared.current) setStrokes((all) => all.slice(0, -1));
          }}
        >
          {dry ? 'Out of ink! Hold to clear' : 'Undo · hold to clear'}
        </button>
      </div>
    </div>
  );
}
