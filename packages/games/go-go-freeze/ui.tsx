import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Action, Avatar } from '@tapup/engine/avatar';
import type { Effect } from '@tapup/engine/sprites';
import { AvatarSprite, socketPosition } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { useFit } from '@tapup/engine/client/fit';
import { EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import { GOAL, SPEED, type Light, type Sky } from './logic';
import './go-go-freeze.css';

/** A player's name on their plate beside their lane, in letters small enough for all of it to show. */
function Name({ name }: { name: string }) {
  return (
    <span className="ggf__name" data-testid="ggf-name" ref={useFit<HTMLSpanElement>(name)}>
      {name}
    </span>
  );
}

/** How long the TV crows about an amber that was a bluff. */
const PSYCH_MS = 900;

interface Lights {
  startsAt: number;
  endsAt: number;
  light: Light;
  nextAt: number;
  redAt: number;
  /** Metres to the flag; a race from before there were levels names none. */
  goal?: number;
  sky?: Sky;
  bluff?: boolean;
  bluffedAt?: number;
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
  over: boolean;
}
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
  if (v.light === 'amber' && t >= v.nextAt) return v.bluff ? 'green' : 'red';
  if (v.light === 'red' && t >= v.nextAt) return 'green';
  return v.light;
}

/** Metres covered at `t`, counting the stretch being run. Nobody gains ground after the light turned red. */
function metresAt(r: Running, v: Lights, t: number): number {
  if (r.since === null) return r.pos;
  const amberOver = v.light === 'amber' && !v.bluff && t >= v.nextAt;
  const until = amberOver ? v.nextAt : v.light === 'red' && r.since < v.nextAt ? v.redAt : t;
  return Math.min(v.goal ?? GOAL, r.pos + (SPEED * Math.max(0, until - r.since)) / 1000);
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

export const goGoFreezeUi: GameUi<TvView> = {
  Tv({ view, players, now }) {
    useTicker(50);
    const t = now();
    const waiting = t < view.startsAt;
    const light = waiting || view.over ? 'red' : lightAt(view, t);
    const racers = players.filter((p) => p.id in view.runners);
    const goal = view.goal ?? GOAL;
    const bluffedAt = view.light === 'amber' && view.bluff ? view.nextAt : (view.bluffedAt ?? 0);
    const psych = light === 'green' && bluffedAt > 0 && t >= bluffedAt && t < bluffedAt + PSYCH_MS;
    const headline = waiting
      ? `Ready… ${secondsLeft(view.startsAt, t)}`
      : view.finished.length === racers.length
        ? 'All home!'
        : view.over
          ? 'Time’s up!'
        : light === 'red'
          ? 'Freeze!'
          : light === 'amber'
            ? 'Careful…'
            : psych
              ? 'Psych! Go go!'
              : 'Go go go!';
    return (
      <div className="ggf" data-light={light} data-goal={goal} data-sky={view.sky ?? 'dusk'} data-psych={psych || undefined}>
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
                <span className="ggf__track" style={{ '--ggf-at': metres / goal } as CSSProperties}>
                  <span className="ggf__finish" />
                  <span className="ggf__runner" data-pose={pose}>
                    <Runner avatar={p.avatar} pose={pose} />
                    {r.out && <span className="ggf__oops">Caught!</span>}
                  </span>
                </span>
                <span className="ggf__place" data-first={place === 0}>
                  <Name name={p.name} />
                  <span className="ggf__metres">{place >= 0 ? ORDINALS[place] : `${Math.floor(metres)}m`}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    );
  },
};
