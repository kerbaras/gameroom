import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi, Player } from '../../engine/game-sdk';
import { AvatarSprite } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface } from '../../engine/client/gestures';
import { CueSprite, EffectSprite, PropSprite } from '../../engine/client/sprites';
import { FALL_MS, LANES, POINTS, type Drop, type Kind } from './logic';
import { SKY, creature, fixture, shipFrame, useGround, useShip, type Fixture } from './sprites';
import './star-scoop.css';

interface Hit {
  at: number;
  kind: Kind;
}
interface TvView {
  startsAt: number;
  playUntil: number;
  drops: Drop[];
  judged: number;
  taken: number[];
  ships: Record<string, { lane: number; score: number; last: Hit | null }>;
}
interface PadView {
  startsAt: number;
  playUntil: number;
  lane: number;
  score: number;
  last: Hit | null;
  best: number;
}
type Input = { lane: number; at: number };

const KINDS: Kind[] = ['star', 'gold', 'rock'];
/** How long a catch or a crash stays on screen. */
const FLASH_MS = 700;
/** A move the server has not shown back after this long is sent again. */
const RESEND_MS = 600;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
const signed = (points: number) => (points > 0 ? `+${points}` : `−${-points}`);
const vars = (v: Record<string, string | number>) => v as CSSProperties;

/** What stands on the moon under the ships, by how far across the screen it is (0 to 100). */
const SCENERY: Array<[at: number, what: 'crystal' | Fixture]> = [
  [5, 'crystal'],
  [19, 'rock'],
  [34, 'lantern'],
  [57, 'oreVein'],
  [73, 'crystal'],
  [91, 'rock'],
];

/** A star, a gem or a boulder, as it falls and as the legend shows it. */
function DropArt({ kind, ms }: { kind: Kind; ms: number }) {
  if (kind === 'rock') return <span className="ss__art ss__art--rock" style={creature('boulder', ms)} />;
  return <PropSprite className={`ss__art ss__art--${kind}`} name={kind === 'star' ? 'sunStar' : 'gem'} play />;
}

/** The kit's starfighter in the pilot's colour: the wings behind the pilot, the hull in front. */
function Ship({ player, action, frame, bob }: { player: Player; action: 'stun' | 'dance' | 'wave' | 'idle'; frame: number; bob: number }) {
  const art = useShip(player.avatar.color);
  const layer = (url: string | undefined) => (url ? { backgroundImage: `url("${url}")`, backgroundPositionX: `${(frame / 7) * 100}%` } : undefined);
  return (
    <span className="ss__hull" style={vars({ '--bob': bob })}>
      <span className="ss__layer" style={layer(art?.rear)} />
      <AvatarSprite className="ss__pilot" avatar={player.avatar} action={action} play label={player.name} />
      <span className="ss__layer" style={layer(art?.front)} />
    </span>
  );
}

export const starScoopUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(50);
    const t = now();
    const waiting = t < view.startsAt;
    const over = t >= view.playUntil;
    const ground = useGround();
    // The ships bob on the kit's own frames; with reduced motion they hold still.
    const still = useRef(window.matchMedia('(prefers-reduced-motion: reduce)').matches).current;
    const { frame, bob } = shipFrame(still ? 0 : t);
    const pilots = players.filter((p) => p.id in view.ships);
    const shipsIn = (lane: number) => pilots.filter((p) => view.ships[p.id]!.lane === lane);

    // Only what is on screen is drawn. Each drop falls on its own CSS animation, started in the past
    // by exactly as much as the drop is already under way, so it lands on the server's schedule.
    const falling = view.drops.flatMap(([lane, kind, offset], i) => {
      const at = view.startsAt + offset;
      if (t < at - FALL_MS || t > at + FLASH_MS) return [];
      // The server confirms a catch a moment after it happens; until then the TV shows what it sees.
      const caught = i < view.judged ? view.taken.includes(i) : t >= at && shipsIn(lane).length > 0;
      return [{ i, lane, kind: KINDS[kind]!, at, caught }];
    });

    return (
      <div className="ss" style={vars({ '--lanes': LANES, '--sky': `url("${SKY}")` })}>

        <header className="ss__hud">
          <ul className="ss__scores">
            {pilots.map((p) => (
              <li key={p.id} style={vars({ '--player': p.color })}>
                <AvatarSprite className="ss__face" avatar={p.avatar} label="" />
                <span className="ss__who">{p.name}</span>
                <span className="ss__score">{view.ships[p.id]!.score}</span>
              </li>
            ))}
          </ul>
          <span className="ss__clock">{waiting ? '' : secondsLeft(view.playUntil, t)}</span>
        </header>

        <div className="ss__field">
          {falling.map((d) => (
            <span
              key={d.i}
              className={`ss__drop ss__drop--${d.kind}${d.caught ? ' ss__drop--caught' : ''}`}
              style={vars({ '--lane': d.lane, '--delay': `${Math.round(d.at - FALL_MS - t)}ms`, '--fall': `${FALL_MS}ms` })}
              // The delay is fixed when the drop appears; later renders must not restart the fall.
              ref={(el) => {
                if (el && !el.dataset.delay) {
                  el.dataset.delay = '1';
                  el.style.animationDelay = `${Math.round(d.at - FALL_MS - now())}ms`;
                }
              }}
            >
              <DropArt kind={d.kind} ms={still ? 0 : t} />
            </span>
          ))}

          {pilots.map((p) => {
            const ship = view.ships[p.id]!;
            const sharing = shipsIn(ship.lane);
            const hit = ship.last && t - ship.last.at < FLASH_MS + 350 ? ship.last : null;
            return (
              <div
                key={p.id}
                className={`ss__ship${hit ? ` ss__ship--${hit.kind === 'rock' ? 'crash' : 'catch'}` : ''}`}
                style={vars({
                  '--player': p.color,
                  '--lane': ship.lane,
                  // Ships in one lane fan out, and every other one stands a row back so each pilot stays readable.
                  '--nudge': (sharing.indexOf(p) - (sharing.length - 1) / 2) * Math.min(0.6, 1.6 / (sharing.length - 1)),
                  '--row': sharing.length > 1 ? sharing.indexOf(p) % 2 : 0,
                })}
              >
                {hit && (
                  <span key={hit.at} className="ss__points">
                    {signed(POINTS[hit.kind])}
                  </span>
                )}
                <Ship player={p} action={hit ? (hit.kind === 'rock' ? 'stun' : 'dance') : waiting ? 'wave' : 'idle'} frame={frame} bob={bob} />
                {hit && <EffectSprite key={`fx${hit.at}`} className="ss__fx" name={hit.kind === 'rock' ? 'impact' : hit.kind === 'gold' ? 'burst' : 'spark'} />}
                {hit?.kind === 'rock' && <EffectSprite className="ss__fx ss__fx--stun" name="stun" />}
              </div>
            );
          })}
        </div>

        <div className="ss__ground" style={ground && vars({ '--top': `url("${ground.top}")`, '--under': `url("${ground.under}")` })}>
          {SCENERY.map(([at, what]) => (
            <span
              key={at}
              className={`ss__scenery ss__scenery--${what === 'crystal' ? 'life' : 'fixture'}`}
              style={{ left: `${at}%`, ...(what === 'crystal' ? creature(what, still ? 0 : t) : fixture(what, still ? 0 : t)) }}
            />
          ))}
        </div>

        {waiting && (
          <div className="ss__banner">
            <p className="ss__count">{secondsLeft(view.startsAt, t)}</p>
            <ul className="ss__legend">
              {KINDS.map((kind) => (
                <li key={kind}>
                  <span className="ss__drop-box">
                    <DropArt kind={kind} ms={0} />
                  </span>
                  {signed(POINTS[kind])}
                </li>
              ))}
            </ul>
          </div>
        )}
        {over && (
          <div className="ss__banner">
            <p className="ss__count">Time!</p>
          </div>
        )}
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker();
    // The phone moves its own ship at once and tells the server where it went and when.
    const [lane, setLane] = useState(view.lane);
    const state = useRef({ lane, server: view.lane, movedAt: 0, sentAt: 0, send, now });
    Object.assign(state.current, { lane, server: view.lane, send, now });
    // The phone's idea of server time can step back when it is corrected; moves must still go out in order.
    const steerTo = (to: number, at: number) => {
      const s = state.current;
      s.movedAt = performance.now();
      s.sentAt = Math.max(s.sentAt + 1, at);
      s.send({ lane: to, at: s.sentAt });
    };
    const steerToRef = useRef(steerTo);
    steerToRef.current = steerTo;

    const t = now();
    const waiting = t < view.startsAt;
    const over = t >= view.playUntil;

    useEffect(() => {
      const id = window.setInterval(() => {
        const s = state.current;
        if (s.lane === s.server || performance.now() - s.movedAt < RESEND_MS) return;
        steerToRef.current(s.lane, s.now());
      }, RESEND_MS / 2);
      return () => clearInterval(id);
    }, []);

    /** `pressedAt` is when the finger landed, on the `performance.now()` clock. */
    const steer = (by: -1 | 1, pressedAt = performance.now()) => {
      if (over) return;
      const next = Math.min(LANES - 1, Math.max(0, lane + by));
      if (next === lane) {
        navigator.vibrate?.([10, 30, 10]);
        return;
      }
      navigator.vibrate?.(8);
      setLane(next);
      // The handler can run late on a busy phone; the move is dated to the touch itself.
      steerTo(next, now() - Math.max(0, performance.now() - pressedAt));
    };

    const hit = view.last && t - view.last.at < FLASH_MS + 350 ? view.last : null;
    const hint = waiting
      ? `Lift off in ${secondsLeft(view.startsAt, t)}`
      : over
        ? 'Time!'
        : hit
          ? `${signed(POINTS[hit.kind])} ${hit.kind === 'rock' ? 'Ouch!' : 'Nice!'}`
          : `${secondsLeft(view.playUntil, t)}s · best ${view.best}`;
    return (
      <div
        className="ss-pad"
        // The gesture kit's keys act on the middle of the surface; here the arrows steer.
        onKeyDownCapture={(e) => {
          if (e.repeat || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
          e.preventDefault();
          e.stopPropagation();
          steer(e.key === 'ArrowLeft' ? -1 : 1);
        }}
      >
        <GestureSurface
          className={`ss-pad__surface${hit ? ` ss-pad__surface--${hit.kind === 'rock' ? 'crash' : 'catch'}` : ''}`}
          aria-label="Press the left or right half to steer"
          data-state={over ? 'over' : waiting ? 'waiting' : 'playing'}
          disabled={over}
          onPress={(press) => steer(press.x < 0.5 ? -1 : 1, press.at)}
        >
          <span className="ss-pad__half" aria-hidden>
            ‹
            <CueSprite className="ss-pad__cue" name="tap" />
          </span>
          <span className="ss-pad__middle">
            <span className="ss-pad__tally">
              <PropSprite className="ss-pad__star" name="sunStar" play={!waiting && !over} />
              <span className="ss-pad__score" data-testid="ss-score">
                {view.score}
              </span>
            </span>
            <span className="ss-pad__hint">{hint}</span>
            <span className="ss-pad__lanes" data-testid="ss-lane" data-lane={lane}>
              {Array.from({ length: LANES }, (_, i) => (
                <i key={i} className={i === lane ? 'ss-pad__here' : undefined} />
              ))}
            </span>
          </span>
          <span className="ss-pad__half" aria-hidden>
            ›
            <CueSprite className="ss-pad__cue" name="tap" />
          </span>
        </GestureSurface>
      </div>
    );
  },
};
