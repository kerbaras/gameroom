import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { BOSS, JOBS, KINDS, PLAY_MS, SKY_H, WAVES, stationOf, timeline, type starCrew } from './logic';
import { LIVERY, createScene } from './scene';
import './star-crew.css';

type TvView = ReturnType<typeof starCrew.tvView>;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

export const starCrewUi: GameUi<never, TvView> = {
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

    const t = now() - view.startsAt;
    const { wave, phase, until } = timeline(t);
    const left = secondsLeft(until, t);
    /** The boss, while it is flying in. */
    const incoming = view.foes.some(([, kind, x]) => KINDS[kind!] === 'boss' && x! > BOSS.x);
    const banner =
      phase === 'ready' ? `${left}` : phase === 'over' ? 'Mission complete!' : phase === 'swap' ? 'Swap seats!' : t - (until - 24_000) < 900 ? 'Go!' : incoming ? 'Boss!' : '';
    const byId = new Map(players.map((p) => [p.id, p]));
    /** Words go in whichever half of the sky the ships are not in, so they never cover the crew. */
    const shipsLow = view.ships.reduce((sum, ship) => sum + ship.y, 0) / Math.max(1, view.ships.length) > SKY_H / 2 - 0.2;
    return (
      <div className="sc" data-phase={phase} data-sector={view.sector ?? 'patrol'} data-boss={view.foes.find(([, kind]) => KINDS[kind!] === 'boss')?.[6]}>
        <canvas ref={canvas} className="sc__sky" data-testid="sc-sky" />
        <p className="sc__wave" data-testid="sc-wave">
          Wave {Math.min(WAVES, wave + 1)}/{WAVES}
          {phase === 'play' && <span className="sc__clock">{left}</span>}
        </p>
        <div className="sc__route" role="progressbar" aria-label="Mission flown" aria-valuenow={Math.round(Math.min(1, Math.max(0, t / PLAY_MS)) * 100)}>
          <span className="sc__flown" style={{ width: `${Math.min(1, Math.max(0, t / PLAY_MS)) * 100}%` }} />
        </div>
        <div className={`sc__crews${view.ships.length > 1 ? ' sc__crews--fleet' : ''}`}>
          {view.ships.map((ship, i) => (
            <section key={ship.crew.join()} className="sc__crew" data-testid="sc-crew" style={{ '--ship': LIVERY[i % LIVERY.length]![0] } as CSSProperties}>
              <span className="sc__score" data-testid="sc-score">
                {ship.score}
              </span>
              <ul className="sc__seats">
                {ship.crew.map((id, seat) => {
                  const player = byId.get(id);
                  const station = stationOf(ship.crew.length, seat, wave);
                  return (
                    player && (
                      <li key={id} className="sc__seat" data-testid="sc-seat" data-station={station} style={{ '--player': player.color } as CSSProperties}>
                        <AvatarSprite className="sc__face" avatar={player.avatar} label={player.name} />
                        <span className="sc__who">
                          <span className="sc__name">{player.name}</span>
                          <span className="sc__job">{JOBS[station]}</span>
                        </span>
                      </li>
                    )
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
        {banner && (
          <p key={banner} className={`sc__banner${banner.length > 3 ? ` sc__banner--words sc__banner--${shipsLow ? 'high' : 'low'}` : ''}`} data-testid="sc-banner">
            {banner}
          </p>
        )}
        {phase === 'ready' && <p className="sc__how">One ship, one job each. Check your phone for your station!</p>}
      </div>
    );
  },
};
