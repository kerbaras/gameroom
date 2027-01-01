import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { bayOf, metres as metresOf } from './logic';
import { createScene, type SceneView } from './scene';
import './jetski-dash.css';

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

export const jetskiDashUi: GameUi<SceneView> = {
  Tv({ view, players, now }) {
    useTicker();
    const canvas = useRef<HTMLCanvasElement>(null);
    const stage = useRef<HTMLCanvasElement>(null);
    // The canvas draws every frame from whatever the newest view and player list are.
    const latest = useRef({ view, players, now });
    latest.current = { view, players, now };
    useEffect(() => {
      const scene = createScene(canvas.current!, stage.current!);
      let frame = requestAnimationFrame(function draw() {
        const { view, players, now } = latest.current;
        scene.draw(view, players, now());
        frame = requestAnimationFrame(draw);
      });
      return () => cancelAnimationFrame(frame);
    }, []);

    const t = now();
    // Once the line is crossed the chips hold the scores the results will show, though everyone rides on for the photo.
    const metres = (id: string) => view.final?.[id] ?? metresOf(view.riders[id]!.d, bayOf(view.bay));
    const board = players.filter((p) => p.id in view.riders).sort((a, b) => metres(b.id) - metres(a.id));
    const ridden = Math.min(1, Math.max(0, ...board.map((p) => view.riders[p.id]!.d)) / view.runMs);
    const banner = view.final ? 'Finish!' : t < view.startsAt ? `${secondsLeft(view.startsAt, t)}` : t < view.startsAt + 900 ? 'Go!' : '';
    return (
      <div className="jd">
        <canvas ref={stage} className="jd__water" aria-hidden />
        <canvas ref={canvas} className="jd__bay" data-testid="jd-bay" data-bay={view.bay ?? 'lagoon'} />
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

};
