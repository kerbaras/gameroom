import { Fragment, useEffect, useRef, type CSSProperties } from 'react';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { useFit } from '@tapup/engine/client/fit';
import { stageLegacyAsked, useStage } from '@tapup/engine/client/stage';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { houseOf, TURN, type Lit, type sardines, type Spot, type Walker } from './logic';
import { createScene, type Actor, type Frame } from './scene';
import './sardines.css';

type TvView = ReturnType<typeof sardines.tvView>;

/** The share of full size below which the TV's score row breaks in two instead of shrinking: 24px letters at 1080p. */
const SMALLEST_ROW = 0.66;
const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
const standing = ({ x, y }: Spot): Walker => ({ x, y, fromX: x, fromY: y, movedAt: 0, dir: null, want: null });

/** The phone shows the vault mirrored along its diagonal: see `TURN`. */
const turnSpot = <T extends Spot>(spot: T): T => ({ ...spot, x: spot.y, y: spot.x });
const turnWalker = (w: Walker): Walker => ({ ...w, x: w.y, y: w.x, fromX: w.fromY, fromY: w.fromX, dir: w.dir && TURN[w.dir] });
const turnGrid = (grid: string[]): string[] => [...(grid[0] ?? '')].map((_, x) => grid.map((row) => row[x]).join(''));

/** `spot` is the hiding spot as the TV counts tiles, on the screens that are in on it. */
type VaultProps = { frame: Frame; now: () => number; className: string; background: string; spot?: Spot };

/** What a test reads the vault from: the drawing itself is one canvas. */
const facts = ({ frame: { grid }, spot }: VaultProps) => ({
  'data-testid': 'sd-vault',
  'data-cols': grid[0]?.length,
  'data-rows': grid.length,
  'data-grid': grid.join('/'),
  'data-spot': spot && `${spot.x},${spot.y}`,
});

/** The scene draws every frame from whatever the newest frame is. */
function useLatest(props: VaultProps) {
  const latest = useRef(props);
  latest.current = props;
  return latest;
}

function StageVault(props: VaultProps) {
  const latest = useLatest(props);
  const host = useStage(
    (stage) => {
      const scene = createScene(stage);
      return () => scene.draw(latest.current.frame, latest.current.now());
    },
    { background: props.background },
  );
  return <div ref={host} className={props.className} {...facts(props)} />;
}

/** TEMPORARY, with `legacy-scene.ts`: the drawing from before the stage, fetched only by `?stage=legacy`. */
function LegacyVault(props: VaultProps) {
  const latest = useLatest(props);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let id = 0;
    let gone = false;
    import('./legacy-scene').then(({ createScene }) => {
      if (gone) return;
      const scene = createScene(canvas.current!);
      id = requestAnimationFrame(function draw() {
        scene.draw(latest.current.frame, latest.current.now());
        id = requestAnimationFrame(draw);
      });
    }, console.error);
    return () => {
      gone = true;
      cancelAnimationFrame(id);
    };
  }, []);
  return <canvas ref={canvas} className={props.className} data-renderer="legacy" {...facts(props)} />;
}

/** Draws the newest frame on every animation frame, over `background` where the vault leaves room. */
const Vault = (props: VaultProps) => (stageLegacyAsked() ? <LegacyVault {...props} /> : <StageVault {...props} />);

/** The hider and everyone squeezed in with them, huddled on the hiding spot. */
const huddle = (spot: Spot, ids: string[], players: Player[], action: Actor['action']): Actor[] =>
  ids.flatMap((id) => {
    const p = players.find((player) => player.id === id);
    return p ? [{ at: standing(spot), avatar: p.avatar, color: p.color, action }] : [];
  });

export const sardinesUi: GameUi<TvView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const cast = players.filter((p) => p.id === view.hider || p.id in view.lights || view.found.includes(p.id));
    const hider = players.find((p) => p.id === view.hider);
    const searching = cast.filter((p) => p.id in view.lights);
    const inside = [view.hider, ...view.found];
    const gain = (id: string) => (view.phase === 'reveal' && view.gained[id]) || 0;
    const board = useFit<HTMLOListElement>(cast.map((p) => `${p.name} ${view.scores[p.id] ?? 0} ${gain(p.id)}`).join('\n'), SMALLEST_ROW);
    // Where the row breaks in two when it has to: as many chips above as below, the odd one above.
    const half = Math.ceil(cast.length / 2);

    const frame: Frame = {
      light: houseOf(view.house).light,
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

    // The banner covers the top fifth of the vault, where only a house taller than the Cottage has a lamp.
    const rows = view.grid.length;
    const low = view.pile ? view.pile.y < rows / 2 : view.phase === 'hide' && (view.home.y + 1) / rows < 0.2;
    const banner =
      view.phase === 'hide'
        ? `${hider?.name ?? 'Someone'} is hiding…`
        : view.phase === 'reveal'
          ? searching.length
            ? `${hider?.name ?? 'The hider'} stayed hidden!`
            : 'Packed like sardines!'
          : '';
    return (
      <div className="sd" data-phase={view.phase} data-house={view.house ?? 'cottage'}>
        <Vault frame={frame} now={now} className="sd__vault" background="#09051a" />
        <ol className="sd__board" ref={board}>
          {cast.map((p, i) => {
            const role = p.id === view.hider ? 'hider' : view.found.includes(p.id) ? 'squeezed' : 'seeker';
            const at = view.lights[p.id];
            return (
              <Fragment key={p.id}>
                <li
                  className={`sd__player sd__player--${role}${i === half - 1 ? ' sd__player--ends' : ''}`}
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
                  {!!gain(p.id) && <span className="sd__won">+{gain(p.id)}</span>}
                </li>
                {i === half - 1 && <li className="sd__break" role="presentation" />}
              </Fragment>
            );
          })}
        </ol>
        {view.phase !== 'reveal' && (
          <p className="sd__clock" data-testid="sd-clock">
            {secondsLeft(view.endsAt, t)}
          </p>
        )}
        {banner && (
          <p key={banner} className={`sd__banner${low ? ' sd__banner--low' : ''}`} data-testid="sd-banner">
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

  Scene({ scene, now }: { scene: Lit; now: () => number }) {
    const action = { hide: undefined, seek: 'crouch', reveal: 'cheer' } as const;
    const frame: Frame = {
      light: houseOf(scene.house).light,
      grid: turnGrid(scene.grid),
      home: turnSpot(scene.home),
      dark: false,
      glow: [],
      actors: [
        ...scene.lights.map(({ at, avatar, color }) => ({ at: turnWalker(at), avatar, color, light: scene.phase === 'seek' })),
        ...scene.inside.map((look) => ({ at: turnWalker(scene.spot), ...look, action: action[scene.phase] })),
      ],
    };
    return <Vault frame={frame} now={now} className="sd-pad__vault" background="#1b1140" spot={scene.spot} />;
  },
};
