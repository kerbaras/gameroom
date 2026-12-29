import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi, Player } from '../../engine/game-sdk';
import { AvatarSprite } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface } from '../../engine/client/gestures';
import { LAPS } from './logic';
import {
  CRATES, CRATE_R, CRATE_RUN, DIRT_HALF, JUMP_RUN, LOOP, POND, RAMP, ROAD_HALF, START_X, Surface, TRAFFIC_COUNT, WORLD_H, WORLD_W,
  surfaceAt, trafficAt,
} from './track';
import './license-to-crash.css';

interface TvCar {
  id: string;
  wheel: string;
  pedals: string | null;
  x: number;
  y: number;
  a: number;
  v: number;
  turn: number;
  air: number;
  wet: boolean;
  hitAt: number;
  lap: number;
  place: number;
  done: boolean;
}
interface TvView {
  startsAt: number;
  endsAt: number;
  at: number;
  over: boolean;
  crates: boolean[];
  cars: TvCar[];
}
type Role = 'wheel' | 'pedals' | 'solo';
type Pedal = -1 | 0 | 1;
interface PadView {
  startsAt: number;
  endsAt: number;
  over: boolean;
  role: Role;
  mate: string | null;
  seatFrom: number;
  lap: number;
  place: number;
  cars: number;
  done: boolean;
  wet: boolean;
  steer: number;
  pedal: Pedal;
}
type Input = { steer?: number; pedal?: Pedal; at: number };

/** How long a crash stays on screen. */
const BANG_MS = 600;
/** How long the phone shouts about a seat swap. */
const SWAP_MS = 2_500;
/** A control the server has not shown back after this long is sent again. */
const RESEND_MS = 600;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
const vars = (v: Record<string, string | number>) => v as CSSProperties;
const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 10 > 3 || (n > 10 && n < 14) ? 0 : n % 10]}`;
const pathOf = (line: readonly (readonly [number, number])[], closed = false) =>
  `M${line.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}${closed ? 'Z' : ''}`;

const ROAD = pathOf(LOOP, true);
/** Palms and rocks, dealt over the grass the same way every time. */
const SCENERY = (() => {
  const out: Array<{ x: number; y: number; kind: 'palm' | 'bush' | 'rock'; size: number }> = [];
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const clear = (x: number, y: number, by: number) =>
    [[0, 0], [by, 0], [-by, 0], [0, by], [0, -by]].every(([dx, dy]) => surfaceAt(x + dx!, y + dy!) === Surface.Grass);
  for (let i = 0; i < 400 && out.length < 46; i++) {
    const [x, y] = [3 + next() * (WORLD_W - 6), 3 + next() * (WORLD_H - 6)];
    // The middle of the island is kept free for the scoreboard.
    if (!clear(x, y, 3.2) || (x > 50 && x < 128 && y > 21 && y < 40)) continue;
    if (out.some((o) => Math.hypot(o.x - x, o.y - y) < 5.5)) continue;
    const pick = next();
    out.push({ x, y, kind: pick < 0.5 ? 'palm' : pick < 0.8 ? 'bush' : 'rock', size: 0.8 + next() * 0.5 });
  }
  return out.sort((a, b) => a.y - b.y);
})();

/** The island and its circuit: everything that never moves. */
const Circuit = () => (
  <svg className="ltc__ground" viewBox={`0 0 ${WORLD_W} ${WORLD_H}`} preserveAspectRatio="none" aria-hidden>
    <defs>
      <pattern id="ltc-grass" width="8" height="8" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill="#3fd07a" />
        <path d="M1 2.4l.8-1.4.8 1.4M5 6.6l.8-1.4.8 1.4" fill="none" stroke="#27b068" strokeWidth=".5" strokeLinecap="round" />
        <circle cx="6.2" cy="1.6" r=".45" fill="#8af0a6" />
      </pattern>
      <pattern id="ltc-check" width="2" height="2" patternUnits="userSpaceOnUse">
        <rect width="2" height="2" fill="#fff" />
        <path d="M0 0h1v1H0zM1 1h1v1H1z" fill="#1b0d3c" />
      </pattern>
      <pattern id="ltc-chevron" width="3" height="3" patternUnits="userSpaceOnUse">
        <rect width="3" height="3" fill="#ffdf4d" />
        <path d="M0 3l1.5-1.6L3 3" fill="none" stroke="#1b0d3c" strokeWidth=".7" />
      </pattern>
    </defs>
    <rect width={WORLD_W} height={WORLD_H} fill="url(#ltc-grass)" />

    {/* The shortcuts lie under the tarmac, so they join the road cleanly. */}
    {[CRATE_RUN, JUMP_RUN].map((run, i) => (
      <g key={i} fill="none" strokeLinecap="round">
        <path d={pathOf(run)} stroke="#1b0d3c" strokeWidth={DIRT_HALF * 2 + 1.2} />
        <path d={pathOf(run)} stroke="#f2b25c" strokeWidth={DIRT_HALF * 2} />
        <path d={pathOf(run)} stroke="#d98f3d" strokeWidth={DIRT_HALF * 2 - 3.6} strokeDasharray="1.2 4.4" />
      </g>
    ))}

    <g fill="none" strokeLinejoin="round">
      <path d={ROAD} stroke="#1b0d3c" strokeWidth={ROAD_HALF * 2 + 2.6} />
      <path d={ROAD} stroke="#fff" strokeWidth={ROAD_HALF * 2 + 1.4} />
      <path d={ROAD} stroke="#ff4f7b" strokeWidth={ROAD_HALF * 2 + 1.4} strokeDasharray="3 3" />
      <path d={ROAD} stroke="#4a3a8c" strokeWidth={ROAD_HALF * 2} />
      <path d={ROAD} stroke="#5b49a6" strokeWidth={ROAD_HALF * 2 - 5} />
      <path d={ROAD} stroke="#ffdf4d" strokeWidth=".55" strokeDasharray="2.6 3.4" />
    </g>
    <rect x={START_X} y={13.2 - ROAD_HALF} width="2.4" height={ROAD_HALF * 2} fill="url(#ltc-check)" stroke="#1b0d3c" strokeWidth=".35" />

    <ellipse cx={POND.x} cy={POND.y} rx={POND.rx + 0.9} ry={POND.ry + 0.9} fill="#ffe9a8" stroke="#1b0d3c" strokeWidth=".7" />
    <ellipse cx={POND.x} cy={POND.y} rx={POND.rx} ry={POND.ry} fill="#2bb8ff" stroke="#1b0d3c" strokeWidth=".6" />
    <ellipse className="ltc__ripple" cx={POND.x} cy={POND.y} rx={POND.rx - 2.4} ry={POND.ry - 1.8} fill="none" stroke="#9fe6ff" strokeWidth=".5" strokeDasharray="5 4" />
    <path d={`M${POND.x - 5} ${POND.y - 2.6}q2.2-1.4 4.6 0`} fill="none" stroke="#fff" strokeWidth=".7" strokeLinecap="round" />

    <g stroke="#1b0d3c" strokeWidth=".6" strokeLinejoin="round">
      <rect x={RAMP.x0} y={RAMP.y0} width={RAMP.x1 - RAMP.x0} height={RAMP.y1 - RAMP.y0 + 1.6} rx=".8" fill="#b3471f" />
      <rect x={RAMP.x0} y={RAMP.y0} width={RAMP.x1 - RAMP.x0} height={RAMP.y1 - RAMP.y0} rx=".8" fill="url(#ltc-chevron)" />
    </g>

    {SCENERY.map((s, i) => (
      <g key={i} transform={`translate(${s.x.toFixed(1)} ${s.y.toFixed(1)}) scale(${s.size.toFixed(2)})`} stroke="#1b0d3c" strokeWidth=".5" strokeLinejoin="round">
        <ellipse cx=".6" cy="1.6" rx="3" ry="1.1" fill="rgb(27 13 60 / .25)" stroke="none" />
        {s.kind === 'palm' && (
          <>
            <path d="M-.6 1.6q.9-3.4.2-6.2h1.3q.8 3-.1 6.2z" fill="#c7813f" />
            <path d="M.2-4.8q-3.6-2.6-5.6.6 2.8-.8 5.6-.6zM.2-4.8q3.8-2.4 5.6 1 -2.8-1-5.6-1zM.2-4.8q-2-3.6-.4-5.4 1.8 2 .4 5.4zM.2-4.8q-4.4.4-4.2 3.8 1.6-2.6 4.2-3.8zM.2-4.8q4.2.8 3.8 4-1.4-2.8-3.8-4z" fill="#1fd39a" />
            <circle cx=".9" cy="-4.2" r=".7" fill="#ff8a3d" />
          </>
        )}
        {s.kind === 'bush' && (
          <>
            <path d="M-3 1.4a1.8 1.8 0 0 1 .6-3.2 2.2 2.2 0 0 1 4-.8 1.9 1.9 0 0 1 1.6 4z" fill="#19b37d" />
            <circle cx="-1" cy="-.6" r=".5" fill="#ff5fa2" stroke="none" />
            <circle cx="1.2" cy=".1" r=".5" fill="#ffdf4d" stroke="none" />
          </>
        )}
        {s.kind === 'rock' && (
          <>
            <path d="M-2.6 1.4l.6-2.6 2-1.2 2.2.8.8 3z" fill="#b9a8e8" />
            <path d="M-1.4-.8l1.4-.8 1.4.5" fill="none" stroke="#fff" strokeWidth=".4" />
          </>
        )}
      </g>
    ))}
  </svg>
);

/** A crew's car seen from above, nose to the right, in the colours of the two who share it. */
const CarBody = ({ turn }: { turn: number }) => (
  <svg className="ltc__body" viewBox="-5 -3.4 10 6.8" aria-hidden>
    <g stroke="#1b0d3c" strokeWidth=".45" strokeLinejoin="round">
      {[[-2.6, -2.9, 0], [-2.6, 1.7, 0], [2.2, -2.9, 1], [2.2, 1.7, 1]].map(([x, y, front], i) => (
        <rect key={i} x={x! - 0.9} y={y} width="1.9" height="1.2" rx=".4" fill="#1b0d3c" transform={front ? `rotate(${turn * 24} ${x} ${y! + 0.6})` : undefined} />
      ))}
      <path className="ltc__paint" d="M-4.3-1.6q0-.8.9-.8h5.2q2.6.2 2.8 2.4-.2 2.2-2.8 2.4h-5.2q-.9 0-.9-.8z" />
      <path className="ltc__stripe" d="M-4.3-.55h8.85v1.1H-4.3z" stroke="none" />
      <path d="M-1.9-1.7h2.6l1 .5v2.4l-1 .5h-2.6z" fill="#1b0d3c" />
      <path d="M-4.6-2.1h.9v4.2h-.9z" className="ltc__stripe" />
      <path d="M3.9-1.5l.5.5M3.9 1.5l.5-.5" stroke="#ffdf4d" strokeWidth=".6" strokeLinecap="round" />
    </g>
  </svg>
);

const Truck = () => (
  <svg className="ltc__truck-art" viewBox="-5.4 -3 10.8 6" aria-hidden>
    <g stroke="#1b0d3c" strokeWidth=".45" strokeLinejoin="round">
      <rect x="-5" y="-2.6" width="6.8" height="5.2" rx=".5" fill="#fff7e8" />
      <path d="M-4-2.6v5.2M-2-2.6v5.2M0-2.6v5.2" stroke="#ff8a3d" strokeWidth=".7" />
      <rect x="2.1" y="-2.2" width="2.9" height="4.4" rx=".8" fill="#ff8a3d" />
      <rect x="3.3" y="-1.7" width="1" height="3.4" rx=".3" fill="#9fe6ff" />
    </g>
  </svg>
);

const Crate = ({ whole }: { whole: boolean }) =>
  whole ? (
    <svg className="ltc__crate-art" viewBox="-2.6 -2.6 5.2 5.2" aria-hidden>
      <g stroke="#1b0d3c" strokeWidth=".45" strokeLinejoin="round">
        <rect x="-2.2" y="-2.2" width="4.4" height="4.4" rx=".3" fill="#ffb347" />
        <path d="M-2.2-2.2l4.4 4.4M2.2-2.2l-4.4 4.4" stroke="#b3601f" strokeWidth=".7" />
        <rect x="-2.2" y="-2.2" width="4.4" height="4.4" rx=".3" fill="none" />
      </g>
    </svg>
  ) : (
    <svg className="ltc__crate-art ltc__crate-art--bits" viewBox="-2.6 -2.6 5.2 5.2" aria-hidden>
      <g stroke="#1b0d3c" strokeWidth=".3" fill="#ffb347">
        <path d="M-2-1.4l1.4-.4.3 1-1.4.4zM.6-2l1.2.6-.5.9-1.2-.6zM-1.2.8l1.5.3-.2 1-1.5-.3zM1 .6l1.1-.5.4.9-1.1.5z" />
      </g>
    </svg>
  );

/** The badge of a seat: a steering wheel or a pedal. */
const SeatIcon = ({ seat }: { seat: 'wheel' | 'pedals' }) => (
  <svg className="ltc__seat" viewBox="-6 -6 12 12" aria-hidden>
    {seat === 'wheel' ? (
      <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <circle r="4.2" />
        <path d="M-4 0h8M0 0v4" />
      </g>
    ) : (
      <g stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
        <rect x="-2.6" y="-4.6" width="5.2" height="9.2" rx="1.4" fill="none" />
        <path d="M-2.4-1.6h4.8M-2.4.8h4.8" />
      </g>
    )}
  </svg>
);

/** The places of a point in the world, as CSS. */
const at = (x: number, y: number) => vars({ '--x': x, '--y': y });

/** Sends one control with its time, again whenever the server does not show it back. */
function useControl(
  key: 'steer' | 'pedal',
  server: number,
  seatFrom: number,
  send: (input: Input) => void,
  now: () => number,
): [number, (value: number, pressedAt?: number) => void] {
  const [value, setValue] = useState(0);
  const state = useRef({ value, server, changedAt: 0, sentAt: 0, send, now });
  Object.assign(state.current, { value, server, send, now });
  const push = (next: number, at: number) => {
    const s = state.current;
    s.changedAt = performance.now();
    // The phone's idea of server time can step back when it is corrected; changes must still go out in order.
    s.sentAt = Math.max(s.sentAt + 1, at);
    s.send({ [key]: next, at: s.sentAt } as Input);
  };
  const pushRef = useRef(push);
  pushRef.current = push;
  // A new seat starts with nothing held: the server has dropped what the last one held too.
  useEffect(() => setValue(0), [seatFrom]);
  useEffect(() => {
    const id = window.setInterval(() => {
      const s = state.current;
      if (s.value === s.server || performance.now() - s.changedAt < RESEND_MS) return;
      pushRef.current(s.value, s.now());
    }, RESEND_MS / 2);
    return () => clearInterval(id);
  }, []);
  const set = (next: number, pressedAt = performance.now()) => {
    if (next === state.current.value) return;
    state.current.value = next;
    setValue(next);
    // The handler can run late on a busy phone; the change is dated to the touch itself.
    push(next, now() - Math.max(0, performance.now() - pressedAt));
  };
  return [value, set];
}

const stamp = (e: { timeStamp: number }) => (e.timeStamp > 0 && e.timeStamp <= performance.now() ? e.timeStamp : performance.now());

/** The wheel: hold the left or right half of the phone to turn that way, lift to straighten up. */
function Wheel({ steer, set, disabled }: { steer: number; set: (v: number, at?: number) => void; disabled: boolean }) {
  // Every finger or arrow key that is down, newest last: two thumbs can trade sides without a gap.
  const fingers = useRef<Array<{ id: number | string; side: number }>>([]);
  const settle = (at: number) => set(fingers.current.at(-1)?.side ?? 0, at);
  const lift = (id: number | string, e: { timeStamp: number }) => {
    fingers.current = fingers.current.filter((f) => f.id !== id);
    settle(stamp(e));
  };
  useEffect(() => {
    if (!disabled) return;
    fingers.current = [];
    set(0);
  }, [disabled]);
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Hold the left or right half to steer"
      aria-valuemin={-1}
      aria-valuemax={1}
      aria-valuenow={steer}
      aria-disabled={disabled || undefined}
      className="gesture ltc-pad__wheel"
      data-testid="ltc-wheel"
      data-steer={steer}
      onPointerDown={(e) => {
        if (disabled) return;
        const box = e.currentTarget.getBoundingClientRect();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // a pointer that cannot be captured still steers while it stays on the wheel
        }
        fingers.current.push({ id: e.pointerId, side: e.clientX - box.left < box.width / 2 ? -1 : 1 });
        navigator.vibrate?.(8);
        settle(stamp(e));
      }}
      onPointerUp={(e) => lift(e.pointerId, e)}
      onPointerCancel={(e) => lift(e.pointerId, e)}
      onKeyDown={(e) => {
        if (disabled || e.repeat || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
        e.preventDefault();
        fingers.current.push({ id: e.key, side: e.key === 'ArrowLeft' ? -1 : 1 });
        settle(stamp(e));
      }}
      onKeyUp={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') lift(e.key, e);
      }}
    >
      <span className={`ltc-pad__arrow${steer < 0 ? ' ltc-pad__arrow--on' : ''}`} aria-hidden>‹</span>
      <svg className="ltc-pad__rim" viewBox="-50 -50 100 100" style={{ rotate: `${steer * 70}deg` }} aria-hidden>
        <circle r="42" fill="none" stroke="#1b0d3c" strokeWidth="15" />
        <circle r="42" fill="none" stroke="#fff7e8" strokeWidth="9" />
        <path d="M-40 0h80M0 0v40" stroke="#1b0d3c" strokeWidth="15" strokeLinecap="round" />
        <path d="M-40 0h80M0 0v40" stroke="#fff7e8" strokeWidth="9" strokeLinecap="round" />
        <circle r="11" fill="#ffdf4d" stroke="#1b0d3c" strokeWidth="3" />
        <path d="M-6-42a42 42 0 0 1 12 0" fill="none" stroke="#ff4f7b" strokeWidth="9" />
      </svg>
      <span className={`ltc-pad__arrow${steer > 0 ? ' ltc-pad__arrow--on' : ''}`} aria-hidden>›</span>
    </div>
  );
}

export const licenseToCrashUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(50);
    const t = now();
    const waiting = t < view.startsAt;
    const who = (id: string | null): Player | undefined => players.find((p) => p.id === id);
    const board = [...view.cars].sort((a, b) => a.place - b.place);

    return (
      <div className="ltc">
        <div className="ltc__world" style={vars({ '--w': WORLD_W, '--h': WORLD_H })}>
          <Circuit />

          {CRATES.map(([x, y], i) => (
            <div key={i} className={`ltc__crate${view.crates[i] ? '' : ' ltc__crate--smashed'}`} style={{ ...at(x, y), ...vars({ '--r': CRATE_R }) }}>
              <Crate whole={view.crates[i]!} />
            </div>
          ))}

          {Array.from({ length: TRAFFIC_COUNT }, (_, i) => {
            const truck = trafficAt(i, t - view.startsAt);
            return (
              <div key={i} className="ltc__truck" style={{ ...at(truck.x, truck.y), ...vars({ '--a': `${truck.a}rad` }) }}>
                <Truck />
              </div>
            );
          })}

          {view.cars.map((car) => {
            const [driver, mate] = [who(car.wheel), who(car.pedals)];
            if (!driver) return null;
            const owner = who(car.id) ?? driver;
            const second = car.id === car.wheel ? mate : driver;
            const bang = car.hitAt > 0 && t - car.hitAt < BANG_MS;
            const state = car.wet ? 'wet' : car.air ? 'air' : bang ? 'bang' : car.done ? 'done' : 'drive';
            return (
              <div
                key={car.id}
                className={`ltc__car ltc__car--${state}`}
                data-testid="ltc-car"
                data-lap={car.lap}
                style={{ ...at(car.x, car.y), ...vars({ '--a': `${car.a}rad`, '--player': owner.color, '--mate': (second ?? owner).color }) }}
              >
                <span className="ltc__shadow" />
                <span className="ltc__chassis">
                  <CarBody turn={car.turn} />
                </span>
                {/* The crew ride on top, facing the screen whichever way the car points. */}
                <span className="ltc__crew">
                  {[driver, mate].map(
                    (p, seat) =>
                      p && (
                        <span key={p.id} className={`ltc__rider ltc__rider--${seat ? 'pedals' : 'wheel'}`} style={vars({ '--player': p.color })}>
                          <AvatarSprite avatar={p.avatar} action={car.wet || bang ? 'stun' : car.done ? 'cheer' : car.air ? 'cheer' : 'sit'} play label={p.name} />
                          <i><SeatIcon seat={seat ? 'pedals' : 'wheel'} /></i>
                        </span>
                      ),
                  )}
                </span>
                {bang && <span key={car.hitAt} className="ltc__bang">CRASH!</span>}
                {car.wet && <span className="ltc__splash">SPLASH!</span>}
                {car.air > 0 && <span className="ltc__whee">WHEEE!</span>}
              </div>
            );
          })}

          <section className="ltc__board">
            <h1 className="ltc__logo">
              License <span>to</span> Crash
            </h1>
            <ol className="ltc__places">
              {board.map((car) => (
                <li key={car.id} style={vars({ '--player': (who(car.id) ?? who(car.wheel))?.color ?? '#fff' })}>
                  <b>{car.place}</b>
                  <span className="ltc__faces">
                    {[car.wheel, car.pedals].map((id) => {
                      const p = who(id);
                      return p && <AvatarSprite key={p.id} className="ltc__face" avatar={p.avatar} label="" />;
                    })}
                  </span>
                  <span className="ltc__names">{[who(car.wheel)?.name, who(car.pedals)?.name].filter(Boolean).join(' + ')}</span>
                  <span className="ltc__lap">{car.done ? 'Done' : `${Math.min(LAPS, car.lap + 1)}/${LAPS}`}</span>
                </li>
              ))}
            </ol>
            <p className="ltc__clock" data-testid="ltc-clock">{waiting ? 'Get ready' : `${secondsLeft(view.endsAt, t)}s`}</p>
          </section>

          {waiting && (
            <div className="ltc__banner">
              <p className="ltc__count" key={secondsLeft(view.startsAt, t)}>{Math.min(3, secondsLeft(view.startsAt, t))}</p>
              <p className="ltc__how">
                <SeatIcon seat="wheel" /> steers · <SeatIcon seat="pedals" /> has the pedals · seats swap every lap
              </p>
            </div>
          )}
          {!waiting && t - view.startsAt < 900 && (
            <div className="ltc__banner">
              <p className="ltc__count">GO!</p>
            </div>
          )}
          {view.over && (
            <div className="ltc__banner">
              <p className="ltc__count">Finish!</p>
            </div>
          )}
        </div>
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker();
    const t = now();
    const waiting = t < view.startsAt;
    const stopped = view.over || view.done;
    const [steer, setSteer] = useControl('steer', view.steer, view.seatFrom, send, now);
    const [pedal, setPedal] = useControl('pedal', view.pedal, view.seatFrom, send, now);
    // Brake wins when both pedals are down.
    const feet = useRef({ gas: false, brake: false });
    const press = (foot: 'gas' | 'brake', down: boolean, pressedAt?: number) => {
      feet.current[foot] = down;
      if (down) navigator.vibrate?.(8);
      setPedal(feet.current.brake ? -1 : feet.current.gas ? 1 : 0, pressedAt);
    };
    useEffect(() => {
      feet.current = { gas: false, brake: false };
      if (view.seatFrom) navigator.vibrate?.([40, 60, 40]);
    }, [view.seatFrom]);

    const swapped = view.seatFrom > 0 && t - view.seatFrom < SWAP_MS;
    const seat = view.role === 'pedals' ? 'You have the pedals' : view.role === 'wheel' ? 'You steer' : 'You drive alone';
    const hint = view.done
      ? `Finished ${ordinal(view.place)}!`
      : view.over
        ? 'Time!'
        : waiting
          ? `Lights out in ${secondsLeft(view.startsAt, t)}`
          : view.wet
            ? 'Splash! Fishing you out…'
            : swapped
              ? 'Swap seats!'
              : view.role === 'pedals'
                ? `${view.mate} steers. Shout!`
                : view.role === 'wheel'
                  ? `${view.mate} has the pedals. Shout!`
                  : 'The car keeps its own speed';
    return (
      <div className={`ltc-pad ltc-pad--${view.role}${swapped ? ' ltc-pad--swapped' : ''}`} data-testid="ltc-pad" data-role={view.role} data-state={stopped ? 'over' : waiting ? 'waiting' : 'playing'}>
        <header className="ltc-pad__top">
          <strong className="ltc-pad__seat" data-testid="ltc-seat">{seat}</strong>
          <span className="ltc-pad__hint">{hint}</span>
          <span className="ltc-pad__race">
            Lap {view.lap}/{LAPS} · {ordinal(view.place)} of {view.cars}
          </span>
        </header>
        {view.role === 'pedals' ? (
          <div className="ltc-pad__pedals">
            <GestureSurface
              className={`ltc-pad__pedal ltc-pad__pedal--brake${pedal < 0 ? ' ltc-pad__pedal--down' : ''}`}
              data-testid="ltc-brake"
              aria-label="Hold to brake, keep holding to reverse"
              disabled={stopped}
              onPress={(p) => press('brake', true, p.at)}
              onRelease={() => press('brake', false)}
            >
              <span>BRAKE</span>
            </GestureSurface>
            <GestureSurface
              className={`ltc-pad__pedal ltc-pad__pedal--gas${pedal > 0 ? ' ltc-pad__pedal--down' : ''}`}
              data-testid="ltc-gas"
              aria-label="Hold to accelerate"
              disabled={stopped}
              onPress={(p) => press('gas', true, p.at)}
              onRelease={() => press('gas', false)}
            >
              <span>GAS</span>
            </GestureSurface>
          </div>
        ) : (
          <Wheel steer={steer} set={setSteer} disabled={stopped} />
        )}
      </div>
    );
  },
};
