import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '../../engine/game-sdk';
import { AvatarSprite } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface } from '../../engine/client/gestures';
import { FALL_MS, LANES, POINTS, type Drop, type Kind } from './logic';
import { DROP_SPRITES, SPRITES } from './sprites';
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

/** The scoop a pilot rides in, on the avatar's pixel grid and painted in the player's colour. */
const Scoop = () => (
  <svg className="ss__scoop" viewBox="0 0 40 16" shapeRendering="crispEdges" aria-hidden>
    <path className="ss__scoop-ink" d="M1 0h38v1h1v4h-1v3h-1v2h-1v2h-2v2h-2v1h-3v1H10v-1H7v-1H5v-2H3v-2H2V8H1V5H0V1h1z" />
    <path className="ss__scoop-body" d="M2 5h36v2H2zM3 7h34v2H3zM4 9h32v2H4zM6 11h28v2H6zM8 13h24v1H8zM11 14h18v1H11z" />
    <path className="ss__scoop-shade" d="M4 10h32v1H4zM6 11h28v2H6zM8 13h24v1H8zM11 14h18v1H11zM1 3h38v1H1z" />
    <path className="ss__scoop-rim" d="M1 1h38v2H1z" />
    <path className="ss__scoop-shine" d="M4 6h7v1H4zM4 7h2v1H4z" />
  </svg>
);

export const starScoopUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(50);
    const t = now();
    const waiting = t < view.startsAt;
    const over = t >= view.playUntil;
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
      <div className="ss" style={vars({ '--lanes': LANES, '--sky': `url("${SPRITES.sky}")` })}>
        <div className="ss__sky" />
        <div className="ss__sky ss__sky--near" />
        <img className="ss__planet" src={SPRITES.planet} alt="" />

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
            <img
              key={d.i}
              className={`ss__drop ss__drop--${d.kind}${d.caught ? ' ss__drop--caught' : ''}`}
              src={DROP_SPRITES[d.kind]}
              alt=""
              style={vars({ '--lane': d.lane, '--delay': `${Math.round(d.at - FALL_MS - t)}ms`, '--fall': `${FALL_MS}ms` })}
              // The delay is fixed when the drop appears; later renders must not restart the fall.
              ref={(el) => {
                if (el && !el.dataset.delay) {
                  el.dataset.delay = '1';
                  el.style.animationDelay = `${Math.round(d.at - FALL_MS - now())}ms`;
                }
              }}
            />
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
                <span className="ss__hull">
                  <AvatarSprite
                    className="ss__pilot"
                    avatar={p.avatar}
                    action={hit ? (hit.kind === 'rock' ? 'stun' : 'dance') : waiting ? 'wave' : 'idle'}
                    play
                    label={p.name}
                  />
                  <Scoop />
                </span>
              </div>
            );
          })}
        </div>

        {waiting && (
          <div className="ss__banner">
            <p className="ss__count">{secondsLeft(view.startsAt, t)}</p>
            <ul className="ss__legend">
              {KINDS.map((kind) => (
                <li key={kind}>
                  <img src={DROP_SPRITES[kind]} alt="" /> {signed(POINTS[kind])}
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
          </span>
          <span className="ss-pad__middle">
            <span className="ss-pad__score" data-testid="ss-score">
              {view.score}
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
          </span>
        </GestureSurface>
      </div>
    );
  },
};
