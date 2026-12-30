import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { ROUNDS } from './logic';
import { createScene, type SceneView } from './scene';
import './thin-ice.css';

interface TvView extends SceneView {
  thawAt: number;
}
const THAW_SHOW_MS = 1_800;
const GO_SHOW_MS = 900;
const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

export const thinIceUi: GameUi<never, TvView> = {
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
    const cast = players.filter((p) => p.id in view.skaters);
    const dry = cast.filter((p) => !view.skaters[p.id]!.fellAt);
    const waiting = t < view.startsAt;
    const banner = view.overAt
      ? dry[0]
        ? `${dry[0].name} stays dry!`
        : 'Everyone is soaked!'
      : waiting
        ? `${secondsLeft(view.startsAt, t)}`
        : t < view.startsAt + GO_SHOW_MS
          ? 'Go!'
          : t >= view.thawAt && t < view.thawAt + THAW_SHOW_MS
            ? 'The ice is melting!'
            : '';
    return (
      <div className="ti">
        <canvas ref={canvas} className="ti__lake" data-testid="ti-lake" />
        <ol className={`ti__board${cast.length > 6 ? ' ti__board--full' : ''}`}>
          {cast.map((p) => {
            const k = view.skaters[p.id]!;
            return (
              <li
                key={p.id}
                className={`ti__skater${k.fellAt ? ' ti__skater--wet' : ''}`}
                data-testid="ti-skater"
                data-x={k.x}
                data-y={k.y}
                data-wet={!!k.fellAt}
                style={{ '--player': p.color } as CSSProperties}
              >
                <AvatarSprite className="ti__face" avatar={p.avatar} label="" action={k.fellAt ? 'lose' : 'idle'} />
                <span className="ti__name">{p.name}</span>
                <span className="ti__score" data-testid="ti-score">
                  {k.score}
                </span>
                {view.overAt > 0 && k.won > 0 && <span className="ti__won">+{k.won}</span>}
              </li>
            );
          })}
        </ol>
        {banner && (
          <p key={banner} className={`ti__banner${banner.length > 3 ? ' ti__banner--long' : ''}`} data-testid="ti-banner">
            {banner}
          </p>
        )}
        {waiting && (
          <p className="ti__how">
            Round {view.round} of {ROUNDS} · {view.round === 1 ? 'Swipe to hop, tap to stomp. Every step cracks the ice.' : 'Last one dry wins'}
          </p>
        )}
      </div>
    );
  },
};
