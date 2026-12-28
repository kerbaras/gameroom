import { useEffect, useRef, useState } from 'react';
import type { GameUi } from '../../shared/game-sdk';
import { useTicker } from '../../client/clock';
import './count-up.css';

interface TvView {
  startsAt: number;
  endsAt: number;
  taps: Record<string, number>;
}
interface PadView {
  startsAt: number;
  endsAt: number;
  taps: number;
}
type Input = { taps: number };

const SEND_EVERY_MS = 150;
const MAX_BATCH = 12;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

export const countUpUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const waiting = t < view.startsAt;
    const most = Math.max(1, ...Object.values(view.taps));
    return (
      <div className="cu">
        <p className="cu__clock">
          {waiting ? `Get ready… ${secondsLeft(view.startsAt, t)}` : `Tap! ${secondsLeft(view.endsAt, t)}`}
        </p>
        <ul className="cu__bars">
          {players
            .filter((p) => p.id in view.taps)
            .map((p) => (
              <li key={p.id} style={{ '--player': p.color } as React.CSSProperties}>
                <span className="cu__name">
                  {p.glyph} {p.name}
                </span>
                <span className="cu__track">
                  <span className="cu__fill" style={{ width: `${(view.taps[p.id]! / most) * 100}%` }} />
                </span>
                <span className="cu__count">{view.taps[p.id]}</span>
              </li>
            ))}
        </ul>
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker();
    // Taps not yet sent, and taps sent that the server has not shown back yet.
    const pending = useRef(0);
    const [local, setLocal] = useState(view.taps);
    useEffect(() => setLocal((n) => Math.max(n, view.taps)), [view.taps]);
    useEffect(() => {
      const id = window.setInterval(() => {
        const taps = Math.min(pending.current, MAX_BATCH);
        if (!taps) return;
        pending.current -= taps;
        send({ taps });
      }, SEND_EVERY_MS);
      return () => clearInterval(id);
    }, [send]);

    const t = now();
    const waiting = t < view.startsAt;
    const over = t >= view.endsAt;
    return (
      <button
        className="cu-pad"
        disabled={waiting || over}
        onPointerDown={() => {
          pending.current++;
          setLocal((n) => n + 1);
          navigator.vibrate?.(8);
        }}
      >
        <span className="cu-pad__count">{waiting ? secondsLeft(view.startsAt, t) : local}</span>
        <span className="cu-pad__hint">{waiting ? 'Get ready…' : over ? 'Time!' : 'Tap anywhere, fast!'}</span>
      </button>
    );
  },
};
