import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface, type SwipeDir } from '@tapup/engine/client/gestures';
import { CueSprite } from '@tapup/engine/client/sprites';
import { ROUNDS, STOMP_MS, THROW_MS, type Go, type Move } from './logic';
import { createScene, type SceneView } from './scene';
import { floe, sheet, sheetsReady, tile, TILE } from './sprites';
import { DUSK } from './backdrop';
import './thin-ice.css';

interface TvView extends SceneView {
  thawAt: number;
}
interface PadView {
  round: number;
  startsAt: number;
  overAt: number;
  cracks: number;
  breaking: boolean;
  move: Move | null;
  stompAt: number;
  fellAt: number;
  throwAt: number;
  won: number;
  score: number;
  left: number;
}
type Input = { go: Go; at: number };

const THAW_SHOW_MS = 1_800;
const GO_SHOW_MS = 900;
const ARROWS: Record<SwipeDir, string> = { up: '▲', left: '◀', right: '▶', down: '▼' };
const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/** The footing canvas: a floe with open water showing round it. */
const POOL = TILE * 1.25;
const RIM = (POOL - TILE) / 2;

/** The ice under this player's feet, from the same kit tiles as the TV's: whole, in pieces once it is going, or open water. */
function Footing({ cracks, broken, wet }: { cracks: number; broken: boolean; wet: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    void sheetsReady.then(() => {
      const g = canvas.current?.getContext('2d');
      const water = sheet('terrain-top');
      const ice = floe(broken ? 2 : cracks);
      if (!live || !g || !water || !ice) return;
      for (const x of [-RIM, TILE - RIM]) for (const y of [-RIM, TILE - RIM]) g.drawImage(water, ...tile('lagoon', 15), x, y, TILE, TILE);
      g.fillStyle = DUSK[0];
      g.fillRect(0, 0, POOL, POOL);
      if (wet) return;
      if (!broken) return g.drawImage(ice, RIM, RIM);
      const half = TILE / 2;
      for (const [qx, qy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        g.drawImage(ice, qx * half, qy * half, half, half, RIM + qx * half + (qx * 2 - 1) * 3, RIM + qy * half + (qy * 2 - 1) * 3, half, half);
      }
    });
    return () => {
      live = false;
    };
  }, [cracks, broken, wet]);
  return <canvas ref={canvas} className="ti-pad__ice" width={POOL} height={POOL} />;
}

export const thinIceUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker();
    const canvas = useRef<HTMLCanvasElement>(null);
    // The canvas draws every frame from whatever the newest view and player list are.
    const latest = useRef({ view, players, now });
    latest.current = { view, players, now };
    useEffect(() => {
      const scene = createScene(canvas.current!);
      let frame = requestAnimationFrame(function draw() {
        const { view, players, now } = latest.current;
        scene.draw(view, players, now());
        frame = requestAnimationFrame(draw);
      });
      return () => cancelAnimationFrame(frame);
    }, []);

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
    return (
      <div className="ti">
        <canvas ref={canvas} className="ti__lake" data-testid="ti-lake" />
        <ol className={`ti__board${cast.length > 6 ? ' ti__board--full' : ''}`}>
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
                <span className="ti__name">{p.name}</span>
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
            {banner}
          </p>
        )}
        {waiting && (
          <p className="ti__how">
            Round {view.round} of {ROUNDS} · {view.round === 1 ? 'Swipe to hop, tap to stomp. Every step cracks the ice.' : 'Last one dry wins'}
          </p>
        )}
      </div>
    );
  },

  Pad({ view, me, send, now }) {
    useTicker();
    // The way the last swipe went, lit at once: the view only catches up after a round trip.
    const [swiped, setSwiped] = useState<{ dir: SwipeDir; at: number } | null>(null);
    const t = now();
    const waiting = t < view.startsAt;
    const wet = view.fellAt > 0;
    const over = view.overAt > 0;
    const readyAt = wet ? view.throwAt : view.stompAt ? view.stompAt + STOMP_MS : 0;
    const ready = t >= readyAt;
    const charge = ready ? 1 : 1 - (readyAt - t) / (wet ? THROW_MS : STOMP_MS);

    useEffect(() => {
      if (view.fellAt) navigator.vibrate?.([60, 40, 160]);
    }, [view.fellAt]);
    useEffect(() => {
      if (view.breaking) navigator.vibrate?.([30, 30, 30]);
    }, [view.breaking]);

    const act = (go: Go) => {
      const at = now();
      if (at < view.startsAt) return;
      send({ go, at });
      navigator.vibrate?.(go === 'tap' ? 25 : 10);
      if (go !== 'tap') setSwiped({ dir: go, at });
    };

    const state = over ? 'over' : waiting ? 'waiting' : wet ? 'wet' : view.breaking ? 'breaking' : 'skating';
    const [big, hint] = {
      over: [view.won ? `+${view.won}` : 'Brrr!', wet ? `You have ${view.score}` : 'You stayed dry!'],
      waiting: [`${secondsLeft(view.startsAt, t)}`, 'Swipe to hop. Tap to stomp the ice around you.'],
      wet: [ready ? 'Tap!' : 'Splash!', ready ? 'Throw a snowball at the ice' : 'Packing a snowball…'],
      breaking: ['Hop!', 'The ice is going!'],
      skating: ['Swipe', ready ? 'or tap to stomp' : 'Catching your breath…'],
    }[state] as [string, string];
    // No arrow while the floe breaks: the phone does not know which way still has ice.
    const cue = over || view.breaking ? null : waiting ? 'swipeRight' : ready ? 'tap' : null;
    const lit = swiped && t - swiped.at < 260 ? swiped.dir : null;

    return (
      <GestureSurface
        className={`ti-pad ti-pad--${state}`}
        data-state={state}
        aria-label={wet ? 'Tap to throw a snowball' : 'Swipe to hop, tap to stomp'}
        disabled={over}
        onSwipe={(dir) => !wet && act(dir)}
        onTap={() => act('tap')}
      >
        <span className="ti-pad__tile" aria-hidden="true">
          {!wet &&
            (Object.keys(ARROWS) as SwipeDir[]).map((dir) => (
              <span key={dir} className={`ti-pad__arrow ti-pad__arrow--${dir}${lit === dir ? ' ti-pad__arrow--lit' : ''}`}>
                {ARROWS[dir]}
              </span>
            ))}
          <Footing cracks={view.cracks} broken={view.breaking && !over} wet={wet} />
          <span className="ti-pad__me">
            <AvatarSprite avatar={me.avatar} label="" action={wet ? 'swim' : over ? 'win' : view.breaking ? 'shake' : 'idle'} play />
          </span>
        </span>
        <span className="ti-pad__big" data-testid="ti-pad-big">
          {big}
        </span>
        <span className="ti-pad__charge" data-testid="ti-pad-charge" data-ready={ready}>
          <span className="ti-pad__fill" style={{ width: `${Math.max(0, charge) * 100}%` }} />
        </span>
        <span className="ti-pad__hint">
          {cue && <CueSprite name={cue} className="ti-pad__cue" />}
          {hint}
        </span>
      </GestureSurface>
    );
  },
};
