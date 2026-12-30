import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '../../engine/game-sdk';
import { AvatarSprite } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface } from '../../engine/client/gestures';
import { HOLD_MAX_MS, ROUNDS, aimAt, powerOf, type bumperBuddies } from './logic';
import { CueSprite } from '../../engine/client/sprites';
import { createScene, type Snap } from './scene';
import { tileUrl } from './sprites';
import './bumper-buddies.css';

type TvView = ReturnType<typeof bumperBuddies.tvView>;
type PadView = ReturnType<typeof bumperBuddies.padView>;
type Input = { hold: boolean; at: number };

/** How long "Bump!" and a knock-out stay on the TV. */
const GO_MS = 900;
const KO_MS = 2_200;

const vars = (v: Record<string, string | number>) => v as CSSProperties;
const secondsLeft = (until: number, t: number) => Math.max(1, Math.ceil((until - t) / 1000));
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? ''));

export const bumperBuddiesUi: GameUi<Input, TvView, PadView> = {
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

  Pad({ view, me, send, now }) {
    useTicker(40);
    // The phone shows the same lagoon and deck as the TV, cut from the same tiles.
    const [tiles, setTiles] = useState<{ water?: string; deck?: string }>({});
    useEffect(() => {
      const stops = [
        tileUrl('lagoon', 15, (water) => setTiles((was) => ({ ...was, water }))),
        tileUrl('timber', 15, (deck) => setTiles((was) => ({ ...was, deck }))),
      ];
      return () => stops.forEach((stop) => stop());
    }, []);
    // The phone charges at once and tells the server when the finger went down and came up.
    const [heldAt, setHeldAt] = useState<number | null>(null);
    const held = useRef<number | null>(null);
    const hold = (at: number | null) => {
      held.current = at;
      setHeldAt(at);
    };
    const t = now();
    const playing = !view.out && view.phase !== 'over';

    useEffect(() => {
      if (!playing) hold(null);
    }, [playing, view.round]);
    // A full hold launches by itself on the server; the phone follows.
    const charging = heldAt !== null ? Math.max(heldAt, view.startsAt) : null;
    if (charging !== null && t - charging >= HOLD_MAX_MS) hold(null);

    const power = charging !== null && t >= charging ? powerOf(t - charging) : 0;
    const waiting = t < view.startsAt;
    const hint = view.out
      ? 'Splash! You are out'
      : view.phase === 'over'
        ? view.won
          ? 'You won the round!'
          : 'Round over'
        : charging !== null
          ? waiting
            ? 'Ready…'
            : power >= 1
              ? 'Let go!'
              : 'Charging…'
          : waiting
            ? `Get ready: ${secondsLeft(view.startsAt, t)}`
            : 'Hold to charge';

    return (
      <div className="bump-pad">
        <GestureSurface
          className={`bump-pad__surface${power >= 1 ? ' bump-pad__surface--full' : ''}`}
          aria-label="Hold to charge, let go to launch where the arrow points"
          data-state={view.out ? 'out' : view.phase === 'over' ? 'over' : waiting ? 'waiting' : 'playing'}
          disabled={!playing}
          style={vars({ '--water': tiles.water ? `url(${tiles.water})` : 'none', '--deck': tiles.deck ? `url(${tiles.deck})` : 'none', '--player': me.color })}
          onPress={(press) => {
            if (held.current !== null) return;
            // The handler can run late on a busy phone; the press is dated to the touch itself.
            const at = now() - Math.max(0, performance.now() - press.at);
            hold(at);
            navigator.vibrate?.(8);
            send({ hold: true, at });
          }}
          onRelease={() => {
            if (held.current === null) return;
            hold(null);
            navigator.vibrate?.([12, 20, 30]);
            send({ hold: false, at: now() });
          }}
        >
          <span className="bump-pad__score">
            <span data-testid="bump-score">{view.score}</span> {view.score === 1 ? 'win' : 'wins'}
          </span>
          <span className="bump-pad__dial" style={vars({ '--aim': `${aimAt(view, view.startsAt, t)}rad`, '--power': power })} data-testid="bump-dial">
            <span className="bump-pad__arrow" aria-hidden />
            <span className="bump-pad__tube" aria-hidden />
            <AvatarSprite
              className="bump-pad__me"
              avatar={me.avatar}
              action={view.out ? 'swim' : view.won ? 'win' : charging !== null ? 'crouch' : 'idle'}
              label=""
            />
            <span className="bump-pad__tube bump-pad__tube--front" aria-hidden />
            {playing && !waiting && charging === null && <CueSprite name="hold" className="bump-pad__cue" />}
          </span>
          <span className="bump-pad__meter" aria-hidden>
            <i style={{ width: `${Math.round(power * 100)}%` }} />
          </span>
          <span className="bump-pad__hint" data-testid="bump-hint">
            {hint}
          </span>
        </GestureSurface>
      </div>
    );
  },
};
