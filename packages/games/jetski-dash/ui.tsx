import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '../../engine/game-sdk';
import { AvatarSprite } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface, useMotionAccess, useTilt } from '../../engine/client/gestures';
import { CueSprite } from '../../engine/client/sprites';
import { METRES_PER_MS } from './logic';
import { createScene, type SceneView } from './scene';
import './jetski-dash.css';

interface PadView {
  startsAt: number;
  place: number;
  of: number;
  hits: number;
  spinning: boolean;
  steer: number;
  over: boolean;
}
type Input = { steer: number; at: number };

/** A lean smaller than this is a hand that is not quite level, not a turn. */
const DEAD_ZONE = 0.1;
/** Leans are sent no more often than this, and only when they have changed by `STEER_STEP`. */
const SEND_GAP_MS = 60;
const STEER_STEP = 0.08;
/** An unchanged lean is said again this often, so the server knows the phone is still there. */
const REPEAT_MS = 500;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

export const jetskiDashUi: GameUi<Input, SceneView, PadView> = {
  Tv({ view, players, now }) {
    useTicker();
    const canvas = useRef<HTMLCanvasElement>(null);
    // The canvas draws every frame from whatever the newest view and player list are.
    const latest = useRef({ view, players, now });
    latest.current = { view, players, now };
    useEffect(() => {
      const scene = createScene(canvas.current!);
      let frame = requestAnimationFrame(function draw() {
        const { view, players, now } = latest.current;
        scene.draw(view, players, now());
        frame = requestAnimationFrame(draw);
      });
      return () => cancelAnimationFrame(frame);
    }, []);

    const t = now();
    // Once the line is crossed the chips hold the scores the results will show, though everyone rides on for the photo.
    const metres = (id: string) => view.final?.[id] ?? Math.round(Math.min(view.riders[id]!.d, view.runMs) * METRES_PER_MS);
    const board = players.filter((p) => p.id in view.riders).sort((a, b) => metres(b.id) - metres(a.id));
    const ridden = Math.min(1, Math.max(0, ...board.map((p) => view.riders[p.id]!.d)) / view.runMs);
    const banner = view.final ? 'Finish!' : t < view.startsAt ? `${secondsLeft(view.startsAt, t)}` : t < view.startsAt + 900 ? 'Go!' : '';
    return (
      <div className="jd">
        <canvas ref={canvas} className="jd__bay" data-testid="jd-bay" />
        <ol className="jd__board">
          {board.map((p) => (
            <li key={p.id} className="jd__rider" data-testid="jd-rider" style={{ '--player': p.color } as CSSProperties}>
              <AvatarSprite className="jd__face" avatar={p.avatar} label="" />
              <span className="jd__name">{p.name}</span>
              <span className="jd__metres" data-testid="jd-metres">
                {Math.round(metres(p.id))} m
              </span>
            </li>
          ))}
        </ol>
        <div className="jd__route" role="progressbar" aria-label="Distance ridden" aria-valuenow={Math.round(ridden * 100)}>
          <span className="jd__ridden" style={{ width: `${ridden * 100}%` }} />
        </div>
        {banner && (
          <p key={banner} className="jd__banner" data-testid="jd-banner">
            {banner}
          </p>
        )}
        {t < view.startsAt && <p className="jd__how">Steer left and right. Dodge everything!</p>}
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker();
    const canTilt = useMotionAccess() === 'granted';
    // A phone can allow motion and still never report any (a laptop, a tablet with no sensor): it is tilt once a lean arrives.
    const [tilting, setTilting] = useState(false);
    const [steer, setSteer] = useState(0);
    const lean = useRef(0);
    const finger = useRef<number | null>(null);
    const held = useRef(0);
    const sent = useRef({ steer: 0, at: 0 });
    const live = useRef({ send, over: view.over });
    live.current = { send, over: view.over };

    const say = (force = false) => {
      const want = finger.current ?? lean.current;
      setSteer(want);
      if (live.current.over) return;
      const since = Date.now() - sent.current.at;
      const turned = Math.abs(want - sent.current.steer);
      // Straightening up and a finger landing or lifting go out at once; a slow lean is thinned out.
      const due = force || (turned > 0 && want === 0) || (turned >= STEER_STEP && since >= SEND_GAP_MS) || since >= REPEAT_MS;
      if (!due) return;
      // The phone's own clock orders the leans, so one that arrives late cannot undo a newer one.
      sent.current = { steer: want, at: Math.max(Date.now(), sent.current.at + 1) };
      live.current.send(sent.current);
    };

    useTilt(({ x }) => {
      if (!tilting) setTilting(true);
      lean.current = Math.abs(x) < DEAD_ZONE ? 0 : Math.round(((x - Math.sign(x) * DEAD_ZONE) / (1 - DEAD_ZONE)) * 50) / 50;
      say();
    }, canTilt);
    // Also the first word after a reload: the server may still hold a lean from before it.
    useEffect(() => {
      say(true);
      const id = window.setInterval(say, REPEAT_MS / 2);
      return () => clearInterval(id);
    }, []);

    const t = now();
    const waiting = t < view.startsAt;
    const side = steer < 0 ? 'left' : steer > 0 ? 'right' : 'straight';
    return (
      <GestureSurface
        className="jd-pad"
        data-state={side}
        aria-label={tilting ? 'Tilt to steer, or hold the left or right side' : 'Hold the left or right side to steer'}
        disabled={view.over}
        onPress={({ x }) => {
          held.current++;
          finger.current = x < 0.5 ? -1 : 1;
          navigator.vibrate?.(10);
          say(true);
        }}
        onHandover={({ x }) => {
          finger.current = x < 0.5 ? -1 : 1;
          say(true);
        }}
        onRelease={() => {
          held.current = 0;
          finger.current = null;
          say(true);
        }}
        // Arrow keys have no release: left and right steer until up or down straightens. A thumb that slides while it holds is not a swipe.
        onSwipe={(dir) => {
          if (held.current) return;
          finger.current = dir === 'left' ? -1 : dir === 'right' ? 1 : null;
          say(true);
        }}
      >
        <span className="jd-pad__big" data-testid="jd-pad-place">
          {waiting ? secondsLeft(view.startsAt, t) : ordinal(view.place)}
        </span>
        <CueSprite className="jd-pad__cue" name={tilting ? 'tilt' : 'hold'} />
        <span className="jd-pad__wheel" data-testid="jd-pad-control" data-control={tilting ? 'tilt' : 'touch'} aria-hidden="true">
          <span className={`jd-pad__side${side === 'left' ? ' jd-pad__side--on' : ''}`}>◀</span>
          <span className="jd-pad__level">
            <span className="jd-pad__bubble" style={{ left: `${50 + steer * 42}%` }} />
          </span>
          <span className={`jd-pad__side${side === 'right' ? ' jd-pad__side--on' : ''}`}>▶</span>
        </span>
        <span className="jd-pad__hint">
          {view.over
            ? 'Finish!'
            : view.spinning
              ? 'Splash! Hang on…'
              : tilting
                ? 'Tilt to steer'
                : 'Hold a side to steer'}
        </span>
      </GestureSurface>
    );
  },
};
