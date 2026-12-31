import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Drawing } from './client/drawing';
import { drag, GRID, inkOps, MAX_POINTS, MAX_STROKES, encodePoint, PENS, pointCount, type InkOp, type Spot, type Stroke } from './ink';

/** New points leave the phone this often, one batch at a time. */
const SEND_EVERY_MS = 250;
/** A batch the server has not answered by now is taken as lost and sent again. */
const RESEND_MS = 2_000;
/** Grid units a finger must travel before the stroke gets another point. */
const MIN_STEP = 3;
const SWIPE_PX = 30;
const HOLD_MS = 600;

const onSheet = ([x, y]: Spot) => x >= 0 && x <= GRID && y >= 0 && y <= GRID;

/** A sheet of paper, a tray of pens to tap or swipe through, and an undo that clears the sheet when it is held. */
export function DrawSurface({ label, drawing, disabled, send }: {
  label: string;
  /** What the server has. A phone that reloads goes on from it. */
  drawing: Stroke[];
  disabled: boolean;
  send: (op: InkOp) => void;
}) {
  // The phone's own copy is what the drawer sees: no waiting for the server between finger and line.
  const [strokes, setStrokes] = useState<readonly Stroke[]>(drawing);
  const [pen, setPen] = useState(0);
  // The one finger that draws, and where it last left a point or was off the paper. Any other touch is a palm.
  const finger = useRef<{ id: number; at: Spot } | null>(null);
  const pressed = useRef(false);
  const swipedFrom = useRef<number | null>(null);
  const held = useRef<number | undefined>(undefined);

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

  const spotOf = (e: PointerEvent<HTMLElement>): Spot => {
    const box = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * GRID, ((e.clientY - box.top) / box.height) * GRID];
  };
  const lift = (e: PointerEvent<HTMLElement>) => {
    if (finger.current?.id === e.pointerId) finger.current = null;
  };
  const release = () => {
    clearTimeout(held.current);
    pressed.current = false;
  };
  const undo = () => setStrokes((all) => all.slice(0, -1));

  return (
    <div className="controller__draw">
      <div className="controller__sheet">
        <div
          className="controller__paper"
          data-testid="controller-paper"
          aria-label={label}
          onPointerDown={(e) => {
            if (dry || disabled || finger.current) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            const at = spotOf(e);
            finger.current = { id: e.pointerId, at };
            setStrokes((all) => [...all, { c: pen, p: encodePoint(...at) }]);
          }}
          onPointerMove={(e) => {
            if (finger.current?.id !== e.pointerId) return;
            const from = finger.current.at;
            const to = spotOf(e);
            if (onSheet(from) && onSheet(to) && Math.hypot(to[0] - from[0], to[1] - from[1]) < MIN_STEP) return;
            finger.current.at = to;
            setStrokes((all) => drag(all, pen, from, to));
          }}
          onPointerUp={lift}
          onPointerCancel={lift}
        >
          <Drawing strokes={strokes} />
        </div>
      </div>
      <div className="controller__tools">
        <div
          className="controller__tray"
          data-testid="controller-tray"
          aria-label="Pen color: tap one, or swipe to change"
          onPointerDown={(e) => {
            swipedFrom.current = e.clientX;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerUp={(e) => {
            const by = e.clientX - (swipedFrom.current ?? e.clientX);
            if (Math.abs(by) >= SWIPE_PX) return setPen((at) => (at + (by < 0 ? 1 : -1) + PENS.length) % PENS.length);
            // A tap picks the pen it is nearest to: the pens are small, and a thumb is not.
            const pens = [...e.currentTarget.querySelectorAll('i')].map((el) => el.getBoundingClientRect());
            const off = pens.map(({ left, top, width, height }) => Math.hypot(left + width / 2 - e.clientX, top + height / 2 - e.clientY));
            setPen(off.indexOf(Math.min(...off)));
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
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            pressed.current = true;
            held.current = window.setTimeout(() => {
              pressed.current = false;
              setStrokes([]);
              navigator.vibrate?.(30);
            }, HOLD_MS);
          }}
          // Not on the click: the browser gives none for a tap that lands just after a quick stroke.
          onPointerUp={(e) => {
            clearTimeout(held.current);
            const box = e.currentTarget.getBoundingClientRect();
            const on = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
            if (pressed.current && on) undo();
            pressed.current = false;
          }}
          onPointerLeave={release}
          onPointerCancel={release}
          onContextMenu={(e) => e.preventDefault()}
          // A click with no pointer behind it is a keyboard's or a screen reader's.
          onClick={(e) => {
            if (e.detail === 0) undo();
          }}
        >
          {dry ? 'Out of ink! Hold to clear' : 'Undo · hold to clear'}
        </button>
      </div>
    </div>
  );
}
