import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { useFit } from '@tapup/engine/client/fit';
import { stageLegacyAsked, useStage } from '@tapup/engine/client/stage';
import { bayOf, metres as metresOf } from './logic';
import { createScene, type SceneView } from './scene';
import './jetski-dash.css';

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/** A row of score chips holds this many: a fuller room gets a second row. */
const ROW = 4;

/** A player's name on their score chip, in letters small enough for all of it to show. */
function Name({ name }: { name: string }) {
  return (
    <span className="jd__name" data-testid="jd-name" ref={useFit<HTMLSpanElement>(name)}>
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

function Bay(props: TvProps) {
  const latest = useLatest(props);
  const bay = useStage((stage) => {
    const scene = createScene(stage);
    return () => {
      const { view, players, now } = latest.current;
      scene.draw(view, players, now());
    };
  }, { background: '#2aa5e8' });
  return <div ref={bay} className="jd__bay" data-testid="jd-bay" data-bay={props.view.bay ?? 'lagoon'} />;
}

/** TEMPORARY, with `legacy-scene.ts`: the drawing from before the stage, fetched only by `?stage=legacy`. */
function LegacyBay(props: TvProps) {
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
  return <canvas ref={canvas} className="jd__bay" data-testid="jd-bay" data-renderer="legacy" data-bay={props.view.bay ?? 'lagoon'} />;
}

export const jetskiDashUi: GameUi<SceneView> = {
  Tv(props) {
    const { view, players, now } = props;
    useTicker();

    const t = now();
    // Once the line is crossed the chips hold the scores the results will show, though everyone rides on for the photo.
    const metres = (id: string) => view.final?.[id] ?? metresOf(view.riders[id]!.d, bayOf(view.bay));
    const board = players.filter((p) => p.id in view.riders).sort((a, b) => metres(b.id) - metres(a.id));
    const ridden = Math.min(1, Math.max(0, ...board.map((p) => view.riders[p.id]!.d)) / view.runMs);
    const banner = view.final ? 'Finish!' : t < view.startsAt ? `${secondsLeft(view.startsAt, t)}` : t < view.startsAt + 900 ? 'Go!' : '';
    return (
      <div className="jd">
        {stageLegacyAsked() ? <LegacyBay {...props} /> : <Bay {...props} />}
        <ol className="jd__board" data-crowd={board.length > ROW || undefined}>
          {board.map((p) => (
            <li key={p.id} className="jd__rider" data-testid="jd-rider" style={{ '--player': p.color } as CSSProperties}>
              <AvatarSprite className="jd__face" avatar={p.avatar} label="" />
              <Name name={p.name} />
              <span className="jd__metres" data-testid="jd-metres">
                {metres(p.id)} m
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
