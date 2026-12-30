import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface, type Press } from '@tapup/engine/client/gestures';
import { CueSprite } from '@tapup/engine/client/sprites';
import { PLAY_MS, SKY_H, WAVES, stationOf, timeline, type Station } from './logic';
import { LIVERY, createScene, type SceneView } from './scene';
import './star-crew.css';

interface TvView extends SceneView {
  endsAt: number;
}
interface PadView {
  startsAt: number;
  seats: Station[];
  ship: number;
  ships: number;
  score: number;
  hits: number;
}
type Control = 'x' | 'y' | 'rot' | 'fire';
type Input = { c: Control; v: number; at: number };

const JOBS: Record<Station, { name: string; how: string }> = {
  lift: { name: 'Up & Down', how: 'Hold the top to climb, the bottom to dive' },
  strafe: { name: 'Left & Right', how: 'Hold a side to fly that way' },
  aim: { name: 'Aim', how: 'Hold the top or bottom to turn the cannon' },
  fire: { name: 'Fire', how: 'Tap anywhere to shoot' },
  steer: { name: 'Pilot', how: 'Hold an edge to fly that way' },
  gun: { name: 'Gunner', how: 'Hold top or bottom to aim, tap the middle to shoot' },
};
/** The phone tells the server it is still holding this often, well inside the time a hold lasts unconfirmed. */
const CONFIRM_MS = 500;

/** What a finger at (x, y) of the surface does at `station`: both 0..1. */
export function touchOf(station: Station, x: number, y: number): { c: Control; v: number } {
  const upDown = y < 0.5 ? -1 : 1;
  if (station === 'fire') return { c: 'fire', v: 1 };
  if (station === 'lift') return { c: 'y', v: upDown };
  if (station === 'aim') return { c: 'rot', v: upDown };
  if (station === 'strafe') return { c: 'x', v: x < 0.5 ? -1 : 1 };
  if (station === 'gun') return y < 0.3 || y > 0.7 ? { c: 'rot', v: upDown } : { c: 'fire', v: 1 };
  // The pilot's pad is cut corner to corner: the nearest edge wins.
  return Math.abs(x - 0.5) > Math.abs(y - 0.5) ? { c: 'x', v: x < 0.5 ? -1 : 1 } : { c: 'y', v: upDown };
}

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

export const starCrewUi: GameUi<Input, TvView, PadView> = {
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

    const t = now() - view.startsAt;
    const { wave, phase, until } = timeline(t);
    const left = secondsLeft(until, t);
    const banner =
      phase === 'ready' ? `${left}` : phase === 'over' ? 'Mission complete!' : phase === 'swap' ? 'Swap seats!' : t - (until - 24_000) < 900 ? 'Go!' : '';
    const byId = new Map(players.map((p) => [p.id, p]));
    /** Words go in whichever half of the sky the ships are not in, so they never cover the crew. */
    const shipsLow = view.ships.reduce((sum, ship) => sum + ship.y, 0) / Math.max(1, view.ships.length) > SKY_H / 2 - 0.2;
    return (
      <div className="sc" data-phase={phase}>
        <canvas ref={canvas} className="sc__sky" data-testid="sc-sky" />
        <p className="sc__wave" data-testid="sc-wave">
          Wave {Math.min(WAVES, wave + 1)}/{WAVES}
          {phase === 'play' && <span className="sc__clock">{left}</span>}
        </p>
        <div className="sc__route" role="progressbar" aria-label="Mission flown" aria-valuenow={Math.round(Math.min(1, Math.max(0, t / PLAY_MS)) * 100)}>
          <span className="sc__flown" style={{ width: `${Math.min(1, Math.max(0, t / PLAY_MS)) * 100}%` }} />
        </div>
        <div className="sc__crews">
          {view.ships.map((ship, i) => (
            <section key={ship.crew.join()} className="sc__crew" data-testid="sc-crew" style={{ '--ship': LIVERY[i % LIVERY.length]![0] } as CSSProperties}>
              <span className="sc__score" data-testid="sc-score">
                {ship.score}
              </span>
              <ul className="sc__seats">
                {ship.crew.map((id, seat) => {
                  const player = byId.get(id);
                  const station = stationOf(ship.crew.length, seat, wave);
                  return (
                    player && (
                      <li key={id} className="sc__seat" data-testid="sc-seat" data-station={station} style={{ '--player': player.color } as CSSProperties}>
                        <AvatarSprite className="sc__face" avatar={player.avatar} label={player.name} />
                        <span className="sc__who">
                          <span className="sc__name">{player.name}</span>
                          <span className="sc__job">{JOBS[station].name}</span>
                        </span>
                      </li>
                    )
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
        {banner && (
          <p key={banner} className={`sc__banner${banner.length > 3 ? ` sc__banner--words sc__banner--${shipsLow ? 'high' : 'low'}` : ''}`} data-testid="sc-banner">
            {banner}
          </p>
        )}
        {phase === 'ready' && <p className="sc__how">One ship, one job each. Check your phone for your station!</p>}
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker();
    const t = now() - view.startsAt;
    const { wave, phase, until } = timeline(t);
    const station = view.seats[Math.min(wave, view.seats.length - 1)]!;
    const live = phase === 'play';
    /** The direction the first finger is holding, if any. */
    const [held, setHeld] = useState<{ c: Control; v: number } | null>(null);
    /** The same, for a release in the same tick as its press: a screen reader's activation is both at once. */
    const holding = useRef<{ c: Control; v: number; at: number } | null>(null);
    const hold = (touch: { c: Control; v: number; at: number } | null) => {
      holding.current = touch;
      setHeld(touch);
    };
    const [shots, setShots] = useState(0);
    const finger = useRef(false);
    const latest = useRef({ send, now });
    latest.current = { send, now };

    // A new seat starts with nothing held; the server lets go of the old one itself.
    useEffect(() => hold(null), [station, live]);
    useEffect(() => {
      if (!held) return;
      const again = window.setInterval(() => latest.current.send({ ...held, at: Math.round(latest.current.now()) }), CONFIRM_MS);
      return () => clearInterval(again);
    }, [held]);

    const press = (p: Press) => {
      const touch = touchOf(station, p.x, p.y);
      // The server hears when the finger landed, not when this message gets there.
      const at = Math.round(now() - Math.max(0, performance.now() - p.at));
      if (touch.c === 'fire') {
        send({ ...touch, at });
        setShots((n) => n + 1);
        navigator.vibrate?.(10);
      } else if (!finger.current) {
        send({ ...touch, at });
        hold({ ...touch, at });
      }
      finger.current = true;
    };
    const release = () => {
      finger.current = false;
      const was = holding.current;
      if (!was) return;
      // The server takes the later of the two, so a release is never stamped with its own press's time.
      send({ c: was.c, v: 0, at: Math.max(was.at + 1, Math.round(now())) });
      hold(null);
    };

    const next = view.seats[Math.min(wave + 1, view.seats.length - 1)]!;
    const zone = (c: Control, v: number) => `sc-pad__zone sc-pad__zone--${c}${v < 0 ? 'a' : 'b'}${held?.c === c && held.v === v ? ' sc-pad__zone--on' : ''}`;
    const controls = new Set((['x', 'y', 'rot', 'fire'] as const).filter((c) => [0.1, 0.5, 0.9].some((x) => [0.1, 0.5, 0.9].some((y) => touchOf(station, x, y).c === c))));
    return (
      <GestureSurface
        className={`sc-pad sc-pad--${station}`}
        data-state={held ? `${held.c}${held.v}` : 'idle'}
        aria-label={`${JOBS[station].name}: ${JOBS[station].how}`}
        disabled={!live}
        onPress={press}
        onRelease={release}
        style={{ '--ship': LIVERY[view.ship % LIVERY.length]![0] } as CSSProperties}
      >
        <span className="sc-pad__top">
          <span className="sc-pad__score" data-testid="sc-pad-score">
            {view.score}
          </span>
          <span className="sc-pad__wave">
            Wave {Math.min(WAVES, wave + 1)}/{WAVES}
          </span>
        </span>
        {live && (
          <span className="sc-pad__zones" aria-hidden="true">
            {controls.has('y') && <i className={zone('y', -1)}>▲</i>}
            {controls.has('y') && <i className={zone('y', 1)}>▼</i>}
            {controls.has('x') && <i className={zone('x', -1)}>◀</i>}
            {controls.has('x') && <i className={zone('x', 1)}>▶</i>}
            {controls.has('rot') && <i className={zone('rot', -1)}>▲</i>}
            {controls.has('rot') && <i className={zone('rot', 1)}>▼</i>}
            {controls.has('fire') && (
              <i key={shots} className={`sc-pad__zone sc-pad__zone--fire${shots ? ' sc-pad__zone--shot' : ''}`} />
            )}
          </span>
        )}
        <span className="sc-pad__job" data-testid="sc-pad-job">
          {phase === 'over' ? 'Mission complete!' : JOBS[station].name}
        </span>
        <span className="sc-pad__hint">
          {phase === 'ready'
            ? `Lift-off in ${secondsLeft(until, t)}. ${JOBS[station].how}`
            : phase === 'swap'
              ? `New seat in ${secondsLeft(until, t)}. ${JOBS[station].how}`
              : phase === 'over'
                ? `Your crew scored ${view.score}`
                : wave + 1 < WAVES && until - t < 5_000
                  ? `Next seat: ${JOBS[next].name}`
                  : JOBS[station].how}
        </span>
        {live && <CueSprite name={station === 'fire' ? 'tap' : 'hold'} className="sc-pad__cue" />}
      </GestureSurface>
    );
  },
};
