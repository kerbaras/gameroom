import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '../../shared/game-sdk';
import { useTicker } from '../../client/clock';
import { GestureSurface } from '../../client/gestures';
import { SKINS, sprite } from './art';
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
type Pose = 'idle' | 'run' | 'caught' | 'cheer';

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

/** The built-in runner: a round critter in its player's colour. */
function Critter({ pose }: { pose: Pose }) {
  return (
    <svg className={`ggf-critter ggf-critter--${pose}`} viewBox="0 0 100 120" aria-hidden="true">
      <ellipse className="ggf-critter__shadow" cx="50" cy="114" rx="30" ry="5" />
      <rect className="ggf-critter__leg ggf-critter__leg--back" x="30" y="84" width="14" height="28" rx="7" />
      <rect className="ggf-critter__leg ggf-critter__leg--front" x="56" y="84" width="14" height="28" rx="7" />
      <g className="ggf-critter__body">
        <path className="ggf-critter__ear" d="M26 30 L20 6 L44 20 Z M74 30 L80 6 L56 20 Z" />
        <rect className="ggf-critter__skin" x="12" y="16" width="76" height="80" rx="36" />
        <ellipse className="ggf-critter__belly" cx="50" cy="72" rx="24" ry="18" />
        {pose === 'caught' ? (
          <path className="ggf-critter__cross" d="M36 40 l12 12 m0 -12 l-12 12 M62 40 l12 12 m0 -12 l-12 12" />
        ) : (
          <>
            <circle className="ggf-critter__eye" cx="46" cy="46" r="10" />
            <circle className="ggf-critter__eye" cx="72" cy="46" r="10" />
            <circle className="ggf-critter__pupil" cx={pose === 'cheer' ? 46 : 50} cy={pose === 'cheer' ? 43 : 47} r="4.5" />
            <circle className="ggf-critter__pupil" cx={pose === 'cheer' ? 72 : 76} cy={pose === 'cheer' ? 43 : 47} r="4.5" />
          </>
        )}
        <path
          className="ggf-critter__mouth"
          d={pose === 'caught' ? 'M48 70 q10 -8 20 0' : pose === 'cheer' ? 'M46 62 q13 16 26 0 Z' : 'M52 64 q8 6 16 0'}
        />
      </g>
    </svg>
  );
}

function Runner({ pose, skin, stride }: { pose: Pose; skin: number; stride: boolean }) {
  const slot = pose === 'run' ? (stride ? 'run-a' : 'run-b') : pose;
  const src = SKINS > 0 ? sprite(`runner-${(skin % SKINS) + 1}-${slot}`) : undefined;
  return src ? <img className="ggf-sprite" src={src} alt="" /> : <Critter pose={pose} />;
}

function Signal({ light }: { light: Light }) {
  return (
    <div className="ggf-signal" data-light={light}>
      <span className="ggf-signal__lamp ggf-signal__lamp--red" />
      <span className="ggf-signal__lamp ggf-signal__lamp--amber" />
      <span className="ggf-signal__lamp ggf-signal__lamp--green" />
    </div>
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
    const hills = sprite('hills');
    const flag = sprite('flag');
    return (
      <div className="ggf" data-light={light}>
        <div className="ggf__sky">
          <span className="ggf__sun" />
          <span className="ggf__cloud ggf__cloud--a" />
          <span className="ggf__cloud ggf__cloud--b" />
          <span className="ggf__cloud ggf__cloud--c" />
          <span className="ggf__hills" style={hills ? { backgroundImage: `url(${hills})` } : undefined} />
        </div>
        <header className="ggf__hud">
          <Signal light={light} />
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
            const pose: Pose = place >= 0 ? 'cheer' : r.out ? 'caught' : r.since !== null && r.since <= t ? 'run' : 'idle';
            return (
              <li key={p.id} className="ggf__lane" style={{ '--player': p.color } as CSSProperties}>
                <span className="ggf__track">
                  <span className="ggf__flag">{flag ? <img src={flag} alt="" /> : <span className="ggf__pennant" />}</span>
                  <span
                    className="ggf__runner"
                    data-pose={pose}
                    style={{ '--ggf-at': metres / GOAL } as CSSProperties}
                  >
                    <Runner pose={pose} skin={players.indexOf(p)} stride={Math.floor(t / 130) % 2 === 0} />
                    {r.out && <span className="ggf__oops">Caught!</span>}
                  </span>
                </span>
                <span className="ggf__place">
                  <span className="ggf__name">
                    {p.glyph} {p.name}
                  </span>
                  <span>{place >= 0 ? ORDINALS[place] : `${Math.floor(metres)}m`}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    );
  },

  Pad({ view, send, now }) {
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
    const big = waiting ? secondsLeft(view.startsAt, t) : home ? ORDINALS[view.place - 1] : view.out ? 'Caught!' : light === 'red' ? 'Freeze!' : 'Go!';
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
