import { Suspense, lazy, useRef, type CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { useTicker } from '@tapup/engine/client/clock';
import { useStage } from '@tapup/engine/client/stage';
import { RELEASE_MS, frameDone, scoreOf, type Bowler, type Shot, type boardwalkBowl } from './logic';
import { PIN_COUNT, pinsIn } from './physics';
import { RACKS, setupOf } from './racks';
import { createScene, type Box } from './scene';
import './boardwalk-bowl.css';

type TvView = ReturnType<typeof boardwalkBowl.tvView>;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/** A frame as it is written on a score sheet: X for a strike, / for a spare, - for a miss. */
export function marks(balls: number[]): string {
  let standing = PIN_COUNT;
  let first = true;
  return balls
    .map((pins) => {
      const strike = first && pins === PIN_COUNT;
      standing -= pins;
      first = standing === 0;
      if (standing > 0) return pins === 0 ? '-' : String(pins);
      standing = PIN_COUNT;
      return strike ? 'X' : '/';
    })
    .join('');
}

/** What a ball did, in the words shouted over the lane. */
function callOf(shot: Shot): string {
  const fell = pinsIn(shot.before) - pinsIn(shot.after);
  if (shot.after === 0) return shot.fresh ? 'Strike!' : 'Spare!';
  return fell === 0 ? 'Miss' : String(fell);
}

/** The game is final once it is over and the last ball on every lane has come to rest. */
export const isFinal = (view: TvView, t: number) => view.phase === 'over' && Object.values(view.bowlers).every((b) => t >= b.readyAt);

/** The line over the lanes. */
export function headlineOf(view: TvView, t: number): string {
  if (view.phase === 'ready') return `Bowlers ready… ${secondsLeft(view.until, t)}`;
  return isFinal(view, t) ? 'Final scores!' : `Frame ${view.frame + 1} of ${view.frames}`;
}

/** What a bowler's character is doing at `t`; `best` is the highest score on any lane. */
export function actionOf(view: TvView, bowler: Bowler, best: number, t: number): 'bowl' | 'win' | 'lose' | 'ready' | 'idle' {
  const { shot } = bowler;
  const done = frameDone(bowler.frames[view.frame] ?? [], view.frame === view.frames - 1);
  const landed = shot !== null && t >= shot.at + RELEASE_MS + shot.ms;
  if (shot && t < shot.at + BOWL_MS) return 'bowl';
  if (shot && landed && t < bowler.readyAt) return shot.after === 0 ? 'win' : shot.after === shot.before ? 'lose' : 'idle';
  if (isFinal(view, t)) return best > 0 && scoreOf(bowler.frames) === best ? 'win' : 'idle';
  // A bowler whose ball is on its way watches it go.
  return view.phase === 'bowling' && !done && t >= bowler.readyAt ? 'ready' : 'idle';
}

/** How long the character's throw plays for. */
const BOWL_MS = 620;

/** Where `el` is on the screen, from the corner of `stage`. */
function boxOf(el: Element, stage: DOMRect): Box {
  const box = el.getBoundingClientRect();
  return { x: box.x - stage.x, y: box.y - stage.y, w: box.width, h: box.height };
}

/** One lane's name plate, its place on the boardwalk (the scene draws the lane there) and its score sheet. */
function Lane({ player, bowler, view, now, lane }: { player: Player; bowler: Bowler; view: TvView; now: () => number; lane: (el: HTMLElement | null) => void }) {
  const t = now();
  const shot = bowler.shot;
  const settled = t >= bowler.readyAt;
  const landed = shot !== null && t >= shot.at + RELEASE_MS + shot.ms;
  // The sheet only shows a ball once it has been seen to land.
  const shown = bowler.frames.map((balls, i) => (i === view.frame && shot && !landed ? balls.slice(0, -1) : balls));
  return (
    <li
      className="bwl__row"
      style={{ '--player': player.color } as CSSProperties}
      data-testid="bwl-lane"
      data-score={scoreOf(shown)}
      data-standing={pinsIn(bowler.standing)}
      data-avatar={`${player.avatar.animal}.${player.avatar.color}.${player.avatar.outfit}.${player.avatar.accessory}`}
      data-bumpers={setupOf(view.lane, view.frame).bumpers?.length ?? 0}
    >
      <span className="bwl__name" style={{ '--letters': [...player.name].length } as CSSProperties}>{player.name}</span>
      <span className="bwl__lane" ref={lane} role="img" aria-label={player.name}>
        {shot && landed && !settled && (
          <span key={shot.n} className={`bwl__call${shot.after === 0 ? ' bwl__call--big' : ''}`}>
            {callOf(shot)}
          </span>
        )}
      </span>
      <span className="bwl__sheet">
        {Array.from({ length: view.frames }, (_, i) => (
          <span key={i} className={`bwl__box${i === view.frames - 1 ? ' bwl__box--last' : ''}${i === view.frame && view.phase !== 'ready' ? ' bwl__box--now' : ''}`}
            data-testid="bwl-box">
            {marks(shown[i] ?? [])}
          </span>
        ))}
        <span className="bwl__total">{scoreOf(shown)}</span>
      </span>
    </li>
  );
}

/** Temporary: `?stage=legacy` shows the drawing from before the stage, to compare the two on a TV. */
const Legacy = new URLSearchParams(location.search).get('stage') === 'legacy' ? lazy(() => import('./legacy').then((m) => ({ default: m.boardwalkBowlUi.Tv }))) : null;

function Tv({ view, players, now }: Parameters<GameUi<TvView>['Tv']>[0]) {
    useTicker();
    const t = now();
    const bowling = players.filter((p) => p.id in view.bowlers);
    const sky = useRef<HTMLDivElement>(null);
    const alley = useRef<HTMLUListElement>(null);
    const lanes = useRef(new Map<string, HTMLElement>());
    // The scene draws every frame from whatever the newest view and player list are.
    const latest = useRef({ view, bowling, now });
    latest.current = { view, bowling, now };
    const stage = useStage(
      (made) => {
        const scene = createScene(made);
        return () => {
          const { view: v, bowling: bowlers, now: clock } = latest.current;
          const at = clock();
          const best = Math.max(0, ...Object.values(v.bowlers).map((b) => scoreOf(b.frames)));
          // The prize waits for the last ball on every lane to come to rest.
          const final = isFinal(v, at);
          // The page lays the boardwalk out; the scene is drawn where its pieces have landed.
          const screen = stage.current!.getBoundingClientRect();
          scene.draw({
            look: v.lane,
            frame: v.frame,
            startsAt: v.startsAt,
            t: at,
            sky: boxOf(sky.current!, screen),
            alley: boxOf(alley.current!, screen),
            lanes: bowlers.flatMap((p) => {
              const el = lanes.current.get(p.id);
              const bowler = v.bowlers[p.id]!;
              if (!el) return [];
              return {
                id: p.id,
                box: boxOf(el, screen),
                bowler,
                avatar: p.avatar,
                action: actionOf(v, bowler, best, at),
                open: v.phase === 'bowling' && !frameDone(bowler.frames[v.frame] ?? [], v.frame === v.frames - 1),
                champion: final && best > 0 && scoreOf(bowler.frames) === best,
              };
            }),
          });
        };
      },
      { background: '#2a1c63' },
    );
    return (
      <div className={`bwl${view.lane ? ` bwl--${view.lane}` : ''}`} data-testid="bwl">
        <div ref={stage} className="bwl__stage" />
        <div ref={sky} className="bwl__sky">
          <p className="bwl__headline">
            {headlineOf(view, t)}
            {view.lane === 'racks' && view.phase !== 'over' && <small className="bwl__rack">{RACKS[view.frame]!.name}</small>}
          </p>
          {view.phase === 'bowling' && (
            <p className={`bwl__clock${view.until - t < 10_000 ? ' bwl__clock--late' : ''}`}>{secondsLeft(view.until, t)}</p>
          )}
        </div>
        <ul ref={alley} className="bwl__alley" style={{ '--lanes': bowling.length } as CSSProperties}>
          {bowling.map((p) => (
            <Lane
              key={p.id}
              player={p}
              bowler={view.bowlers[p.id]!}
              view={view}
              now={now}
              lane={(el) => void (el ? lanes.current.set(p.id, el) : lanes.current.delete(p.id))}
            />
          ))}
        </ul>
      </div>
    );
}

export const boardwalkBowlUi: GameUi<TvView> = {
  Tv: (props) =>
    Legacy ? (
      <Suspense>
        <Legacy {...props} />
      </Suspense>
    ) : (
      <Tv {...props} />
    ),
};
