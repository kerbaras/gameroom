import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '../../engine/game-sdk';
import { AvatarSprite } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface, useMotionAccess, useTilt } from '../../engine/client/gestures';
import { createScene, type SceneView } from './scene';
import './paper-planes.css';

interface PadView {
  startsAt: number;
  place: number;
  of: number;
  metres: number;
  rings: number;
  steer: number;
  stalling: boolean;
  down: boolean;
  over: boolean;
}
type Input = { steer: number; at: number };

/** A tilt smaller than this is a hand that is not quite still, not a climb or a dive. */
const DEAD_ZONE = 0.12;
/** Tilts are sent no more often than this, and only when they have changed by `STEER_STEP`. */
const SEND_GAP_MS = 60;
const STEER_STEP = 0.08;
/** An unchanged tilt is said again this often, so the server knows the phone is still there. */
const REPEAT_MS = 500;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

export const paperPlanesUi: GameUi<Input, SceneView, PadView> = {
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
    const board = players.filter((p) => p.id in view.planes).sort((a, b) => view.planes[b.id]!.x - view.planes[a.id]!.x);
    const banner = view.over ? 'Splashdown!' : t < view.startsAt ? `${secondsLeft(view.startsAt, t)}` : t < view.startsAt + 900 ? 'Throw!' : '';
    return (
      <div className="pln">
        <canvas ref={canvas} className="pln__sky" data-testid="pln-sky" />
        <ol className="pln__board">
          {board.map((p) => {
            const plane = view.planes[p.id]!;
            return (
              <li key={p.id} className="pln__flier" data-testid="pln-flier" data-down={plane.downAt >= 0 || undefined} style={{ '--player': p.color } as CSSProperties}>
                <AvatarSprite className="pln__face" avatar={p.avatar} label="" />
                <span className="pln__name">{p.name}</span>
                <span className="pln__metres" data-testid="pln-metres">
                  {Math.max(0, Math.round(plane.x))} m
                </span>
                <span className="pln__rings" data-testid="pln-rings" aria-label={`${plane.rings} rings`}>
                  {plane.rings}
                </span>
              </li>
            );
          })}
        </ol>
        {banner && (
          <p key={banner} className="pln__banner" data-testid="pln-banner">
            {banner}
          </p>
        )}
        {t < view.startsAt && <p className="pln__how">Tilt back to climb, forward to dive. Thread the rings!</p>}
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker();
    const canTilt = useMotionAccess() === 'granted';
    // A phone can allow motion and still never report any (a laptop, a tablet with no sensor): it is tilt once one arrives.
    const [tilting, setTilting] = useState(false);
    const [steer, setSteer] = useState(0);
    const lean = useRef(0);
    const finger = useRef<number | null>(null);
    const held = useRef(0);
    const sent = useRef({ steer: 0, at: 0 });
    const done = view.down || view.over;
    const live = useRef({ send, done });
    live.current = { send, done };

    const say = (force = false) => {
      const want = finger.current ?? lean.current;
      setSteer(want);
      if (live.current.done) return;
      const since = Date.now() - sent.current.at;
      const turned = Math.abs(want - sent.current.steer);
      // Levelling out and a finger landing or lifting go out at once; a slow tilt is thinned out.
      const due = force || (turned > 0 && want === 0) || (turned >= STEER_STEP && since >= SEND_GAP_MS) || since >= REPEAT_MS;
      if (!due) return;
      // The phone's own clock orders the tilts, so one that arrives late cannot undo a newer one.
      sent.current = { steer: want, at: Math.max(Date.now(), sent.current.at + 1) };
      live.current.send(sent.current);
    };

    // Tipping the top of the phone back toward you pulls the nose up, like a stick.
    useTilt(({ y }) => {
      if (!tilting) setTilting(true);
      lean.current = Math.abs(y) < DEAD_ZONE ? 0 : Math.round(((y - Math.sign(y) * DEAD_ZONE) / (1 - DEAD_ZONE)) * 50) / 50;
      say();
    }, canTilt);
    // Also the first word after a reload: the server may still hold a tilt from before it.
    useEffect(() => {
      say(true);
      const id = window.setInterval(say, REPEAT_MS / 2);
      return () => clearInterval(id);
    }, []);

    const t = now();
    const waiting = t < view.startsAt;
    const nose = done ? 'level' : steer > 0 ? 'climb' : steer < 0 ? 'dive' : 'level';
    return (
      <GestureSurface
        className="pln-pad"
        data-state={nose}
        aria-label={tilting ? 'Tilt back to climb and forward to dive, or hold the top or bottom half' : 'Hold the top half to climb, the bottom half to dive'}
        disabled={done}
        onPress={({ y }) => {
          held.current++;
          finger.current = y < 0.5 ? 1 : -1;
          navigator.vibrate?.(10);
          say(true);
        }}
        onRelease={() => {
          held.current = 0;
          finger.current = null;
          say(true);
        }}
        // Arrow keys have no release: up and down hold the nose there until left or right levels it. A thumb that slides while it holds is not a swipe.
        onSwipe={(dir) => {
          if (held.current) return;
          finger.current = dir === 'up' ? 1 : dir === 'down' ? -1 : null;
          say(true);
        }}
      >
        <span className={`pln-pad__half${nose === 'climb' ? ' pln-pad__half--on' : ''}`} aria-hidden="true">
          ▲
        </span>
        <span className="pln-pad__big" data-testid="pln-pad-metres">
          {waiting ? secondsLeft(view.startsAt, t) : `${view.metres} m`}
        </span>
        <span className="pln-pad__stick" data-testid="pln-pad-control" data-control={tilting ? 'tilt' : 'touch'} aria-hidden="true">
          <span className="pln-pad__bubble" style={{ top: `${50 - (done ? 0 : steer) * 42}%` }} />
        </span>
        <span className="pln-pad__hint" data-testid="pln-pad-hint">
          {done
            ? `Splashdown! ${ordinal(view.place)} of ${view.of}`
            : view.stalling
              ? 'Stalling! Nose down!'
              : tilting
                ? 'Tilt back to climb, forward to dive'
                : 'Hold the top to climb, the bottom to dive'}
        </span>
        <span className={`pln-pad__half${nose === 'dive' ? ' pln-pad__half--on' : ''}`} aria-hidden="true">
          ▼
        </span>
      </GestureSurface>
    );
  },
};
