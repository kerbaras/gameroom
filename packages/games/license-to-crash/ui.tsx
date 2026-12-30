import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { GameUi, Player } from '../../engine/game-sdk';
import { AvatarSprite } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface } from '../../engine/client/gestures';
import { CueSprite, EffectSprite, PropSprite, useEffects } from '../../engine/client/sprites';
import { kit } from './kit';
import { LAPS } from './logic';
import { GROUND_H, GROUND_W, PX, paintIsland } from './scene';
import { carCell, carFrame, fixtures, sheetUrl, usePainted, viewOf, type Model, type View } from './sprites';
import { CRATES, Surface, TRAFFIC_COUNT, WORLD_H, WORLD_W, surfaceAt, trafficAt } from './track';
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

/** The island and its circuit: the kit's tiles and fixtures, painted at the kit's size and kept moving on its clips. */
function Island() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current?.getContext('2d');
    if (!c) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let painted = false;
    const paint = () => {
      if (!painted || !still) painted = paintIsland(c, still ? 0 : performance.now());
    };
    paint();
    const id = window.setInterval(paint, 107);
    return () => clearInterval(id);
  }, []);
  return <canvas ref={canvas} className="ltc__ground" width={GROUND_W} height={GROUND_H} aria-hidden />;
}

/** A car from the kit's garage: its rear layer, whoever rides in it, then its front layer. */
function Ride({ model, view, frame, rear, front, children }: { model: Model; view: View; frame: number; rear?: string; front: string; children?: ReactNode }) {
  const { index } = carFrame(model, view, frame);
  return (
    <span className="ltc__ride" data-view={view}>
      {rear && <span className="ltc__layer" style={carCell(model, rear, index)} />}
      {children}
      <span className="ltc__layer" style={carCell(model, front, index)} />
    </span>
  );
}

/** A crate of the crate run: the kit's box. */
const CRATE = (() => {
  const [x, y, w, h] = fixtures.cell('box', 0);
  const { columns } = kit.fixtures;
  const rows = Math.ceil((kit.fixtures.clips.checkpoint.start + kit.fixtures.clips.checkpoint.count) / columns);
  return vars({
    backgroundImage: `url(${sheetUrl('terrain-props')})`,
    backgroundSize: `${columns * 100}% ${rows * 100}%`,
    backgroundPosition: `${(x / w / (columns - 1)) * 100}% ${(y / h / (rows - 1)) * 100}%`,
  });
})();

/** A player's car, in the colour of the player it belongs to. */
function PlayerCar({ model, color, view, frame, children }: { model: Model; color: string; view: View; frame: number; children: ReactNode }) {
  const rear = usePainted(`${model}-rear`, color);
  const front = usePainted(`${model}-front`, color);
  return <Ride model={model} view={view} frame={frame} rear={rear} front={front}>{children}</Ride>;
}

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

/** Whatever is lower on the screen is nearer, and drawn over what is behind it. */
const depth = (y: number) => 10 + Math.round(y);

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
      <span className={`ltc-pad__arrow${steer < 0 ? ' ltc-pad__arrow--on' : ''}`} aria-hidden>‹<CueSprite name="hold" className="ltc-pad__cue" /></span>
      <svg className="ltc-pad__rim" viewBox="-50 -50 100 100" style={{ rotate: `${steer * 70}deg` }} aria-hidden>
        <circle r="42" fill="none" stroke="#1b0d3c" strokeWidth="15" />
        <circle r="42" fill="none" stroke="#fff7e8" strokeWidth="9" />
        <path d="M-40 0h80M0 0v40" stroke="#1b0d3c" strokeWidth="15" strokeLinecap="round" />
        <path d="M-40 0h80M0 0v40" stroke="#fff7e8" strokeWidth="9" strokeLinecap="round" />
        <circle r="11" fill="#ffdf4d" stroke="#1b0d3c" strokeWidth="3" />
        <path d="M-6-42a42 42 0 0 1 12 0" fill="none" stroke="#ff4f7b" strokeWidth="9" />
      </svg>
      <span className={`ltc-pad__arrow${steer > 0 ? ' ltc-pad__arrow--on' : ''}`} aria-hidden>›<CueSprite name="hold" className="ltc-pad__cue" /></span>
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
    const views = useRef(new Map<string, View>());
    const facing = (id: string, a: number) => {
      const view = viewOf(a, views.current.get(id));
      views.current.set(id, view);
      return view;
    };

    // The kit's effects mark what happens on the road: where it happened, in world units.
    const fx = useEffects<{ x: number; y: number; size: number }>();
    const seen = useRef({ view, dustAt: new Map<string, number>() });
    useEffect(() => {
      const { view: was, dustAt } = seen.current;
      seen.current.view = view;
      view.crates.forEach((whole, i) => {
        if (!whole && was.crates[i]) fx.start('burst', { x: CRATES[i]![0], y: CRATES[i]![1], size: 12 });
      });
      for (const car of view.cars) {
        const before = was.cars.find((c) => c.id === car.id);
        if (!before) continue;
        if (car.hitAt !== before.hitAt) fx.start('impact', { x: car.x, y: car.y - 2, size: 13 });
        if (car.wet && !before.wet) fx.start('splash', { x: car.x, y: car.y, size: 16 });
        if (!car.air && before.air) fx.start('landing', { x: car.x, y: car.y + 1, size: 13 });
        if (car.done && !before.done) fx.start('confetti', { x: car.x, y: car.y - 5, size: 22 });
        const loose = !car.air && !car.wet && Math.abs(car.v) > 8 && surfaceAt(car.x, car.y) !== Surface.Road;
        if (loose && view.at - (dustAt.get(car.id) ?? 0) >= 240) {
          dustAt.set(car.id, view.at);
          fx.start('dust', { x: car.x - Math.cos(car.a) * 3, y: car.y - Math.sin(car.a) * 3 + 1, size: 9 });
        }
      }
    }, [view]);

    return (
      <div className="ltc">
        <div className="ltc__world" style={vars({ '--w': WORLD_W, '--h': WORLD_H, '--px': 1 / PX })}>
          <Island />

          {CRATES.map(([x, y], i) => view.crates[i] && <div key={i} className="ltc__crate" data-testid="ltc-crate" style={{ ...at(x, y), ...CRATE }} />)}

          {Array.from({ length: TRAFFIC_COUNT }, (_, i) => {
            const kart = trafficAt(i, t - view.startsAt);
            return (
              <div key={i} className="ltc__traffic" style={{ ...at(kart.x, kart.y), zIndex: depth(kart.y), ...vars({ '--a': `${kart.a}rad` }) }}>
                <span className="ltc__shadow" />
                <Ride model="kart" view={facing(`traffic${i}`, kart.a)} frame={waiting ? 0 : Math.floor(t / 100)} front={sheetUrl('kart-crew')} />
              </div>
            );
          })}

          {view.cars.map((car) => {
            const [driver, mate] = [who(car.wheel), who(car.pedals)];
            if (!driver) return null;
            const owner = who(car.id) ?? driver;
            const bang = car.hitAt > 0 && t - car.hitAt < BANG_MS;
            const state = car.wet ? 'wet' : car.air ? 'air' : bang ? 'bang' : car.done ? 'done' : 'drive';
            const model: Model = mate ? 'rallyCar' : 'kart';
            const looks = facing(car.id, car.a);
            const frame = Math.abs(car.v) > 1 ? Math.floor(t / 100) : 0;
            const { seats } = carFrame(model, looks, frame);
            return (
              <div
                key={car.id}
                className={`ltc__car ltc__car--${state}`}
                data-testid="ltc-car"
                data-lap={car.lap}
                style={{ ...at(car.x, car.y), zIndex: depth(car.air ? WORLD_H : car.y), ...vars({ '--a': `${car.a}rad`, '--player': owner.color }) }}
              >
                <span className="ltc__shadow" />
                <PlayerCar model={model} color={owner.color} view={looks} frame={frame}>
                  {/* Each of the crew sits on the seat the kit gives that frame: seen from behind when the car drives up the screen. */}
                  {[driver, mate].map((p, seat) => {
                    if (!p) return null;
                    const [x, y, scale] = seats[seat]!;
                    const action = car.wet || bang ? 'stun' : car.done || car.air ? 'cheer' : looks === 'back' ? 'walkBack' : 'sit';
                    return (
                      <span
                        key={p.id}
                        className={`ltc__rider ltc__rider--${seat ? 'pedals' : 'wheel'}`}
                        style={vars({ '--player': p.color, '--sx': x, '--sy': y, '--ss': scale, '--flip': looks === 'left' ? -1 : 1 })}
                      >
                        <AvatarSprite avatar={p.avatar} action={action} play={action !== 'walkBack'} frame={Math.floor(t / 212) % 2} label={p.name} />
                        <i><SeatIcon seat={seat ? 'pedals' : 'wheel'} /></i>
                      </span>
                    );
                  })}
                </PlayerCar>
                {car.air > 0 && <EffectSprite name="boost" className="ltc__boost" />}
                {bang && <span key={car.hitAt} className="ltc__bang">CRASH!</span>}
                {car.wet && <span className="ltc__splash">SPLASH!</span>}
                {car.air > 0 && <span className="ltc__whee">WHEEE!</span>}
              </div>
            );
          })}

          {fx.live.map(({ id, name, at: where }) => (
            <span key={id} className="ltc__fx" style={{ ...at(where.x, where.y), ...vars({ '--size': where.size }) }}>
              <EffectSprite name={name} onDone={() => fx.end(id)} />
            </span>
          ))}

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
              <p className="ltc__count" key={secondsLeft(view.startsAt, t)}>
                <PropSprite name="stoplight" className="ltc__lights" frame={(3 - Math.min(3, secondsLeft(view.startsAt, t))) * 2} />
                {Math.min(3, secondsLeft(view.startsAt, t))}
              </p>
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
              <CueSprite name="hold" className="ltc-pad__cue" />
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
              <CueSprite name="hold" className="ltc-pad__cue" />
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
