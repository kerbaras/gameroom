import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { useFit } from '@tapup/engine/client/fit';
import { CueSprite } from '@tapup/engine/client/sprites';
import { stageLegacyAsked, useStage } from '@tapup/engine/client/stage';
import { CHIP_ROW, createScene, type SceneView } from './scene';
import './updraft.css';

interface TvView extends SceneView {
  endsAt: number;
}
/** A player's name on their score chip, in letters small enough for all of it to show. */
function Name({ name }: { name: string }) {
  return (
    <span className="ud__name" data-testid="ud-name" ref={useFit<HTMLSpanElement>(name)}>
      {name}
    </span>
  );
}

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

type TvProps = Parameters<GameUi<TvView>['Tv']>[0];

/** The scene draws every frame from whatever the newest view and player list are. */
function useLatest(props: TvProps) {
  const latest = useRef(props);
  latest.current = props;
  return latest;
}

/** What the sky says about its course, for whoever reads the page rather than the picture. */
const courseOf = (view: TvView) => ({
  'data-gates': view.course.filter((mark) => mark.half > 0).length,
  'data-sways': view.course.some((mark) => mark.sway),
});

function Sky(props: TvProps) {
  const latest = useLatest(props);
  const sky = useStage((stage) => {
    const scene = createScene(stage);
    return () => {
      const { view, players, now } = latest.current;
      scene.draw(view, players, now());
    };
  }, { background: '#1e9bff' });
  return <div ref={sky} className="ud__sky" data-testid="ud-sky" {...courseOf(props.view)} />;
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
  return <canvas ref={canvas} className="ud__sky" data-testid="ud-sky" data-renderer="legacy" {...courseOf(props.view)} />;
}

export const updraftUi: GameUi<TvView> = {
  Tv(props) {
    const { view, players, now } = props;
    useTicker();

    const t = now();
    const flown = Math.min(1, Math.max(0, (t - view.startsAt) / view.runMs));
    const banner =
      t < view.startsAt ? `${secondsLeft(view.startsAt, t)}` : t < view.startsAt + 900 ? 'Go!' : flown >= 1 ? 'Finish!' : '';
    const board = players.filter((p) => p.id in view.flyers).sort((a, b) => view.flyers[b.id]!.score - view.flyers[a.id]!.score);
    return (
      <div className="ud">
        {stageLegacyAsked() ? <LegacySky {...props} /> : <Sky {...props} />}
        <ol className={board.length > CHIP_ROW ? 'ud__board ud__board--full' : 'ud__board'}>
          {board.map((p) => (
            <li key={p.id} className="ud__flyer" data-testid="ud-flyer" style={{ '--player': p.color } as CSSProperties}>
              <AvatarSprite className="ud__face" avatar={p.avatar} label="" />
              <Name name={p.name} />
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
