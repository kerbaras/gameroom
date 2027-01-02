import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { useFit } from '@tapup/engine/client/fit';
import { stageLegacyAsked, useStage } from '@tapup/engine/client/stage';
import { ROUNDS, type bumperBuddies } from './logic';
import { H, W, WATER, createScene, type Snap } from './scene';
import './bumper-buddies.css';

/** A player's name on their score chip, in letters small enough for all of it to show. */
function Name({ name }: { name: string }) {
  return (
    <span className="bump__who" data-testid="bump-name" ref={useFit<HTMLSpanElement>(name)}>
      {name}
    </span>
  );
}

type TvView = ReturnType<typeof bumperBuddies.tvView>;

/** How long "Bump!" and a knock-out stay on the TV. */
const GO_MS = 900;
const KO_MS = 2_200;
/** The newest knock-outs, each on a line of its own; more would run down onto the float. */
const KO_LINES = 3;

const vars = (v: Record<string, string | number>) => v as CSSProperties;
/** The countdown is "3, 2, 1": the first half second of getting ready is still a 3. */
const secondsLeft = (until: number, t: number) => Math.min(3, Math.max(1, Math.ceil((until - t) / 1000)));
/** A row of score chips holds this many side by side; a fuller room gets smaller ones with the name on top, so the row never wraps onto the float. */
const ROW = 4;
/** More names than this do not fit one line of the banner. */
const NAMED = 3;
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? ''));

type TvProps = Parameters<GameUi<TvView>['Tv']>[0];

/** What the scene draws every frame from: the two newest snapshots, which it glides between, and who is playing. */
function useLatest({ view, players, now }: TvProps) {
  const snaps = useRef<{ prev: Snap | null; cur: Snap }>({ prev: null, cur: { view, got: performance.now() } });
  const live = useRef({ players, now });
  live.current = { players, now };
  if (snaps.current.cur.view !== view) {
    const { cur } = snaps.current;
    const sameRound = cur.view.startsAt === view.startsAt;
    snaps.current = {
      prev: !sameRound ? null : cur.view.at === view.at ? snaps.current.prev : cur,
      cur: { view, got: cur.view.at === view.at ? cur.got : performance.now() },
    };
  }
  return { snaps, live };
}

function Lagoon(props: TvProps) {
  const { snaps, live } = useLatest(props);
  const stage = useStage((stage) => {
    const scene = createScene(stage);
    return () => scene.draw(snaps.current, live.current.players, live.current.now());
  }, { background: WATER, size: { width: W, height: H } });
  return <div ref={stage} className="bump__stage" />;
}

/** TEMPORARY, with `legacy-scene.ts`: the drawing from before the stage, fetched only by `?stage=legacy`. */
function LegacyLagoon(props: TvProps) {
  const { snaps, live } = useLatest(props);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let frame = 0;
    let gone = false;
    import('./legacy-scene').then(({ createScene }) => {
      if (gone) return;
      const scene = createScene(canvas.current!);
      frame = requestAnimationFrame(function paint() {
        scene.draw(snaps.current, live.current.players, live.current.now());
        frame = requestAnimationFrame(paint);
      });
    }, console.error);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
    };
  }, []);
  return <canvas ref={canvas} className="bump__stage" data-renderer="legacy" />;
}

export const bumperBuddiesUi: GameUi<TvView> = {
  Tv(props) {
    const { view, players, now } = props;
    useTicker();

    const t = now();
    const buddies = players.filter((p) => p.id in view.buddies);
    const nameOf = (id: string | null) => players.find((p) => p.id === id)?.name;
    // Whoever has left the room is not named.
    const kos = view.kos.filter((k) => t - k.at < KO_MS && nameOf(k.who)).slice(-KO_LINES);
    const winners = view.winners.map(nameOf).filter((name) => name !== undefined);
    const last = view.round >= ROUNDS ? ' the last round!' : '!';
    const banner =
      view.phase === 'ready'
        ? String(secondsLeft(view.startsAt, t))
        : view.phase === 'over'
          ? winners.length > NAMED
            ? `${winners.length}-way tie${last === '!' ? '!' : ` in${last}`}`
            : winners.length
              ? `${list(winners)} ${view.tie ? (winners.length > 1 ? 'tie' : 'ties') : 'wins'}${last}`
              : null
          : t - view.startsAt < GO_MS
            ? 'Bump!'
            : null;

    return (
      <div className="bump" data-testid="bump" data-phase={view.phase} data-round={view.round} data-float={view.ice ? 'ice-floe' : view.hole ? 'donut' : 'float'}>
        {stageLegacyAsked() ? <LegacyLagoon {...props} /> : <Lagoon {...props} />}
        <header className="bump__hud">
          <ul className="bump__scores" data-crowd={buddies.length > ROW || undefined}>
            {buddies.map((p) => {
              const b = view.buddies[p.id]!;
              return (
                <li key={p.id} data-testid="bump-buddy" data-out={b.out !== null || undefined} data-x={b.x} data-y={b.y} style={vars({ '--player': p.color })}>
                  <AvatarSprite className="bump__face" avatar={p.avatar} action={b.out !== null ? 'lose' : 'idle'} frame={b.out !== null ? 3 : 0} label="" />
                  <Name name={p.name} />
                  <span className="bump__score">{view.scores[p.id]}</span>
                </li>
              );
            })}
          </ul>
          <span className="bump__round">
            Round {view.round}/{ROUNDS}
          </span>
        </header>
        {banner && (
          <p key={view.phase === 'ready' ? banner : view.phase} className={`bump__banner bump__banner--${view.phase}`} data-testid="bump-banner">
            {banner}
          </p>
        )}
        {view.phase === 'ready' && <p className="bump__how">Hold to charge. Let go to ram where your arrow points.</p>}
        {view.phase !== 'ready' && kos.length > 0 && (
          <ul className="bump__kos" data-testid="bump-kos">
            {kos.map((ko) => (
              <li key={ko.who} className="bump__ko">
                {nameOf(ko.by) ? `${nameOf(ko.by)} dunked ${nameOf(ko.who)}!` : `${nameOf(ko.who)} fell in!`}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  },
};
