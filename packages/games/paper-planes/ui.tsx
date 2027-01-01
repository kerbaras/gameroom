import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { createScene, type SceneView } from './scene';
import './paper-planes.css';

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

export const paperPlanesUi: GameUi<SceneView> = {
  Tv({ view, players, now }) {
    useTicker();
    const canvas = useRef<HTMLCanvasElement>(null);
    const dusk = useRef<HTMLCanvasElement>(null);
    // The canvas draws every frame from whatever the newest view and player list are.
    const latest = useRef({ view, players, now });
    latest.current = { view, players, now };
    useEffect(() => {
      const scene = createScene(canvas.current!, dusk.current!);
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
        <canvas ref={dusk} className="pln__dusk" aria-hidden />
        <canvas ref={canvas} className="pln__sky" data-testid="pln-sky" data-sky={view.sky ?? 'lakeside'} />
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

};
