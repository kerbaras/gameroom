import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface } from '@tapup/engine/client/gestures';
import { CueSprite, EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import { stageLegacyAsked, useStage } from '@tapup/engine/client/stage';
import { kit } from './kit';
import { LAPS, licenseToCrash } from './logic';
import { PX, createIsland } from './scene';
import { carCell, carFrame, fixtures, sheetUrl, usePainted, viewOf, type Model, type View } from './sprites';
import { Surface, WORLD_H, WORLD_W, trackOf, type Track } from './track';
import './license-to-crash.css';

type TvView = ReturnType<typeof licenseToCrash.tvView>;

/** How long a crash stays on screen. */
const BANG_MS = 600;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
const vars = (v: Record<string, string | number>) => v as CSSProperties;

/** The island and its circuit: the kit's tiles and fixtures, at the kit's size and kept moving on its clips. */
function Island({ track }: { track: Track }) {
  const latest = useRef(track);
  latest.current = track;
  const ground = useStage((stage) => {
    const draw = createIsland(stage);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return () => draw(still ? 0 : performance.now(), latest.current);
  }, { background: '#67c842' });
  return <div ref={ground} className="ltc__ground" aria-hidden />;
}

/** TEMPORARY, with `legacy-scene.ts`: the drawing from before the stage, fetched only by `?stage=legacy`. */
function LegacyIsland({ track }: { track: Track }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current?.getContext('2d');
    if (!c) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let id = 0;
    let gone = false;
    import('./legacy-scene').then(({ paintIsland }) => {
      if (gone) return;
      let painted = false;
      const paint = () => {
        if (!painted || !still) painted = paintIsland(c, still ? 0 : performance.now(), track);
      };
      paint();
      id = window.setInterval(paint, 107);
    }, console.error);
    return () => {
      gone = true;
      clearInterval(id);
    };
  }, [track]);
  return <canvas ref={canvas} className="ltc__ground" data-renderer="legacy" width={WORLD_W * PX} height={WORLD_H * PX} aria-hidden />;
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

/** CRASH! stands over the car, held back from the edges by its own size at the top of its pop. */
const bangAt = (car: { x: number; y: number }): [x: number, y: number] => [Math.max(7.5, Math.min(WORLD_W - 7.5, car.x)), Math.max(4.6, car.y - 9)];
/** The room a CRASH! takes at the top of its pop, outline and all. */
const BANG_W = 14.4;
const BANG_H = 5.2;

/** Whether a car's latest crash shows a CRASH!. */
type Labels = Map<number, { hitAt: number; shown: boolean }>;

/**
 * The crashed cars that get a CRASH!: cars that ran into each other are one crash, so one whose label would print over an earlier one goes without.
 * A crash is settled in `labels` when it is first seen, so its label does not pop up late as the cars part.
 */
function labelled(crashed: TvView['cars'], labels: Labels): Set<number> {
  const shown: Array<[x: number, y: number]> = [];
  for (const car of [...crashed].sort((a, b) => a.hitAt - b.hitAt)) {
    const [x, y] = bangAt(car);
    let label = labels.get(car.id);
    if (label?.hitAt !== car.hitAt) {
      label = { hitAt: car.hitAt, shown: !shown.some(([bx, by]) => Math.abs(bx - x) < BANG_W && Math.abs(by - y) < BANG_H) };
      labels.set(car.id, label);
    }
    if (label.shown) shown.push([x, y]);
  }
  return new Set(crashed.filter((car) => labels.get(car.id)!.shown).map((car) => car.id));
}

export const licenseToCrashUi: GameUi<TvView> = {
  Tv({ view, players, now }) {
    useTicker(50);
    const t = now();
    const waiting = t < view.startsAt;
    // A TV page from before there were circuits is sent none: it is on the first.
    const track = trackOf(view.track);
    const { crates, board: spots } = track;
    const who = (id: string | null): Player | undefined => players.find((p) => p.id === id);
    const board = [...view.cars].sort((a, b) => a.place - b.place);
    const views = useRef(new Map<string, View>());
    const facing = (id: string, a: number) => {
      const view = viewOf(a, views.current.get(id));
      views.current.set(id, view);
      return view;
    };

    // A crash is timed on the race clock, which starts with the race.
    const crashed = view.cars.filter((car) => car.hitAt > 0 && t - view.startsAt - car.hitAt < BANG_MS);
    const labels = useRef<Labels>(new Map());
    const bangs = labelled(crashed, labels.current);

    // The kit's effects mark what happens on the road: where it happened, in world units.
    const fx = useEffects<{ x: number; y: number; size: number }>();
    const seen = useRef({ view, dustAt: new Map<number, number>() });
    useEffect(() => {
      const { view: was, dustAt } = seen.current;
      seen.current.view = view;
      view.crates.forEach((whole, i) => {
        if (!whole && was.crates[i]) fx.start('burst', { x: crates[i]![0], y: crates[i]![1], size: 12 });
      });
      for (const car of view.cars) {
        const before = was.cars.find((c) => c.id === car.id);
        if (!before) continue;
        if (car.hitAt !== before.hitAt) fx.start('impact', { x: car.x, y: car.y - 2, size: 13 });
        if (car.wet && !before.wet) fx.start('splash', { x: car.x, y: car.y, size: 16 });
        if (!car.air && before.air) fx.start('landing', { x: car.x, y: car.y + 1, size: 13 });
        if (car.done && !before.done) fx.start('confetti', { x: car.x, y: car.y - 5, size: 22 });
        // Clay throws dust up everywhere; tarmac only off the road.
        const loose = !car.air && !car.wet && Math.abs(car.v) > 8 && (track.road === 'clay' || track.surfaceAt(car.x, car.y) !== Surface.Road);
        if (loose && view.t - (dustAt.get(car.id) ?? 0) >= 240) {
          dustAt.set(car.id, view.t);
          fx.start('dust', { x: car.x - Math.cos(car.a) * 3, y: car.y - Math.sin(car.a) * 3 + 1, size: 9 });
        }
      }
    }, [view]);

    return (
      <div className="ltc" data-testid="ltc" data-track={track.id}>
        <div className="ltc__world" style={vars({ '--w': WORLD_W, '--h': WORLD_H, '--px': 1 / PX })}>
          {stageLegacyAsked() ? <LegacyIsland track={track} /> : <Island track={track} />}

          {crates.map(([x, y], i) => view.crates[i] && <div key={i} className="ltc__crate" data-testid="ltc-crate" style={{ ...at(x, y), ...CRATE }} />)}

          {Array.from({ length: track.trafficCount }, (_, i) => {
            const kart = track.trafficAt(i, t - view.startsAt);
            return (
              <div key={i} className="ltc__traffic" data-testid="ltc-traffic" style={{ ...at(kart.x, kart.y), zIndex: depth(kart.y), ...vars({ '--a': `${kart.a}rad` }) }}>
                <span className="ltc__shadow" />
                <Ride model="kart" view={facing(`traffic${i}`, kart.a)} frame={waiting ? 0 : Math.floor(t / 100)} front={sheetUrl('kart-crew')} />
              </div>
            );
          })}

          {view.cars.map((car) => {
            const [driver, mate] = [who(car.wheel), who(car.pedals)];
            if (!driver) return null;
            const owner = who(car.owner) ?? driver;
            const bang = crashed.includes(car);
            const state = car.wet ? 'wet' : car.air ? 'air' : bang ? 'bang' : car.done ? 'done' : 'drive';
            const model: Model = mate ? 'rallyCar' : 'kart';
            const looks = facing(`car${car.id}`, car.a);
            const frame = Math.abs(car.v) > 1 ? Math.floor(t / 100) : 0;
            const { seats } = carFrame(model, looks, frame);
            return (
              <Fragment key={car.id}>
                <div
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
                  {car.air && <EffectSprite name="boost" className="ltc__boost" />}
                  {car.wet && <span className="ltc__splash">SPLASH!</span>}
                  {car.air && <span className="ltc__whee">WHEEE!</span>}
                </div>
                {bangs.has(car.id) && <span key={car.hitAt} className="ltc__bang" style={at(...bangAt(car))}>CRASH!</span>}
              </Fragment>
            );
          })}

          {fx.live.map(({ id, name, at: where }) => (
            <span key={id} className="ltc__fx" style={{ ...at(where.x, where.y), ...vars({ '--size': where.size }) }}>
              <EffectSprite name={name} onDone={() => fx.end(id)} />
            </span>
          ))}

          <section
            className="ltc__board"
            style={spots && vars({ '--logo-x': spots.logo[0], '--logo-y': spots.logo[1], '--places-x': spots.places[0], '--places-y': spots.places[1], '--clock-x': spots.clock[0], '--clock-y': spots.clock[1] })}
          >
            <h1 className="ltc__logo">
              License <span>to</span> Crash
            </h1>
            <ol className="ltc__places">
              {board.map((car) => (
                <li key={car.id} style={vars({ '--player': who(car.owner)?.color ?? '#fff' })}>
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
            <p className="ltc__clock" data-testid="ltc-clock">{waiting ? 'Get ready' : `${secondsLeft(view.finishAt, t)}s`}</p>
          </section>

          {waiting && (
            <div className="ltc__banner">
              <p className="ltc__count" key={secondsLeft(view.startsAt, t)}>
                <PropSprite name="stoplight" className="ltc__lights" frame={3 - Math.min(3, secondsLeft(view.startsAt, t))} />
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
          {view.t > 0 && t >= view.finishAt && (
            <div className="ltc__banner">
              <p className="ltc__count">Finish!</p>
            </div>
          )}
        </div>
      </div>
    );
  },
};
