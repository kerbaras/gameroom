import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { useFit } from '@tapup/engine/client/fit';
import { stageLegacyAsked, useStage } from '@tapup/engine/client/stage';
import { createScene, type SceneView } from './scene';
import './paper-planes.css';

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/** A row of score chips holds this many: a fuller room gets a second row. */
const ROW = 4;

/** A player's name on their score chip, in letters small enough for all of it to show. */
function Name({ name }: { name: string }) {
  return (
    <span className="pln__name" data-testid="pln-name" ref={useFit<HTMLSpanElement>(name)}>
      {name}
    </span>
  );
}

type TvProps = Parameters<GameUi<SceneView>['Tv']>[0];

/** The scene draws every frame from whatever the newest view and player list are. */
function useLatest(props: TvProps) {
  const latest = useRef(props);
  latest.current = props;
  return latest;
}

function Sky(props: TvProps) {
  const latest = useLatest(props);
  const sky = useStage((stage) => {
    const scene = createScene(stage);
    return () => {
      const { view, players, now } = latest.current;
      scene.draw(view, players, now());
    };
  }, { background: '#5b3f93' });
  return <div ref={sky} className="pln__sky" data-testid="pln-sky" data-sky={props.view.sky ?? 'lakeside'} />;
}

/** TEMPORARY, with `legacy-scene.ts`: the drawing from before the stage, fetched only by `?stage=legacy`. */
function LegacySky(props: TvProps) {
  const latest = useLatest(props);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let frame = 0;
    let gone = false;
    import('./legacy-scene').then(({ createScene }) => {
      if (gone) return;
      const scene = createScene(canvas.current!);
      frame = requestAnimationFrame(function draw() {
        const { view, players, now } = latest.current;
        scene.draw(view, players, now());
        frame = requestAnimationFrame(draw);
      });
    }, console.error);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
    };
  }, []);
  return <canvas ref={canvas} className="pln__sky" data-testid="pln-sky" data-renderer="legacy" data-sky={props.view.sky ?? 'lakeside'} />;
}

export const paperPlanesUi: GameUi<SceneView> = {
  Tv(props) {
    const { view, players, now } = props;
    useTicker();

    const t = now();
    const board = players.filter((p) => p.id in view.planes).sort((a, b) => view.planes[b.id]!.x - view.planes[a.id]!.x);
    const banner = view.over ? 'Splashdown!' : t < view.startsAt ? `${secondsLeft(view.startsAt, t)}` : t < view.startsAt + 900 ? 'Throw!' : '';
    return (
      <div className="pln">
        {stageLegacyAsked() ? <LegacySky {...props} /> : <Sky {...props} />}
        <ol className="pln__board" data-crowd={board.length > ROW || undefined}>
          {board.map((p) => {
            const plane = view.planes[p.id]!;
            return (
              <li key={p.id} className="pln__flier" data-testid="pln-flier" data-down={plane.downAt >= 0 || undefined} style={{ '--player': p.color } as CSSProperties}>
                <AvatarSprite className="pln__face" avatar={p.avatar} label="" />
                <Name name={p.name} />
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
