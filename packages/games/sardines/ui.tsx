import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface, type SwipeDir } from '@tapup/engine/client/gestures';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { HIDDEN_POINTS, ROWS, type Dir, type Go, type sardines, type Spot, type Walker } from './logic';
import { createScene, type Actor, type Frame } from './scene';
import './sardines.css';

type TvView = ReturnType<typeof sardines.tvView>;
type PadView = ReturnType<typeof sardines.padView>;
type Input = { go: Go };

const ARROWS: Record<SwipeDir, string> = { up: '▲', left: '◀', right: '▶', down: '▼' };
const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
const standing = ({ x, y }: Spot): Walker => ({ x, y, fromX: x, fromY: y, movedAt: 0, dir: null, want: null });

/** The phone is tall and the vault is wide, so the phone shows it mirrored along its diagonal. */
const TURN: Record<Dir, Dir> = { up: 'left', left: 'up', down: 'right', right: 'down' };
const turnSpot = <T extends Spot>(spot: T): T => ({ ...spot, x: spot.y, y: spot.x });
const turnWalker = (w: Walker): Walker => ({ ...w, x: w.y, y: w.x, fromX: w.fromY, fromY: w.fromX, dir: w.dir && TURN[w.dir] });
const turnGrid = (grid: string[]): string[] => [...(grid[0] ?? '')].map((_, x) => grid.map((row) => row[x]).join(''));

/** Draws the newest frame on every animation frame. */
function Vault({ frame, now, className }: { frame: Frame; now: () => number; className: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ frame, now });
  latest.current = { frame, now };
  useEffect(() => {
    const scene = createScene(canvas.current!);
    let id = requestAnimationFrame(function draw() {
      scene.draw(latest.current.frame, latest.current.now());
      id = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return <canvas ref={canvas} className={className} data-testid="sd-vault" />;
}

/** The hider and everyone squeezed in with them, huddled on the hiding spot. */
const huddle = (spot: Spot, ids: string[], players: Player[], action: Actor['action']): Actor[] =>
  ids.flatMap((id) => {
    const p = players.find((player) => player.id === id);
    return p ? [{ at: standing(spot), avatar: p.avatar, color: p.color, action }] : [];
  });

export const sardinesUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const cast = players.filter((p) => p.id === view.hider || p.id in view.lights || view.found.includes(p.id));
    const hider = players.find((p) => p.id === view.hider);
    const searching = cast.filter((p) => p.id in view.lights);
    const inside = [view.hider, ...view.found];

    const frame: Frame = {
      grid: view.grid,
      home: view.home,
      dark: view.phase !== 'reveal',
      glow: view.phase === 'hide' ? [view.home] : [],
      actors: [
        ...searching.map((p) => ({
          at: view.lights[p.id]!,
          avatar: p.avatar,
          color: p.color,
          light: view.phase === 'seek',
          ...(view.phase === 'reveal' ? { action: 'lose' as const } : {}),
        })),
        ...(view.pile ? huddle(view.pile, inside, players, view.phase === 'reveal' ? 'cheer' : 'crouch') : []),
      ],
    };

    const banner =
      view.phase === 'hide'
        ? `${hider?.name ?? 'Someone'} is hiding…`
        : view.phase === 'reveal'
          ? searching.length
            ? `${hider?.name ?? 'The hider'} stayed hidden!`
            : 'Packed like sardines!'
          : '';
    return (
      <div className="sd" data-phase={view.phase}>
        <Vault frame={frame} now={now} className="sd__vault" />
        <ol className={`sd__board${cast.length > 6 ? ' sd__board--full' : ''}`}>
          {cast.map((p) => {
            const role = p.id === view.hider ? 'hider' : view.found.includes(p.id) ? 'squeezed' : 'seeker';
            const at = view.lights[p.id];
            return (
              <li
                key={p.id}
                className={`sd__player sd__player--${role}`}
                data-testid="sd-player"
                data-role={role}
                data-x={at?.x}
                data-y={at?.y}
                style={{ '--player': p.color } as CSSProperties}
              >
                <AvatarSprite className="sd__face" avatar={p.avatar} label="" action={role === 'seeker' ? 'idle' : 'crouch'} />
                <span className="sd__name">{p.name}</span>
                <span className="sd__score" data-testid="sd-score">
                  {view.scores[p.id] ?? 0}
                </span>
                {view.phase === 'reveal' && !!view.gained[p.id] && <span className="sd__won">+{view.gained[p.id]}</span>}
              </li>
            );
          })}
        </ol>
        {view.phase !== 'reveal' && (
          <p className="sd__clock" data-testid="sd-clock">
            {secondsLeft(view.endsAt, t)}
          </p>
        )}
        {banner && (
          <p key={banner} className={`sd__banner${view.pile && view.pile.y < ROWS / 2 ? ' sd__banner--low' : ''}`} data-testid="sd-banner">
            {banner}
          </p>
        )}
        {view.phase === 'hide' && (
          <p className="sd__how">
            Round {view.round + 1} of {view.rounds} · Seekers: swipe to walk, tap to stop. Step on the hiding spot to squeeze in.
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
    const { role, phase, map } = view;
    const walking = phase === 'hide' ? role === 'hider' : phase === 'seek' && role === 'seeker';

    useEffect(() => {
      if (role === 'squeezed') navigator.vibrate?.([40, 40, 120]);
    }, [role]);
    const crowd = map?.found.length ?? 0;
    useEffect(() => {
      if (role === 'hider' && crowd) navigator.vibrate?.(60);
    }, [role, crowd]);

    const act = (go: Go, shown?: SwipeDir) => {
      if (!walking) return;
      send({ go });
      navigator.vibrate?.(10);
      setSwiped(shown ? { dir: shown, at: now() } : null);
    };

    const state = phase === 'reveal' ? 'reveal' : role === 'seeker' ? (phase === 'hide' ? 'waiting' : 'seeking') : role === 'hider' ? (phase === 'hide' ? 'hiding' : 'hidden') : 'squeezed';
    const [big, hint] = {
      reveal: [view.gained ? `+${view.gained}` : role === 'hider' ? 'Found!' : 'So close!', `You have ${view.score}`],
      waiting: [`${secondsLeft(view.endsAt, t)}`, 'Someone is hiding. Then swipe to walk, tap to stop.'],
      seeking: ['Swipe', 'to walk · tap to stop'],
      hiding: [`${secondsLeft(view.endsAt, t)}`, 'Swipe to run. Pick a spot before the lights come on!'],
      hidden: ['Shh!', view.left ? `${view.left} still searching · +${HIDDEN_POINTS} each if they never find you` : ''],
      squeezed: ['Shh!', `You squeezed in. ${view.left} still searching.`],
    }[state] as [string, string];

    const frame: Frame | null = map && {
      grid: turnGrid(map.grid),
      home: turnSpot(map.home),
      dark: false,
      glow: [],
      actors: [
        ...Object.entries(map.lights).map(([id, at]) => ({ at: turnWalker(at), ...map.looks[id]!, light: phase === 'seek' })),
        ...[view.hider, ...map.found].map((id) => ({
          at: turnWalker(map.spot),
          ...map.looks[id]!,
          ...(phase === 'hide' ? {} : { action: phase === 'reveal' ? ('cheer' as const) : ('crouch' as const) }),
        })),
      ],
    };
    const lit = swiped && t - swiped.at < 400 ? swiped.dir : view.want ?? view.dir;

    return (
      <GestureSurface
        className={`sd-pad sd-pad--${state}`}
        data-state={state}
        aria-label={walking ? 'Swipe to walk, tap to stop' : hint}
        disabled={!walking}
        // The hider steers on the turned map, so their swipes turn with it.
        onSwipe={(dir) => act(role === 'hider' ? TURN[dir] : dir, dir)}
        onTap={() => act('stop')}
      >
        {frame ? (
          <Vault frame={frame} now={now} className="sd-pad__vault" />
        ) : (
          <span className="sd-pad__me" aria-hidden="true">
            {walking &&
              (Object.keys(ARROWS) as SwipeDir[]).map((dir) => (
                <span key={dir} className={`sd-pad__arrow sd-pad__arrow--${dir}${lit === dir ? ' sd-pad__arrow--lit' : ''}`}>
                  {ARROWS[dir]}
                </span>
              ))}
            <AvatarSprite avatar={me.avatar} label="" action={walking && view.dir ? 'walkFront' : 'look'} play />
          </span>
        )}
        <span className="sd-pad__big" data-testid="sd-pad-big">
          {big}
        </span>
        <span className="sd-pad__hint">{hint}</span>
      </GestureSurface>
    );
  },
};
