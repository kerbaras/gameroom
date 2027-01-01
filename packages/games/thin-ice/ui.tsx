import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { useFit } from '@tapup/engine/client/fit';
import { stageLegacyAsked, useStage } from '@tapup/engine/client/stage';
import { CRACKS, ROUNDS } from './logic';
import { createScene, type SceneView } from './scene';
import './thin-ice.css';

interface TvView extends SceneView {
  thawAt: number;
}
const THAW_SHOW_MS = 1_800;
const GO_SHOW_MS = 900;
/** How much of the TV's width the banner may take. */
const BANNER_FILL = 0.92;
/** Past this many players the score pills stack the name over the score. */
const PILL_ROW = 4;
/** A player's name on their score pill, in letters small enough for all of it to show. */
function Name({ name }: { name: string }) {
  return (
    <span className="ti__name" data-testid="ti-name" ref={useFit<HTMLSpanElement>(name)}>
      {name}
    </span>
  );
}

/** The first round's line under the countdown: the controls, and what this rink does that the open one does not. */
const how = ({ cracks = CRACKS, tiles, startsAt }: SceneView) =>
  cracks < CRACKS
    ? 'Swipe to hop, tap to stomp. Thin ice: it breaks at the second crack.'
    : tiles.some(([, goneAt]) => goneAt && goneAt < startsAt)
      ? 'Swipe to hop, tap to stomp. Swipe at a hole to leap it.'
      : 'Swipe to hop, tap to stomp. Every step cracks the ice.';
const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

type TvProps = Parameters<GameUi<TvView>['Tv']>[0];

/** The scene draws every frame from whatever the newest view and player list are. */
function useLatest(props: TvProps) {
  const latest = useRef(props);
  latest.current = props;
  return latest;
}

/** What the tests read off the lake, whichever way it is drawn. */
const lakeFacts = ({ cols, rows, cracks, tiles, startsAt }: TvView) => ({
  'data-cols': cols,
  'data-rows': rows,
  'data-cracks': cracks,
  'data-holes': tiles.flatMap(([, goneAt], i) => (goneAt && goneAt < startsAt ? [i] : [])).join(' '),
});

function Lake(props: TvProps) {
  const latest = useLatest(props);
  const lake = useStage((stage) => {
    const scene = createScene(stage);
    return () => {
      const { view, players, now } = latest.current;
      scene.draw(view, players, now());
    };
  }, { background: '#30239a' });
  return <div ref={lake} className="ti__lake" data-testid="ti-lake" {...lakeFacts(props.view)} />;
}

/** TEMPORARY, with `legacy-scene.ts`: the drawing from before the stage, fetched only by `?stage=legacy`. */
function LegacyLake(props: TvProps) {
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
  return <canvas ref={canvas} className="ti__lake" data-testid="ti-lake" data-renderer="legacy" {...lakeFacts(props.view)} />;
}

export const thinIceUi: GameUi<TvView> = {
  Tv(props) {
    const { view, players, now } = props;
    useTicker();
    // A banner wider than the TV is scaled down to fit it.
    const words = useRef<HTMLSpanElement>(null);
    const [fit, setFit] = useState(1);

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
    useLayoutEffect(() => {
      const el = words.current;
      setFit(el ? Math.min(1, (el.parentElement!.clientWidth * BANNER_FILL) / el.offsetWidth) : 1);
    }, [banner]);
    return (
      <div className="ti">
{stageLegacyAsked() ? <LegacyLake {...props} /> : <Lake {...props} />}
        <ol className={`ti__board${cast.length > PILL_ROW ? ' ti__board--full' : ''}`}>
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
                <Name name={p.name} />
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
            <span ref={words} className="ti__words" style={{ transform: `scale(${fit})` }}>
              {banner}
            </span>
          </p>
        )}
        {waiting && (
          <p className="ti__how">
            Round {view.round} of {ROUNDS} · {view.round > 1 ? 'Last one dry wins' : how(view)}
          </p>
        )}
      </div>
    );
  },
};
