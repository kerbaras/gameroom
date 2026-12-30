import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Player } from '@tapup/shared/protocol';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface, SHAKE_MIN, useMotionAccess, useShake } from '@tapup/engine/client/gestures';
import { CueSprite, EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { effectClips } from '@tapup/engine/sprites';
import { Animal, Churn } from './art';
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
/** The grams at which a churn is drawn heaped full. */
const FULL_CHURN = 500;
/** Grams a second at which a churn is drawn going wild. */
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

type Pace = 'calm' | 'churning' | 'wild';

/** Cream flying out of a churn: the same one-shot over and over for as long as it is mounted. */
function Spray({ pace }: { pace: Exclude<Pace, 'calm'> }) {
  const name = pace === 'wild' ? 'splash' : 'foam';
  const [round, setRound] = useState(0);
  // On the clip's own time, not `onDone`: with reduced motion that comes at once, and replaying from it never rests.
  useEffect(() => {
    const length = effectClips[name].frames.reduce((sum, { ms }) => sum + ms, 0);
    const timer = window.setInterval(() => setRound((n) => n + 1), length);
    return () => window.clearInterval(timer);
  }, [name]);
  return <EffectSprite key={`${name}${round}`} className="bc__spray" name={name} />;
}

function Churner({ player, grams, pace, action, leads, won }: { player: Player; grams: number; pace: Pace; action: Action; leads: boolean; won: boolean }) {
  return (
    <li className={`bc__seat bc__seat--${pace}`} style={{ '--player': player.color } as CSSProperties} data-testid="bc-seat" data-grams={grams}>
      <span className="bc__pair">
        <span className="bc__score">
          <span className="bc__trophy" data-on={leads}>
            <PropSprite name="trophy" play={leads} />
          </span>
          <span className="bc__grams">{grams} g</span>
        </span>
        <AvatarSprite className="bc__avatar" avatar={player.avatar} action={action} play label={player.name} />
        <span className="bc__barrel">
          {pace !== 'calm' && <Spray pace={pace} />}
          <Churn butter={grams / FULL_CHURN} />
        </span>
        {won && <EffectSprite className="bc__confetti" name="confetti" />}
      </span>
      <span className="bc__name">
        {player.glyph} {player.name}
      </span>
    </li>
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
      <div
        className="bc"
        style={{ '--seats': churners.length, '--odd': churners.length % 2 } as CSSProperties}
        data-state={waiting ? 'ready' : over ? 'over' : 'churning'}
      >
        <Animal name="bluebird" className="bc__animal--bird" />
        <Animal name="tabby" className="bc__animal--tabby" />
        <Animal name="chick" className="bc__animal--chick" />
        <Animal name="chick" className="bc__animal--chick-far" />
        <h1 className="bc__logo">
          <span>Butter</span> <span>Churn</span>
        </h1>
        <p className="bc__clock" data-testid="bc-clock">
          {waiting ? secondsLeft(view.startsAt, t) : secondsLeft(view.endsAt, t)}
        </p>
        <p className="bc__headline">{headline}</p>
        <ul className="bc__table">
          {churners.map((p) => {
            const grams = view.butter[p.id]!;
            const rate = over ? 0 : (rates[p.id] ?? 0);
            const leads = best > 0 && grams === best;
            const pace: Pace = rate >= WILD_RATE ? 'wild' : rate > 0 ? 'churning' : 'calm';
            const action: Action = waiting ? 'ready' : over ? (leads ? 'win' : 'lose') : rate > 0 ? 'shake' : 'idle';
            return <Churner key={p.id} player={p} grams={grams} pace={pace} action={action} leads={leads} won={over && leads} />;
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
          ? 'Shake!'
          : 'Swipe fast!';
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
        {!over && <CueSprite name={canShake ? 'shake' : 'swipeUp'} className="bc-pad__cue" />}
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
