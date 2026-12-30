import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '../../engine/game-sdk';
import type { Action } from '../../engine/avatar';
import { AvatarSprite, type Attachment } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface, SHAKE_MIN, useMotionAccess, useShake } from '../../engine/client/gestures';
import { CueSprite, EffectSprite, PropSprite } from '../../engine/client/sprites';
import { Bottle, FlyingCap, Scenery } from './art';
import { MAX_BATCH, popsOf, pressureOf } from './logic';
import './fizz-shake.css';

interface TvView {
  startsAt: number;
  endsAt: number;
  fizz: Record<string, number>;
}
interface PadView {
  startsAt: number;
  endsAt: number;
  fizz: number;
}
type Input = { fizz: number };

const SEND_EVERY_MS = 150;
/** How long a player celebrates a pop before shaking the next bottle. */
const CHEER_MS = 800;
const RATE_WINDOW_MS = 700;

/** The kit's soda in the leading hand. */
const SODA: Attachment[] = [{ prop: 'soda', socket: 'pawB' }];

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/** A jolt makes one to three fizz by how hard it was. A tap makes one and a swipe two: its press, then its stroke. */
const fizzFor = (force: number) => Math.max(1, Math.min(3, Math.floor(force / SHAKE_MIN)));

/** Who made fizz over the last moment, from the views as they arrived. */
function useShaking(fizz: Record<string, number>, t: number): (id: string) => boolean {
  const seen = useRef<Array<{ t: number; fizz: Record<string, number> }>>([]);
  useEffect(() => {
    seen.current.push({ t, fizz });
    while (seen.current.length > 1 && t - seen.current[0]!.t > RATE_WINDOW_MS) seen.current.shift();
  });
  const then = seen.current[0];
  return (id) => !!then && (fizz[id] ?? 0) > (then.fizz[id] ?? Infinity);
}

/** When each player's latest bottle popped, on the server clock. */
function usePopTimes(fizz: Record<string, number>, t: number): (id: string) => number {
  const last = useRef<Record<string, { pops: number; at: number }>>({});
  for (const [id, amount] of Object.entries(fizz)) {
    const pops = popsOf(amount);
    const known = last.current[id];
    if (!known) last.current[id] = { pops, at: -Infinity };
    else if (pops > known.pops) last.current[id] = { pops, at: t };
  }
  return (id) => last.current[id]?.at ?? -Infinity;
}

export const fizzShakeUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const waiting = t < view.startsAt;
    const over = t >= view.endsAt;
    const shaking = useShaking(view.fizz, t);
    const poppedAt = usePopTimes(view.fizz, t);
    const shakers = players.filter((p) => p.id in view.fizz);
    const best = Math.max(0, ...Object.values(view.fizz).map(popsOf));
    const headline = waiting ? 'Get ready to shake!' : over ? 'Time! Caps down!' : 'Shake it till it pops!';
    return (
      <div className="fz" data-state={waiting ? 'ready' : over ? 'over' : 'shaking'}>
        <Scenery />
        <h1 className="fz__logo">
          <span>Fizz</span> <span>Shake</span>
        </h1>
        <p className="fz__clock" data-testid="fz-clock">
          {waiting ? secondsLeft(view.startsAt, t) : secondsLeft(view.endsAt, t)}
        </p>
        <p className="fz__headline">{headline}</p>
        <ul className="fz__bar" style={{ '--seats': shakers.length } as CSSProperties}>
          {shakers.map((p) => {
            const fizz = view.fizz[p.id]!;
            const pops = popsOf(fizz);
            const pressure = pressureOf(fizz);
            const leads = best > 0 && pops === best;
            const cheering = t - poppedAt(p.id) < CHEER_MS;
            const busy = !waiting && !over && shaking(p.id);
            const pace = !busy ? 'calm' : pressure >= 0.6 ? 'wild' : 'shaking';
            const action: Action = waiting
              ? 'ready'
              : over
                ? leads ? 'win' : 'lose'
                : cheering ? 'cheer' : busy ? 'shake' : 'idle';
            return (
              <li
                key={p.id}
                className={`fz__seat fz__seat--${pace}`}
                style={{ '--player': p.color } as CSSProperties}
                data-testid="fz-seat"
                data-pops={pops}
                data-fizz={fizz}
              >
                <span className="fz__pair">
                  <span className="fz__score">
                    <span className="fz__crown" data-on={leads}>
                      <PropSprite name="trophy" play={leads} />
                    </span>
                    <span className="fz__pops">
                      <PropSprite name="soda" color={p.avatar.color} className="fz__pops-icon" />
                      {pops}
                    </span>
                  </span>
                  <AvatarSprite className="fz__avatar" avatar={p.avatar} action={action} play attach={action === 'lose' ? undefined : SODA} label={p.name} />
                  <span className="fz__bottle">
                    {/* A new key per pop: the old bottle's pop plays once while a fresh bottle drops in. */}
                    {pops > 0 && (
                      <span className="fz__pop" key={`pop${pops}`}>
                        <EffectSprite name="foam" className="fz__foam" />
                        <EffectSprite name="pop" className="fz__burst" />
                        <FlyingCap />
                      </span>
                    )}
                    <span className="fz__glass" key={pops}>
                      <Bottle pressure={pressure} flavour={pops} />
                      {pace === 'wild' && <EffectSprite key={Math.floor(pressure * 5)} name="burst" className="fz__fizz" />}
                    </span>
                  </span>
                </span>
                <span className="fz__name">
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
    // Fizz not yet sent; `local` runs ahead of the server so the bottle fills with the hand.
    const pending = useRef(0);
    const [local, setLocal] = useState(view.fizz);
    useEffect(() => setLocal((n) => Math.max(n, view.fizz)), [view.fizz]);
    // `send` changes identity whenever a view arrives; the timer must not restart with it.
    const sendRef = useRef(send);
    sendRef.current = send;
    useEffect(() => {
      const id = window.setInterval(() => {
        const fizz = Math.min(pending.current, MAX_BATCH);
        if (!fizz) return;
        pending.current -= fizz;
        sendRef.current({ fizz });
      }, SEND_EVERY_MS);
      return () => clearInterval(id);
    }, []);

    const t = now();
    const waiting = t < view.startsAt;
    const over = t >= view.endsAt;
    const shaking = !waiting && !over;
    const pops = popsOf(local);
    const shake = (fizz: number) => {
      pending.current += fizz;
      setLocal((n) => n + fizz);
      // A long buzz when the bottle pops, a tick otherwise.
      navigator.vibrate?.(popsOf(local + fizz) > pops ? 120 : 8);
    };
    useShake((force) => shake(fizzFor(force)), shaking);
    const canShake = useMotionAccess() === 'granted';
    const hint = waiting
      ? 'Get ready…'
      : over
        ? 'Time! Counting the caps…'
        : canShake
          ? 'Shake!'
          : 'Swipe fast!';
    return (
      <GestureSurface
        className="fz-pad"
        aria-label="Swipe or tap to shake the bottle"
        data-state={waiting ? 'ready' : over ? 'over' : 'shaking'}
        disabled={!shaking}
        onPress={() => shake(1)}
        onStroke={() => shake(1)}
      >
        <span className="fz-pad__big" data-testid="fz-pops">
          {waiting ? secondsLeft(view.startsAt, t) : pops}
        </span>
        {!waiting && <span className="fz-pad__unit">{pops === 1 ? 'bottle popped' : 'bottles popped'}</span>}
        <span className="fz-pad__gauge" data-testid="fz-pressure" data-pressure={Math.round(pressureOf(local) * 100)}>
          <span className="fz-pad__fizz" key={pops} style={{ width: `${waiting ? 0 : pressureOf(local) * 100}%` }} />
        </span>
        {shaking && <CueSprite name={canShake ? 'shake' : 'swipeUp'} className="fz-pad__cue" />}
        <span className="fz-pad__hint">{hint}</span>
        {/* Motion can read as granted on a device with no sensor, so the fallback is always named. */}
        {shaking && canShake && <span className="fz-pad__alt">Swiping or tapping shakes it too</span>}
        <span className="fz-pad__track">
          <span
            className="fz-pad__fill"
            style={{ width: `${waiting ? 100 : (Math.max(0, view.endsAt - t) / (view.endsAt - view.startsAt)) * 100}%` }}
          />
        </span>
      </GestureSurface>
    );
  },
};
