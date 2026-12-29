import { useEffect, useRef, useState } from 'react';
import type { GameUi } from '../../shared/game-sdk';
import { useTicker } from '../../client/clock';
import { GestureSurface } from '../../client/gestures';
import chick from './assets/chick.png';
import dog from './assets/dog.png';
import frog from './assets/frog.png';
import monkey from './assets/monkey.png';
import owl from './assets/owl.png';
import panda from './assets/panda.png';
import penguin from './assets/penguin.png';
import pig from './assets/pig.png';
import './count-up.css';

const ANIMALS = [dog, panda, frog, pig, monkey, penguin, owl, chick];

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
    const racers = players.filter((p) => p.id in view.taps);
    const most = Math.max(1, ...Object.values(view.taps));
    return (
      <div className="cu">
        <p className="cu__clock">
          {waiting ? `Get ready… ${secondsLeft(view.startsAt, t)}` : `Tap! ${secondsLeft(view.endsAt, t)}`}
        </p>
        <ul className="cu__bars" style={{ '--rows': racers.length } as React.CSSProperties}>
          {racers.map((p, i) => (
            <li
              key={p.id}
              style={{ '--player': p.color, '--cu-animal': `url(${ANIMALS[i % ANIMALS.length]})` } as React.CSSProperties}
            >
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
    // `send` changes identity whenever a view arrives; the timer must not restart with it.
    const sendRef = useRef(send);
    sendRef.current = send;
    useEffect(() => {
      const id = window.setInterval(() => {
        const taps = Math.min(pending.current, MAX_BATCH);
        if (!taps) return;
        pending.current -= taps;
        sendRef.current({ taps });
      }, SEND_EVERY_MS);
      return () => clearInterval(id);
    }, []);

    const t = now();
    const waiting = t < view.startsAt;
    const over = t >= view.endsAt;
    return (
      <GestureSurface
        className="cu-pad"
        disabled={waiting || over}
        onPress={() => {
          pending.current++;
          setLocal((n) => n + 1);
          navigator.vibrate?.(8);
        }}
      >
        <span className="cu-pad__count">{waiting ? secondsLeft(view.startsAt, t) : local}</span>
        <span className="cu-pad__hint">{waiting ? 'Get ready…' : over ? 'Time!' : 'Tap anywhere, fast!'}</span>
      </GestureSurface>
    );
  },
};
