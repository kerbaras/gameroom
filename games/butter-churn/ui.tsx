import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '../../shared/game-sdk';
import type { Action } from '../../shared/avatar';
import { AvatarSprite } from '../../client/avatar';
import { useTicker } from '../../client/clock';
import { GestureSurface, SHAKE_MIN, useMotionAccess, useShake } from '../../client/gestures';
import { Crown, Jar } from './art';
import './butter-churn.css';

interface TvView {
  startsAt: number;
  endsAt: number;
  butter: Record<string, number>;
}
interface PadView {
  startsAt: number;
  endsAt: number;
  grams: number;
  best: number;
}
type Input = { grams: number };

const SEND_EVERY_MS = 150;
const MAX_BATCH = 60;
/** A jar this full of butter is drawn full. */
const FULL_JAR = 500;
/** Grams a second at which a jar is drawn churning, then wild. */
const WILD_RATE = 14;
const RATE_WINDOW_MS = 700;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/** A jolt makes one to three grams by how hard it was. A tap makes one and a swipe two: its press, then its stroke. */
const gramsFor = (force: number) => Math.max(1, Math.min(3, Math.floor(force / SHAKE_MIN)));

/** Grams a second each player made over the last moment, from the views as they arrived. */
function useRates(butter: Record<string, number>, t: number): Record<string, number> {
  const seen = useRef<Array<{ t: number; butter: Record<string, number> }>>([]);
  useEffect(() => {
    seen.current.push({ t, butter });
    while (seen.current.length > 1 && t - seen.current[0]!.t > RATE_WINDOW_MS) seen.current.shift();
  });
  const then = seen.current[0];
  if (!then || t <= then.t) return {};
  return Object.fromEntries(
    Object.entries(butter).map(([id, grams]) => [id, ((grams - (then.butter[id] ?? grams)) * 1000) / (t - then.t)]),
  );
}

export const butterChurnUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const waiting = t < view.startsAt;
    const over = t >= view.endsAt;
    const rates = useRates(view.butter, t);
    const churners = players.filter((p) => p.id in view.butter);
    const best = Math.max(0, ...Object.values(view.butter));
    const headline = waiting ? 'Get ready to shake!' : over ? 'Butter’s ready!' : 'Shake! Shake! Shake!';
    return (
      <div className="bc" data-state={waiting ? 'ready' : over ? 'over' : 'churning'}>
        <h1 className="bc__logo">
          <span>Butter</span> <span>Churn</span>
        </h1>
        <p className="bc__clock" data-testid="bc-clock">
          {waiting ? secondsLeft(view.startsAt, t) : secondsLeft(view.endsAt, t)}
        </p>
        <p className="bc__headline">{headline}</p>
        <ul className="bc__table" style={{ '--seats': churners.length } as CSSProperties}>
          {churners.map((p) => {
            const grams = view.butter[p.id]!;
            const rate = over ? 0 : (rates[p.id] ?? 0);
            const leads = best > 0 && grams === best;
            const pace = rate >= WILD_RATE ? 'wild' : rate > 0 ? 'churning' : 'calm';
            const action: Action = waiting ? 'ready' : over ? (leads ? 'win' : 'lose') : rate > 0 ? 'shake' : 'idle';
            return (
              <li
                key={p.id}
                className={`bc__seat bc__seat--${pace}`}
                style={{ '--player': p.color } as CSSProperties}
                data-testid="bc-seat"
                data-grams={grams}
              >
                <span className="bc__pair">
                  <span className="bc__score">
                    <Crown on={leads} />
                    <span className="bc__grams">{grams} g</span>
                  </span>
                  <AvatarSprite className="bc__avatar" avatar={p.avatar} action={action} play label={p.name} />
                  <span className="bc__jar">
                    <Jar butter={grams / FULL_JAR} />
                  </span>
                </span>
                <span className="bc__name">
                  {p.glyph} {p.name}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker();
    // Grams not yet sent; `local` runs ahead of the server so the count moves with the hand.
    const pending = useRef(0);
    const [local, setLocal] = useState(view.grams);
    useEffect(() => setLocal((n) => Math.max(n, view.grams)), [view.grams]);
    // `send` changes identity whenever a view arrives; the timer must not restart with it.
    const sendRef = useRef(send);
    sendRef.current = send;
    useEffect(() => {
      const id = window.setInterval(() => {
        const grams = Math.min(pending.current, MAX_BATCH);
        if (!grams) return;
        pending.current -= grams;
        sendRef.current({ grams });
      }, SEND_EVERY_MS);
      return () => clearInterval(id);
    }, []);

    const t = now();
    const waiting = t < view.startsAt;
    const over = t >= view.endsAt;
    const churning = !waiting && !over;
    const churn = (grams: number) => {
      pending.current += grams;
      setLocal((n) => n + grams);
      navigator.vibrate?.(8);
    };
    useShake((force) => churn(gramsFor(force)), churning);
    const canShake = useMotionAccess() === 'granted';
    const hint = waiting
      ? 'Get ready…'
      : over
        ? 'Time! Weighing the butter…'
        : canShake
          ? 'Shake as hard as you can!'
          : 'Swipe up and down as fast as you can!';
    return (
      <GestureSurface
        className="bc-pad"
        aria-label="Swipe or tap to churn"
        data-state={waiting ? 'ready' : over ? 'over' : 'churning'}
        disabled={!churning}
        onPress={() => churn(1)}
        onStroke={() => churn(1)}
      >
        <span className="bc-pad__big" data-testid="bc-grams">
          {waiting ? secondsLeft(view.startsAt, t) : `${local} g`}
        </span>
        <span className="bc-pad__hint">{hint}</span>
        {/* Motion can read as granted on a device with no sensor, so the fallback is always named. */}
        {churning && canShake && <span className="bc-pad__alt">Swiping or tapping churns too</span>}
        <span className="bc-pad__track">
          <span
            className="bc-pad__fill"
            style={{ width: `${waiting ? 100 : (Math.max(0, view.endsAt - t) / (view.endsAt - view.startsAt)) * 100}%` }}
          />
        </span>
      </GestureSurface>
    );
  },
};
