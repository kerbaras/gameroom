import { useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite, type Attachment } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { Bottle, FlyingCap, Scenery } from './art';
import { popsOf } from './logic';
import { plateChars, seatOf, track, type Seen } from './stage';
import './fizz-shake.css';

interface TvView {
  startsAt: number;
  endsAt: number;
  fizz: Record<string, number>;
}

/** The kit's soda in the leading hand, its label in the player's colour. */
const SODAS = new Map<number, Attachment[]>();
function sodaOf(color: number): Attachment[] {
  if (!SODAS.has(color)) SODAS.set(color, [{ prop: 'soda', socket: 'pawB', color }]);
  return SODAS.get(color)!;
}

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

export const fizzShakeUi: GameUi<never, TvView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const waiting = t < view.startsAt;
    const over = t >= view.endsAt;
    const seen = useRef<Record<string, Seen>>({});
    seen.current = track(seen.current, view.fizz, t);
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
            const { pops, pressure, leads, action, pace, spent } = seatOf(fizz, seen.current[p.id], { best, t, ...view });
            const label = `${p.glyph} ${p.name}`;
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
                    {/* The popped bottle stays in hand, open, while its pop plays once; then a fresh one drops in. */}
                    {spent && (
                      <span className="fz__pop">
                        <EffectSprite name="foam" className="fz__foam" />
                        <EffectSprite name="pop" className="fz__burst" />
                        <FlyingCap />
                      </span>
                    )}
                    <span className="fz__glass" key={spent ? pops - 1 : pops}>
                      {spent ? <Bottle pressure={1} flavour={pops - 1} open /> : <Bottle pressure={pressure} flavour={pops} />}
                      {pace === 'wild' && <EffectSprite key={Math.floor(pressure * 5)} name="burst" className="fz__fizz" />}
                    </span>
                  </span>
                </span>
                <span className="fz__name" style={{ '--chars': plateChars(label) } as CSSProperties}>
                  {label}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  },
};
