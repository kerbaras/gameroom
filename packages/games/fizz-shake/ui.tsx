import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite, type Attachment } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { Bottle, FlyingCap, Scenery } from './art';
import { popsOf, pressureOf } from './logic';
import './fizz-shake.css';

interface TvView {
  startsAt: number;
  endsAt: number;
  fizz: Record<string, number>;
}

/** How long a player celebrates a pop before shaking the next bottle. */
const CHEER_MS = 800;
const RATE_WINDOW_MS = 700;

/** The kit's soda in the leading hand, its label in the player's colour. */
const SODAS = new Map<number, Attachment[]>();
function sodaOf(color: number): Attachment[] {
  if (!SODAS.has(color)) SODAS.set(color, [{ prop: 'soda', socket: 'pawB', color }]);
  return SODAS.get(color)!;
}

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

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

export const fizzShakeUi: GameUi<never, TvView> = {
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
                  <AvatarSprite className="fz__avatar" avatar={p.avatar} action={action} play attach={action === 'lose' ? undefined : sodaOf(p.avatar.color)} label={p.name} />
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
};
