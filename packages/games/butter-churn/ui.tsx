import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Player } from '@tapup/shared/protocol';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { effectClips } from '@tapup/engine/sprites';
import { Animal, Churn } from './art';
import { paceOf, RATE_WINDOW_MS, type Pace, type Sample } from './pace';
import './butter-churn.css';

interface TvView {
  startsAt: number;
  endsAt: number;
  /** From here the scores are final. */
  weighedAt: number;
  butter: Record<string, number>;
}

/** The grams at which a churn is drawn heaped full. */
const FULL_CHURN = 500;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/** How hard each player churns, from the views as they arrived. */
function usePaces(butter: Record<string, number>, t: number): Record<string, Pace> {
  const seen = useRef<Sample[]>([]);
  const drawn = useRef<Record<string, Pace>>({});
  const samples = [...seen.current.filter((sample) => t - sample.t <= RATE_WINDOW_MS), { t, butter }];
  const paces = Object.fromEntries(Object.keys(butter).map((id) => [id, paceOf(samples, id, drawn.current[id] ?? 'calm')]));
  useEffect(() => {
    seen.current = samples;
    drawn.current = paces;
  });
  return paces;
}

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

/** A name, never cut: one too wide for its tag is set smaller until it fits. */
function NameTag({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      // Glyph widths round to whole pixels, so text does not shrink exactly with its size: measure again.
      let scale = 1;
      for (let pass = 0; pass < 4; pass++) {
        el.style.setProperty('--fit', String(scale));
        if (el.scrollWidth <= el.clientWidth) break;
        scale *= (0.99 * el.clientWidth) / el.scrollWidth;
      }
    };
    // The tag's room follows its seat, which is sized by the TV; the name's width follows its font.
    const watcher = new ResizeObserver(fit);
    watcher.observe(el.parentElement!);
    document.fonts.addEventListener('loadingdone', fit);
    return () => {
      watcher.disconnect();
      document.fonts.removeEventListener('loadingdone', fit);
    };
  }, [name]);
  return (
    <span className="bc__name" ref={ref}>
      {name}
    </span>
  );
}

function Churner({ player, fromEnd, grams, pace, action, leads, won }: { player: Player; fromEnd: number; grams: number; pace: Pace; action: Action; leads: boolean; won: boolean }) {
  return (
    <li className={`bc__seat bc__seat--${pace}`} style={{ '--player': player.color, '--from-end': fromEnd } as CSSProperties} data-testid="bc-seat" data-grams={grams}>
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
      <NameTag name={`${player.glyph} ${player.name}`} />
    </li>
  );
}

export const butterChurnUi: GameUi<never, TvView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const waiting = t < view.startsAt;
    const over = t >= view.endsAt;
    const weighed = t >= view.weighedAt;
    const paces = usePaces(view.butter, t);
    const churners = players.filter((p) => p.id in view.butter);
    const best = Math.max(0, ...Object.values(view.butter));
    const headline = waiting ? 'Get ready to shake!' : weighed ? 'Butter’s ready!' : over ? 'Weighing the butter…' : 'Shake! Shake! Shake!';
    return (
      <div
        className="bc"
        data-crowded={churners.length > 4}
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
          {churners.map((p, i) => {
            const grams = view.butter[p.id]!;
            const pace = over ? 'calm' : paces[p.id]!;
            const leads = best > 0 && grams === best && (!over || weighed);
            const action: Action = waiting ? 'ready' : weighed ? (leads ? 'win' : 'lose') : pace !== 'calm' ? 'shake' : 'idle';
            return <Churner key={p.id} player={p} fromEnd={Math.min(i, churners.length - 1 - i)} grams={grams} pace={pace} action={action} leads={leads} won={weighed && leads} />;
          })}
        </ul>
      </div>
    );
  },
};
