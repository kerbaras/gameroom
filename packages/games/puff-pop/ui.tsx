import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { clips, duration, type Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface } from '@tapup/engine/client/gestures';
import { CueSprite, EffectSprite } from '@tapup/engine/client/sprites';
import { Balloon } from './art';
import { MAX_BATCH, puff } from './logic';
import { useBlow } from './mic';
import './puff-pop.css';

interface TvView {
  startsAt: number;
  endsAt: number;
  balloons: Record<string, { popped: number; full: number }>;
}
interface PadView {
  startsAt: number;
  endsAt: number;
  sizes: number[];
  popped: number;
  air: number;
  heard: number;
}
type Input = { air: number };

const SEND_EVERY_MS = 150;
/** Air a second from blowing as hard as the microphone can tell. */
const BLOW_AIR_PER_S = 60;
/** Air from one tap of the pump: tapping fast keeps up with a steady blow, not with a hard one. */
const PUMP_AIR = 5;
/** How long a player on the TV keeps blowing after their balloon last grew, and how long they jump at a pop. */
const BLOWING_MS = 450;
const POP_MS = duration(clips.pop);
/** A player fills their lungs before they blow: at the end of the countdown, and again after a rest or a pop. */
const INHALE_MS = duration(clips.inhale);
/** A balloon this full is drawn straining. */
const STRAINING = 0.8;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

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
        {popped > 0 && (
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
        <span className="pf__name">{player.name}</span>
        <span className="pf__count">{popped}</span>
      </span>
    </li>
  );
}

export const puffPopUi: GameUi<Input, TvView, PadView> = {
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
          {secondsLeft(phase === 'ready' ? view.startsAt : view.endsAt, t)}
        </p>
        <ul className="pf__row" style={{ '--pf-seats': blowers.length } as CSSProperties}>
          {blowers.map((p) => {
            const { popped, full } = view.balloons[p.id]!;
            return <Seat key={p.id} player={p} popped={popped} full={full} phase={phase} leads={best > 0 && popped === best} untilStart={view.startsAt - t} />;
          })}
        </ul>
      </div>
    );
  },

  Pad({ view, me, send, now }) {
    useTicker();
    // All the air this phone has made, sent or not. What the server has not heard yet is blown into
    // the picture here, so the balloon grows with the breath however slow the link is.
    const [made, setMade] = useState(view.heard);
    const madeRef = useRef(view.heard);
    const sent = useRef(view.heard);
    // Breath arrives a fraction of a unit at a time; air is sent in whole units.
    const breath = useRef(0);
    const [strength, setStrength] = useState(0);
    // `send` changes identity whenever a view arrives; the timer must not restart with it.
    const sendRef = useRef(send);
    sendRef.current = send;
    useEffect(() => {
      const id = window.setInterval(() => {
        const air = Math.min(madeRef.current - sent.current, MAX_BATCH);
        if (air < 1) return;
        sent.current += air;
        sendRef.current({ air });
      }, SEND_EVERY_MS);
      return () => clearInterval(id);
    }, []);

    const t = now();
    const waiting = t < view.startsAt;
    const over = t >= view.endsAt;
    const blowing = !waiting && !over;
    const add = (air: number) => {
      madeRef.current += air;
      setMade(madeRef.current);
    };
    const { access, start } = useBlow((heard, ms) => {
      setStrength(heard);
      if (!blowing) return;
      breath.current += (heard * BLOW_AIR_PER_S * ms) / 1000;
      const air = Math.floor(breath.current);
      if (!air) return;
      breath.current -= air;
      add(air);
    }, !over);

    const mine = puff(view, Math.max(0, made - view.heard), view.sizes);
    const size = view.sizes[mine.popped];
    const poppedAt = useChangedAt(mine.popped);
    useEffect(() => {
      if (poppedAt) navigator.vibrate?.(60);
    }, [poppedAt]);

    const mic = access === 'on';
    const hint = over
      ? 'Time! Counting the pops…'
      : access === 'asking'
        ? 'Allow the microphone…'
        : waiting
          ? mic
            ? 'Microphone is on. Deep breath…'
            : access === 'off'
              ? 'Tap to turn on your microphone'
              : 'Get ready to tap!'
          : mic
            ? 'Blow into your phone!'
            : 'Tap fast to pump it up!';
    return (
      <GestureSurface
        className="pf-pad"
        aria-label={mic ? 'Blow into the microphone or tap to pump' : 'Tap to pump'}
        data-state={waiting ? 'ready' : over ? 'over' : 'blowing'}
        disabled={over}
        onPress={() => {
          if (!blowing) return;
          add(PUMP_AIR);
          navigator.vibrate?.(8);
        }}
        // A phone only asks for the microphone, and only lets sound start, as a finger lifts.
        onTap={start}
      >
        <span className="pf-pad__big" data-testid="pf-popped">
          {waiting ? secondsLeft(view.startsAt, t) : mine.popped}
        </span>
        <span className="pf-pad__air" data-mic={access} data-testid="pf-mic">
          <Balloon className="pf-pad__balloon" full={size ? mine.air / size : 0} color={me.avatar.color} />
          {mine.popped > 0 && (
            <span key={mine.popped} className="pf-pad__pop">
              <EffectSprite name="pop" />
            </span>
          )}
        </span>
        <span className="pf-pad__hint">
          {blowing && <CueSprite name={mic ? 'blow' : 'tap'} className="pf-pad__cue" />}
          {hint}
        </span>
        {mic && (
          <span className="pf-pad__meter" aria-hidden>
            <span className="pf-pad__level" style={{ width: `${strength * 100}%` }} />
          </span>
        )}
        <span className="pf-pad__track">
          <span
            className="pf-pad__fill"
            style={{ width: `${waiting ? 100 : (Math.max(0, view.endsAt - t) / (view.endsAt - view.startsAt)) * 100}%` }}
          />
        </span>
      </GestureSurface>
    );
  },
};
