import { useEffect, useRef, useState } from 'react';
import type { GameUi } from '../../engine/game-sdk';
import { AvatarSprite } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface, useMotionAccess, useShake } from '../../engine/client/gestures';
import { HobbyHorse } from './hobby-horse';
import './tap-derby.css';

interface TvView {
  startsAt: number;
  endsAt: number;
  goal: number;
  taps: Record<string, number>;
  finished: string[];
}
interface PadView {
  startsAt: number;
  endsAt: number;
  goal: number;
  taps: number;
  /** 1-based finishing place, 0 while still running. */
  place: number;
  leader: number;
}
type Input = { taps: number };

const SEND_EVERY_MS = 150;
const MAX_BATCH = 12;
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

export const tapDerbyUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const waiting = t < view.startsAt;
    const racers = players.filter((p) => p.id in view.taps);
    const headline = waiting
      ? `Riders ready… ${secondsLeft(view.startsAt, t)}`
      : view.finished.length === 0
        ? 'Mash to gallop!'
        : view.finished.length === Object.keys(view.taps).length
          ? 'Photo finish!'
          : `Last call: ${secondsLeft(view.endsAt, t)}`;
    return (
      <div className="td">
        <div className="td__sky">
          <p className="td__headline">{headline}</p>
        </div>
        <ul className="td__lanes" style={{ '--lanes': racers.length } as React.CSSProperties}>
          {racers.map((p) => {
            const place = view.finished.indexOf(p.id);
            const running = !waiting && place < 0 && view.taps[p.id]! > 0;
            const action = place >= 0 ? 'win' : running ? 'runRight' : waiting ? 'ready' : 'idle';
            return (
              <li key={p.id} className="td__lane" style={{ '--player': p.color } as React.CSSProperties}>
                <span className="td__name">{p.name}</span>
                <span className="td__track">
                  <span
                    className={`td__horse${running ? ' td__horse--running' : ''}`}
                    style={{ '--run': view.taps[p.id]! / view.goal } as React.CSSProperties}
                  >
                    <span className="td__mount">
                      <HobbyHorse part="stick" className="td__steed" />
                      <AvatarSprite className="td__avatar" avatar={p.avatar} action={action} play label={p.name} />
                      <HobbyHorse part="head" className="td__steed" />
                    </span>
                  </span>
                </span>
                <span className={`td__place${place >= 0 ? ' td__place--in' : ''}`}>
                  {place >= 0 ? ORDINALS[place] : ''}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  },

  Pad({ view, me, send, now }) {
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
    const home = view.place > 0;
    const over = t >= view.endsAt;
    const racing = !waiting && !home && !over;
    const gallop = () => {
      pending.current++;
      setLocal((n) => n + 1);
      navigator.vibrate?.(8);
    };
    // A jolt of the phone is one stride, the same as a tap; phones without motion access just tap.
    useShake(gallop, racing);
    const canShake = useMotionAccess() === 'granted';
    // Only the server says a horse is home: taps it did not count leave the phone one short.
    const shown = home ? view.goal : Math.min(local, view.goal - 1);
    const big = waiting ? secondsLeft(view.startsAt, t) : home ? ORDINALS[view.place - 1] : `${shown}%`;
    const hint = waiting
      ? 'Riders ready…'
      : home
        ? 'You made it home!'
        : over
          ? 'Race over!'
          : view.leader >= view.goal
            ? `Hurry! ${secondsLeft(view.endsAt, t)}s left`
            : canShake
              ? 'Tap or shake to gallop!'
              : 'Tap anywhere to gallop!';
    return (
      <GestureSurface className={`td-pad${home ? ' td-pad--home' : ''}`} disabled={!racing} onPress={gallop}>
        <span className={`td-pad__rider${racing ? ' td-pad__rider--running' : ''}`}>
          <HobbyHorse part="stick" className="td__steed" />
          <AvatarSprite
            className="td__avatar"
            avatar={me.avatar}
            action={home ? 'win' : racing ? 'runRight' : waiting ? 'ready' : 'idle'}
            play
          />
          <HobbyHorse part="head" className="td__steed" />
        </span>
        <span className="td-pad__big">{big}</span>
        <span className="td-pad__hint">{hint}</span>
        <span className="td-pad__track">
          <span className="td-pad__fill" style={{ width: `${(shown / view.goal) * 100}%` }} />
        </span>
      </GestureSurface>
    );
  },
};
