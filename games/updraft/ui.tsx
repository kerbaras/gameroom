import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '../../shared/game-sdk';
import { AvatarSprite } from '../../client/avatar';
import { useTicker } from '../../client/clock';
import { GestureSurface } from '../../client/gestures';
import { createScene, type SceneView } from './scene';
import './updraft.css';

interface TvView extends SceneView {
  endsAt: number;
}
interface PadView {
  startsAt: number;
  endsAt: number;
  finishAt: number;
  hold: boolean;
  score: number;
  streak: number;
  bumps: number;
}
type Input = { hold: boolean; at: number };

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

export const updraftUi: GameUi<Input, TvView, PadView> = {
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
    const flown = Math.min(1, Math.max(0, (t - view.startsAt) / view.runMs));
    const banner =
      t < view.startsAt ? `${secondsLeft(view.startsAt, t)}` : t < view.startsAt + 900 ? 'Go!' : flown >= 1 ? 'Finish!' : '';
    const board = players.filter((p) => p.id in view.flyers).sort((a, b) => view.flyers[b.id]!.score - view.flyers[a.id]!.score);
    return (
      <div className="ud">
        <canvas ref={canvas} className="ud__sky" data-testid="ud-sky" />
        <ol className="ud__board">
          {board.map((p) => (
            <li key={p.id} className="ud__flyer" data-testid="ud-flyer" style={{ '--player': p.color } as CSSProperties}>
              <AvatarSprite className="ud__face" avatar={p.avatar} label="" />
              <span className="ud__name">{p.name}</span>
              <span className="ud__score" data-testid="ud-score">
                {view.flyers[p.id]!.score}
              </span>
            </li>
          ))}
        </ol>
        <div className="ud__route" role="progressbar" aria-label="Distance flown" aria-valuenow={Math.round(flown * 100)}>
          <span className="ud__flown" style={{ width: `${flown * 100}%` }} />
        </div>
        {banner && (
          <p key={banner} className="ud__banner" data-testid="ud-banner">
            {banner}
          </p>
        )}
        {t < view.startsAt && <p className="ud__how">Hold your phone to climb. Let go to sink.</p>}
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker();
    // What the finger is doing now; the view only catches up after a round trip.
    const [held, setHeld] = useState(false);
    // A phone that reloaded mid-climb has no finger on it yet, and the lift it missed will never come.
    useEffect(() => {
      if (view.hold) send({ hold: false, at: Date.now() });
    }, []);
    const steer = (hold: boolean) => {
      if (hold === held) return;
      setHeld(hold);
      // The phone's own clock orders the changes, so one that arrives late cannot undo a newer one.
      send({ hold, at: Date.now() });
      if (hold) navigator.vibrate?.(12);
    };

    const t = now();
    const waiting = t < view.startsAt;
    const landed = t >= view.finishAt;
    const climbing = held && !landed;
    return (
      <GestureSurface
        className={`ud-pad${climbing ? ' ud-pad--up' : ''}`}
        data-state={climbing ? 'climbing' : 'sinking'}
        aria-label="Hold to climb, let go to sink"
        disabled={landed}
        onPress={() => steer(true)}
        onRelease={() => steer(false)}
      >
        <span className="ud-pad__arrow" aria-hidden="true">
          {climbing ? '▲' : '▼'}
        </span>
        <span className="ud-pad__big" data-testid="ud-pad-score">
          {waiting ? secondsLeft(view.startsAt, t) : view.score}
        </span>
        <span className="ud-pad__hint">
          {landed
            ? 'Landed!'
            : waiting
              ? 'Hold to climb, let go to sink'
              : view.streak > 1
                ? `${view.streak} gates in a row!`
                : climbing
                  ? 'Climbing… let go to sink'
                  : 'Hold anywhere to climb'}
        </span>
      </GestureSurface>
    );
  },
};
