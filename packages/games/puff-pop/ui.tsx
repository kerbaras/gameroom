import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { clips, duration, type Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { useFit } from '@tapup/engine/client/fit';
import { EffectSprite } from '@tapup/engine/client/sprites';
import { Balloon } from './art';
import { BLOW_MS, READY_MS } from './logic';
import './puff-pop.css';

interface TvView {
  startsAt: number;
  endsAt: number;
  balloons: Record<string, { popped: number; full: number }>;
}

/** How long a player on the TV keeps blowing after their balloon last grew, and how long they jump at a pop. */
const BLOWING_MS = 450;
const POP_MS = duration(clips.pop);
/** A player fills their lungs before they blow: at the end of the countdown, and again after a rest or a pop. */
const INHALE_MS = duration(clips.inhale);
/** A balloon this full is drawn straining. */
const STRAINING = 0.8;

/** Whole seconds until `until`, never more than the phase is long: a TV whose clock runs a moment behind must not open the count on 6. */
const secondsLeft = (until: number, now: number, phaseMs: number) => Math.max(0, Math.ceil(Math.min(phaseMs, until - now) / 1000));

/** When `value` last changed, on the `performance.now()` clock; 0 until it does. */
function useChangedAt(value: number): number {
  const [at, setAt] = useState(0);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else setAt(performance.now());
  }, [value]);
  return at;
}

function Seat({
  player,
  popped,
  full,
  phase,
  leads,
  untilStart,
}: {
  player: Player;
  popped: number;
  full: number;
  phase: 'ready' | 'blowing' | 'over';
  leads: boolean;
  untilStart: number;
}) {
  const poppedAt = useChangedAt(popped);
  const grewAt = useChangedAt(full);
  const t = performance.now();
  const popping = poppedAt > 0 && t - poppedAt < POP_MS;
  const blowing = phase === 'blowing' && !popping && grewAt > 0 && t - grewAt < BLOWING_MS;
  // Each spell of blowing starts with a breath in, except the first: that breath is taken on the countdown.
  const spell = useRef({ on: false, at: 0, held: false });
  if (phase === 'ready') spell.current.held = true;
  if (blowing && !spell.current.on) spell.current = { on: true, at: spell.current.held ? -Infinity : t, held: false };
  spell.current.on = blowing;
  const inhaling = phase === 'ready' ? untilStart <= INHALE_MS : blowing && t - spell.current.at < INHALE_MS;
  const action: Action = inhaling
    ? 'inhale'
    : phase === 'ready'
      ? 'ready'
      : popping
        ? 'pop'
        : phase === 'over'
          ? leads
            ? 'win'
            : 'lose'
          : blowing
            ? 'blow'
            : 'idle';
  return (
    <li className="pf__seat" style={{ '--pf-skin': player.color } as CSSProperties} data-testid="pf-seat" data-popped={popped} data-full={full.toFixed(2)} data-leads={leads}>
      <span className="pf__air">
        {phase !== 'over' && (
          <Balloon className={`pf__balloon${full >= STRAINING ? ' pf__balloon--straining' : ''}`} full={full} color={player.avatar.color} />
        )}
        {poppedAt > 0 && (
          <span key={popped} className="pf__pop">
            <EffectSprite name="pop" />
          </span>
        )}
      </span>
      <span className="pf__player">
        <AvatarSprite className="pf__avatar" avatar={player.avatar} action={action} play label={player.name} />
        {phase === 'over' && leads && (
          <span className="pf__confetti">
            <EffectSprite name="confetti" />
          </span>
        )}
      </span>
      <span className="pf__plate">
        <span className="pf__name" ref={useFit<HTMLSpanElement>(player.name)}>
          <span>{player.name}</span>
        </span>
        <span className="pf__count">{popped}</span>
      </span>
    </li>
  );
}

export const puffPopUi: GameUi<never, TvView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const phase = t < view.startsAt ? 'ready' : t >= view.endsAt ? 'over' : 'blowing';
    const blowers = players.filter((p) => p.id in view.balloons);
    const best = Math.max(0, ...Object.values(view.balloons).map((b) => b.popped));
    return (
      <div className="pf" data-state={phase}>
        <h1 className="pf__logo">
          <span>Puff</span> <span>Pop</span>
        </h1>
        <p className="pf__headline">
          {phase === 'ready' ? 'Deep breath…' : phase === 'over' ? 'All out of puff!' : 'Blow! Blow! Blow!'}
        </p>
        <p className="pf__clock" data-testid="pf-clock">
          {phase === 'ready' ? secondsLeft(view.startsAt, t, READY_MS) : secondsLeft(view.endsAt, t, BLOW_MS)}
        </p>
        <ul className="pf__row" style={{ '--pf-seats': blowers.length, '--pf-letters': Math.max(1, ...blowers.map((p) => p.name.length)) } as CSSProperties}>
          {blowers.map((p) => {
            const { popped, full } = view.balloons[p.id]!;
            return <Seat key={p.id} player={p} popped={popped} full={full} phase={phase} leads={best > 0 && popped === best} untilStart={view.startsAt - t} />;
          })}
        </ul>
      </div>
    );
  },
};
