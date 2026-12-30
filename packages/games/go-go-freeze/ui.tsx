import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Action, Avatar } from '@tapup/engine/avatar';
import type { Effect } from '@tapup/engine/sprites';
import { AvatarSprite, socketPosition } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface } from '@tapup/engine/client/gestures';
import { EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import { GOAL, SPEED, type Light } from './logic';
import './go-go-freeze.css';

interface Lights {
  startsAt: number;
  endsAt: number;
  light: Light;
  nextAt: number;
  redAt: number;
}
interface Running {
  pos: number;
  since: number | null;
  out: boolean;
  busts: number;
}
interface TvView extends Lights {
  runners: Record<string, Running>;
  finished: string[];
}
interface PadView extends Lights, Running {
  /** 1-based finishing place, 0 while still running. */
  place: number;
}
type Input = { run: boolean; at: number };
type Pose = 'idle' | 'frozen' | 'run' | 'caught' | 'cheer';

/** The avatar clip for each pose. Frozen is the clip's first frame, held. */
const CLIP: Record<Pose, Action> = { idle: 'ready', frozen: 'freeze', run: 'runRight', caught: 'stun', cheer: 'dance' };

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/**
 * The light as this screen should show it now. Amber and red carry the time of the next change, so a
 * screen turns on its own clock instead of waiting for a view that may arrive late.
 */
function lightAt(v: Lights, t: number): Light {
  if (v.light === 'amber' && t >= v.nextAt) return 'red';
  if (v.light === 'red' && t >= v.nextAt) return 'green';
  return v.light;
}

/** Metres covered at `t`, counting the stretch being run. Nobody gains ground after the light turned red. */
function metresAt(r: Running, v: Lights, t: number): number {
  if (r.since === null) return r.pos;
  const amberOver = v.light === 'amber' && t >= v.nextAt;
  const until = amberOver ? v.nextAt : v.light === 'red' && r.since < v.nextAt ? v.redAt : t;
  return Math.min(GOAL, r.pos + (SPEED * Math.max(0, until - r.since)) / 1000);
}

function poseOf(r: Running, home: boolean, light: Light, waiting: boolean, t: number): Pose {
  if (home) return 'cheer';
  if (r.out) return 'caught';
  if (r.since !== null && r.since <= t) return 'run';
  return light === 'red' && !waiting ? 'frozen' : 'idle';
}

/** The kit's effect for the moment a runner takes up a pose. */
const BURST: Partial<Record<Pose, Effect>> = { frozen: 'freeze', caught: 'shock' };
const MIDDLE = { x: 0.5, y: 0.5 };

/**
 * A runner in its box: it kicks up dust at each step, freezes inside the kit's ice block (the block behind it, a glaze of the same block over it) with a burst of frost, and
 * takes a shock when it is caught.
 */
function Runner({ avatar, pose }: { avatar: Avatar; pose: Pose }) {
  const fx = useEffects<{ x: number; y: number }>();
  const last = useRef(pose);
  useEffect(() => {
    const burst = pose === last.current ? undefined : BURST[pose];
    last.current = pose;
    if (burst) fx.start(burst, MIDDLE);
  }, [pose]);
  return (
    <>
      {pose === 'frozen' && <span className="ggf-ice" />}
      <AvatarSprite
        avatar={avatar}
        action={CLIP[pose]}
        play={pose !== 'frozen'}
        label=""
        onEvent={(event, at) => {
          if (event === 'stepL' || event === 'stepR') fx.start('dust', socketPosition(event === 'stepL' ? at.footB : at.footA));
        }}
      />
      {pose === 'frozen' && <span className="ggf-ice" data-layer="glaze" />}
      {fx.live.map(({ id, name, at }) => (
        <span key={id} className="ggf-fx" data-fx={name} style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}>
          <EffectSprite name={name} onDone={() => fx.end(id)} />
        </span>
      ))}
    </>
  );
}

/** The stoplight's frames: four with the red lamp lit, then four with the green, its rays reaching out and back. */
const LAMP_FRAMES = 4;
const LAMP_MS = 130;

/**
 * The kit's stoplight, lit by the race instead of on its own clock. It has no amber lamp: amber is the green lamp
 * blinking under the kit's alert. With reduced motion its rays hold still.
 */
function Stoplight({ light, at, t }: { light: Light; at: number; t: number }) {
  const still = useRef(window.matchMedia('(prefers-reduced-motion: reduce)').matches).current;
  const frame = (light === 'red' ? 0 : LAMP_FRAMES) + (still ? 0 : Math.floor(t / LAMP_MS) % LAMP_FRAMES);
  return (
    <span className="ggf__signal">
      <PropSprite name="stoplight" frame={frame} />
      {light === 'amber' && <EffectSprite key={at} name="alert" className="ggf__alert" />}
    </span>
  );
}

export const goGoFreezeUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(50);
    const t = now();
    const waiting = t < view.startsAt;
    const light = waiting ? 'red' : lightAt(view, t);
    const racers = players.filter((p) => p.id in view.runners);
    const headline = waiting
      ? `Ready… ${secondsLeft(view.startsAt, t)}`
      : view.finished.length === racers.length
        ? 'All home!'
        : light === 'red'
          ? 'Freeze!'
          : light === 'amber'
            ? 'Careful…'
            : 'Go go go!';
    return (
      <div className="ggf" data-light={light}>
        <header className="ggf__hud">
          <Stoplight light={light} at={view.nextAt} t={t} />
          <p className="ggf__headline">{headline}</p>
          <p className="ggf__clock">
            {view.finished.length > 0 && !waiting ? `Last call ${secondsLeft(view.endsAt, t)}` : `${secondsLeft(view.endsAt, t)}s`}
          </p>
        </header>
        <ol className="ggf__lanes" style={{ '--ggf-lanes': racers.length } as CSSProperties}>
          {racers.map((p) => {
            const r = view.runners[p.id]!;
            const place = view.finished.indexOf(p.id);
            const metres = metresAt(r, view, t);
            const pose = poseOf(r, place >= 0, light, waiting, t);
            return (
              <li key={p.id} className="ggf__lane" style={{ '--player': p.color } as CSSProperties}>
                <span className="ggf__track" style={{ '--ggf-at': metres / GOAL } as CSSProperties}>
                  <span className="ggf__finish" />
                  <span className="ggf__runner" data-pose={pose}>
                    <Runner avatar={p.avatar} pose={pose} />
                    {r.out && <span className="ggf__oops">Caught!</span>}
                  </span>
                </span>
                <span className="ggf__place" data-first={place === 0}>
                  <span className="ggf__name">{p.name}</span>
                  <span>{place >= 0 ? ORDINALS[place] : `${Math.floor(metres)}m`}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    );
  },

  Pad({ view, me, send, now }) {
    useTicker(50);
    const [held, setHeld] = useState(false);
    const heldRef = useRef(false);
    // A thumb that was down when its runner was caught does nothing until it is lifted and pressed again.
    const spent = useRef(false);
    if (view.out && heldRef.current) spent.current = true;
    const t = now();
    const waiting = t < view.startsAt;
    const home = view.place > 0;
    const over = t >= view.endsAt;
    const light = waiting ? 'red' : lightAt(view, t);

    const thumb = (run: boolean) => {
      if (heldRef.current === run) return;
      heldRef.current = run;
      spent.current = false;
      setHeld(run);
      send({ run, at: now() });
      navigator.vibrate?.(run ? 8 : 4);
    };
    // A phone that reloaded mid-run has no thumb down: stop the runner the server still thinks is running.
    useEffect(() => {
      if (view.since !== null && !heldRef.current) send({ run: false, at: now() });
    }, [view.since]);
    const caught = useRef(view.busts);
    useEffect(() => {
      if (view.busts > caught.current) navigator.vibrate?.([60, 40, 120]);
      caught.current = view.busts;
    }, [view.busts]);

    const metres = Math.floor(home ? GOAL : metresAt(view, view, t));
    const state = home ? 'home' : over ? 'over' : view.out ? 'caught' : light;
    const big = waiting ? secondsLeft(view.startsAt, t) : home ? ORDINALS[view.place - 1] : view.out ? 'Caught!' : light === 'red' ? 'Freeze!' : light === 'amber' ? 'Careful!' : 'Go!';
    const hint = waiting
      ? 'Thumb off. Hold to run when it says Go.'
      : home
        ? 'You made it home!'
        : over
          ? 'Race over!'
          : view.out
            ? held
              ? 'Sent back. Lift your thumb.'
              : 'Sent back. Wait for Go.'
            : light === 'red'
              ? held
                ? 'Let go!'
                : 'Do not touch.'
              : light === 'amber'
                ? 'Red is coming. Let go!'
                : spent.current
                  ? 'Lift your thumb, then hold again.'
                  : held
                    ? 'Running. Let go before red.'
                  : 'Hold anywhere to run.';
    return (
      <GestureSurface
        className="ggf-pad"
        aria-label="Hold to run"
        data-state={state}
        disabled={home || over}
        onPress={() => thumb(true)}
        onRelease={() => thumb(false)}
      >
        <span className="ggf-pad__runner">
          <Runner avatar={me.avatar} pose={poseOf(view, home, light, waiting, t)} />
        </span>
        <span className="ggf-pad__big">{big}</span>
        <span className="ggf-pad__hint">{hint}</span>
        <span className="ggf-pad__track">
          <span className="ggf-pad__fill" style={{ width: `${(metres / GOAL) * 100}%` }} />
        </span>
        <span className="ggf-pad__metres">{metres} m</span>
      </GestureSurface>
    );
  },
};
