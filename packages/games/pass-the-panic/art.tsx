import type { CSSProperties } from 'react';
import { EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import type { Effect } from '@tapup/engine/sprites';
import type { Heat } from './logic';

/** A one-shot effect of the kit, played again every `every` ms of the clock `t`. */
export function Repeat({ name, t, every, className }: { name: Effect; t: number; every: number; className?: string }) {
  return <EffectSprite key={Math.floor(t / every)} name={name} className={className} />;
}

/** The bomb: dark while it is calm, spitting sparks once it hisses, and the red cherry bomb when it is about to go. */
export function Bomb({ heat, t, className }: { heat: Heat; t: number; className?: string }) {
  return (
    <span className={`ptp-bomb ${className ?? ''}`} data-heat={heat} aria-hidden>
      {heat === 2 ? <span className="ptp-strip ptp-bomb__cherry" /> : <PropSprite name="bomb" play />}
      {heat === 1 && <Repeat name="spark" t={t} every={600} className="ptp-bomb__spark" />}
    </span>
  );
}

/** A round's deflection: lit while its player still has it. */
export function Badge({ className, ready }: { className?: string; ready: boolean }) {
  return (
    <span className={`ptp-badge ${className ?? ''}`} data-ready={ready} aria-hidden>
      <PropSprite name="shield" />
    </span>
  );
}

const PLANTS = ['mushroom', 'flower', 'bush'] as const;

/** The meadow the row stands on: the kit's tiles, with a lamp or a plant in each gap between `seats` players. */
export function Meadow({ seats }: { seats: number }) {
  return (
    <div className="ptp__ground" aria-hidden>
      {Array.from({ length: seats + 1 }, (_, gap) => {
        const name = gap === 0 || gap === seats ? 'bush' : gap === 1 || gap === seats - 1 ? 'lamp' : PLANTS[gap % PLANTS.length];
        return <span key={gap} className="ptp-strip ptp__fixture" data-name={name} style={{ '--ptp-x': gap / seats } as CSSProperties} />;
      })}
    </div>
  );
}
