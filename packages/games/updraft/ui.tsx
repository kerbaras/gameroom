import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { CueSprite } from '@tapup/engine/client/sprites';
import { createScene, type SceneView } from './scene';
import './updraft.css';

interface TvView extends SceneView {
  endsAt: number;
}
/** Up to this many players, the chips have room for the name beside the score; past it the name goes over the score. */
const CHIP_NAMES = 5;
const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

export const updraftUi: GameUi<never, TvView> = {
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
        <ol className={board.length > CHIP_NAMES ? 'ud__board ud__board--full' : 'ud__board'}>
          {board.map((p) => (
            <li key={p.id} className="ud__flyer" data-testid="ud-flyer" style={{ '--player': p.color } as CSSProperties}>
              <AvatarSprite className="ud__face" avatar={p.avatar} label="" />
              <span className="ud__name" data-testid="ud-name">
                {p.name}
              </span>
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
        {t < view.startsAt && (
          <p className="ud__how">
            <CueSprite name="hold" className="ud__cue" />
            <span>
              Hold your phone to climb.
              <br />
              Let go to sink.
            </span>
          </p>
        )}
      </div>
    );
  },
};
