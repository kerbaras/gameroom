import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { ROUNDS, type bumperBuddies } from './logic';
import { createScene, type Snap } from './scene';
import './bumper-buddies.css';

type TvView = ReturnType<typeof bumperBuddies.tvView>;

/** How long "Bump!" and a knock-out stay on the TV. */
const GO_MS = 900;
const KO_MS = 2_200;

const vars = (v: Record<string, string | number>) => v as CSSProperties;
const secondsLeft = (until: number, t: number) => Math.max(1, Math.ceil((until - t) / 1000));
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? ''));

export const bumperBuddiesUi: GameUi<never, TvView> = {
  Tv({ view, players, now }) {
    useTicker();
    const canvas = useRef<HTMLCanvasElement>(null);
    // The painter reads the two newest snapshots and glides between them.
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

    useEffect(() => {
      const scene = createScene(canvas.current!);
      let frame = requestAnimationFrame(function paint() {
        scene.draw(snaps.current, live.current.players, live.current.now());
        frame = requestAnimationFrame(paint);
      });
      return () => cancelAnimationFrame(frame);
    }, []);

    const t = now();
    const buddies = players.filter((p) => p.id in view.buddies);
    const nameOf = (id: string | null) => players.find((p) => p.id === id)?.name;
    const ko = view.kos.filter((k) => t - k.at < KO_MS).at(-1);
    const banner =
      view.phase === 'ready'
        ? String(secondsLeft(view.startsAt, t))
        : view.phase === 'over'
          ? `${list(view.winners.map((id) => nameOf(id) ?? '?'))} ${view.winners.length > 1 ? 'tie' : 'wins'}${view.round >= ROUNDS ? ' the last round!' : '!'}`
          : t - view.startsAt < GO_MS
            ? 'Bump!'
            : null;

    return (
      <div className="bump" data-testid="bump" data-phase={view.phase} data-round={view.round}>
        <canvas ref={canvas} className="bump__stage" />
        <header className="bump__hud">
          <ul className="bump__scores">
            {buddies.map((p) => {
              const b = view.buddies[p.id]!;
              return (
                <li key={p.id} data-testid="bump-buddy" data-out={b.out !== null || undefined} data-x={b.x} data-y={b.y} style={vars({ '--player': p.color })}>
                  <AvatarSprite className="bump__face" avatar={p.avatar} action={b.out !== null ? 'lose' : 'idle'} frame={b.out !== null ? 3 : 0} label="" />
                  <span className="bump__who">{p.name}</span>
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
        {ko && view.phase !== 'ready' && (
          <p key={ko.at} className="bump__ko">
            {ko.by ? `${nameOf(ko.by)} dunked ${nameOf(ko.who)}!` : `${nameOf(ko.who)} fell in!`}
          </p>
        )}
      </div>
    );
  },
};
