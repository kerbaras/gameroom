import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Player } from '@tapup/shared/protocol';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { useFit } from '@tapup/engine/client/fit';
import { stageLegacyAsked, useStage } from '@tapup/engine/client/stage';
import { wordsAt } from './layout';
import { BOSS, JOBS, KINDS, PLAY_MS, WAVES, stationOf, timeline, type starCrew } from './logic';
import { LIVERY, aboard, createScene, type SceneView } from './scene';
import './star-crew.css';

/** A player's name on their seat, in letters small enough for all of it to show. */
function Name({ name }: { name: string }) {
  return (
    <span className="sc__name" data-testid="sc-name" ref={useFit<HTMLSpanElement>(name)}>
      {name}
    </span>
  );
}

type TvView = ReturnType<typeof starCrew.tvView>;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/** What the scene draws from: the view with every ship whole, the players, and the clock. */
interface SkyProps {
  view: SceneView;
  players: Player[];
  now: () => number;
}

/** The scene draws every frame from whatever the newest view and player list are. */
function useLatest(props: SkyProps) {
  const latest = useRef(props);
  latest.current = props;
  return latest;
}

function Sky(props: SkyProps) {
  const latest = useLatest(props);
  const sky = useStage((stage) => {
    const scene = createScene(stage);
    return () => {
      const { view, players, now } = latest.current;
      scene.draw(view, players, now());
    };
  }, { background: '#1b0d3c' });
  return <div ref={sky} className="sc__sky" data-testid="sc-sky" />;
}

/** TEMPORARY, with `legacy-scene.ts`: the drawing from before the stage, fetched only by `?stage=legacy`. */
function LegacySky(props: SkyProps) {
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
  return <canvas ref={canvas} className="sc__sky" data-testid="sc-sky" data-renderer="legacy" />;
}

export const starCrewUi: GameUi<TvView> = {
  Tv({ view: sent, players, now }) {
    useTicker();
    // For a moment after a deploy a new page can still hear from the server before it, whose ships have neither.
    const view = { ...sent, ships: sent.ships.map((ship, i) => ({ ...ship, id: ship.id ?? i, away: ship.away ?? [] })) };
    const drawn = { view, players, now };
    const t = now() - view.startsAt;
    const { wave, phase, until } = timeline(t);
    const left = secondsLeft(until, t);
    /** The boss, while it is flying in. */
    const incoming = view.foes.some(([, kind, x]) => KINDS[kind!] === 'boss' && x! > BOSS.x);
    const banner =
      phase === 'ready' ? `${left}` : phase === 'over' ? 'Mission complete!' : phase === 'swap' ? 'Swap seats!' : t - (until - 24_000) < 900 ? 'Go!' : incoming ? 'Boss!' : '';
    return (
      <div className="sc" data-phase={phase} data-sector={view.sector ?? 'patrol'} data-boss={view.foes.find(([, kind]) => KINDS[kind!] === 'boss')?.[6]}>
        {stageLegacyAsked() ? <LegacySky {...drawn} /> : <Sky {...drawn} />}
        <p className="sc__wave" data-testid="sc-wave">
          Wave {Math.min(WAVES, wave + 1)}/{WAVES}
          {phase === 'play' && <span className="sc__clock">{left}</span>}
        </p>
        <div className="sc__route" role="progressbar" aria-label="Mission flown" aria-valuenow={Math.round(Math.min(1, Math.max(0, t / PLAY_MS)) * 100)}>
          <span className="sc__flown" style={{ width: `${Math.min(1, Math.max(0, t / PLAY_MS)) * 100}%` }} />
        </div>
        <div className={`sc__crews${view.ships.length > 1 ? ' sc__crews--fleet' : ''}`}>
          {view.ships.map((ship) => (
            <section key={ship.id} className="sc__crew" data-testid="sc-crew" style={{ '--ship': LIVERY[ship.id % LIVERY.length]![0] } as CSSProperties}>
              <span className="sc__score" data-testid="sc-score">
                {ship.score}
              </span>
              <ul className="sc__seats">
                {aboard(ship, players).map((player) => {
                  const seat = ship.crew.indexOf(player.id);
                  const station = seat < 0 ? undefined : stationOf(ship.crew.length, seat, wave);
                  return (
                    <li key={player.id} className={`sc__seat${player.connected ? '' : ' sc__seat--away'}`} data-testid="sc-seat" data-station={station} style={{ '--player': player.color } as CSSProperties}>
                      <AvatarSprite className="sc__face" avatar={player.avatar} label={player.name} />
                      <span className="sc__who">
                        <Name name={player.name} />
                        <span className="sc__job">{station && player.connected ? JOBS[station] : 'Away'}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
        {banner && (
          <p key={banner} className={`sc__banner${banner.length > 3 ? ` sc__banner--words sc__banner--${wordsAt(view.ships)}` : ''}`} data-testid="sc-banner">
            {banner}
          </p>
        )}
        {phase === 'ready' && <p className="sc__how">One ship, one job each. Check your phone for your station!</p>}
      </div>
    );
  },
};
