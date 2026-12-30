import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi, Player } from '../../engine/game-sdk';
import type { Avatar } from '../../engine/avatar';
import { AvatarSprite, socketPosition } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface, useMotionAccess, type SwipeDir } from '../../engine/client/gestures';
import { CueSprite, EffectSprite, PropSprite, useEffects } from '../../engine/client/sprites';
import { APPROACH, LANE_H, SKY_H, laneMap, paintLane, paintSky, paintSweep } from './art';
import { RELEASE_MS, SWEEP_MS, frameDone, scoreOf, type Bowler, type Shot } from './logic';
import { FRAME_MS, HEAD_PIN_X, LANE_END, PIN_COUNT, PIN_SPOTS, pinsIn, roll, type Body, type Throw } from './physics';
import { readFlick, readSwing, type Motion, type Touch } from './swing';
import './boardwalk-bowl.css';

type Phase = 'ready' | 'bowling' | 'pause' | 'over';
interface TvView {
  phase: Phase;
  frame: number;
  frames: number;
  until: number;
  bowlers: Record<string, Bowler>;
}
interface PadView {
  phase: Phase;
  frame: number;
  frames: number;
  until: number;
  bowler: Bowler | null;
  score: number;
  place: number;
}

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/** A frame as it is written on a score sheet: X for a strike, / for a spare, - for a miss. */
export function marks(balls: number[]): string {
  let standing = PIN_COUNT;
  let first = true;
  return balls
    .map((pins) => {
      const strike = first && pins === PIN_COUNT;
      standing -= pins;
      first = standing === 0;
      if (standing > 0) return pins === 0 ? '-' : String(pins);
      standing = PIN_COUNT;
      return strike ? 'X' : '/';
    })
    .join('');
}

const standingPins = (mask: number): Body[] =>
  PIN_SPOTS.flatMap((spot, i) => (mask & (1 << i) ? [{ ...spot, gone: false, fallen: false }] : []));

/** What a ball did, in the words shouted over the lane. */
function callOf(shot: Shot): string {
  const fell = pinsIn(shot.before) - pinsIn(shot.after);
  if (shot.after === 0) return shot.fresh ? 'Strike!' : 'Spare!';
  return fell === 0 ? 'Miss' : String(fell);
}

type Spot = { x: number; y: number };
const SPOTS = Array.from({ length: PIN_COUNT }, (_, spot) => spot);
/** The middle of the pin deck, in lane widths, where a strike goes off. */
const DECK_MIDDLE: Spot = { x: (HEAD_PIN_X + LANE_END) / 2, y: 0 };

/**
 * One lane: the boards on a canvas, and over them the kit's pins and ball, moved through the bowler's latest throw as
 * it is replayed. Pins that go over kick up dust, the first hit lands with an impact and a cleared deck bursts.
 */
function LaneView({ bowler, avatar, open, now }: { bowler: Bowler; avatar: Avatar; open: boolean; now: () => number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ball = useRef<HTMLSpanElement>(null);
  const pins = useRef<Array<HTMLSpanElement | null>>([]);
  const { live, start, end } = useEffects<Spot>();
  const latest = useRef({ bowler, open, now });
  latest.current = { bowler, open, now };

  useEffect(() => {
    const el = canvas.current!;
    const g = el.getContext('2d')!;
    const lane = document.createElement('canvas');
    let painted = 0;
    let replay: { n: number; frames: Body[][]; spots: number[]; fallen: Set<number>; landed: boolean } | null = null;
    let raf = 0;

    const resize = () => {
      const box = el.getBoundingClientRect();
      const width = box.height > 0 ? Math.max(160, Math.round((LANE_H * box.width) / box.height)) : 0;
      if (!width || width === painted) return;
      el.width = lane.width = painted = width;
      el.height = lane.height = LANE_H;
      paintLane(lane.getContext('2d')!, width);
    };
    const watcher = new ResizeObserver(resize);
    watcher.observe(el);
    resize();

    /** Puts a sprite on the lane, or takes it off with `at` null. Nearer the viewer is drawn over what is behind. */
    const put = (sprite: HTMLSpanElement | null, at: Spot | null, state = 'up') => {
      if (!sprite) return;
      sprite.dataset.state = at ? state : 'off';
      if (!at) return;
      sprite.style.left = `${(at.x / painted) * 100}%`;
      sprite.style.top = `${(at.y / LANE_H) * 100}%`;
      sprite.style.zIndex = String(Math.round(at.y));
    };

    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (!painted) return;
      const { bowler: b, open: canBowl, now: clock } = latest.current;
      const map = laneMap(painted);
      const onLane = ({ x, y }: Spot): Spot => ({ x: map.x(x), y: map.y(y) });
      /** A lane position as fractions of the lane's box, to start an effect at. */
      const within = (at: Spot): Spot => ({ x: map.x(at.x) / painted, y: map.y(at.y) / LANE_H });
      const shot = b.shot;
      const t = shot ? clock() - shot.at - RELEASE_MS : Infinity;
      g.drawImage(lane, 0, 0);
      if (!shot || t < 0 || t >= shot.ms + SWEEP_MS) {
        // Between balls: the pins as they stand, or as they stood while the bowler runs up.
        const standing = shot && t < 0 ? shot.before : b.standing;
        SPOTS.forEach((spot) => put(pins.current[spot]!, standing & (1 << spot) ? onLane(PIN_SPOTS[spot]!) : null));
        // A ball waits on the approach for the bowler's next throw.
        put(ball.current, canBowl && t >= 0 ? { x: APPROACH - 7, y: LANE_H - 8 } : null);
        return;
      }
      const index = Math.floor(t / FRAME_MS);
      if (replay?.n !== shot.n) {
        const rolled = roll(shot, shot.before, true);
        replay = { n: shot.n, frames: rolled.frames, spots: rolled.pins, fallen: new Set(), landed: false };
        // A lane first seen part way through a roll shows where things are, without replaying what was missed.
        if (t > 4 * FRAME_MS) {
          const missed = rolled.frames[Math.min(rolled.frames.length - 1, index)]!;
          rolled.pins.forEach((spot, i) => missed[i + 1]!.fallen && replay!.fallen.add(spot));
          replay.landed = t >= shot.ms;
        }
      }
      const frame = replay.frames[Math.min(replay.frames.length - 1, index)]!;
      // After the roll the sweep comes down the deck and takes the fallen pins with it.
      const swept = t > shot.ms ? HEAD_PIN_X - 0.4 + ((t - shot.ms) / (SWEEP_MS * 0.7)) * (LANE_END - HEAD_PIN_X + 0.6) : null;
      if (swept !== null && swept < LANE_END + 0.2) paintSweep(g, painted, swept);

      const rolling = frame[0]!;
      put(ball.current, rolling.gone ? null : onLane(rolling), 'rolling');
      SPOTS.forEach((spot) => {
        // The ball is first in a frame, then the pins that stood for this throw.
        const at = replay!.spots.indexOf(spot);
        const pin = at < 0 ? undefined : frame[at + 1];
        const there = pin && !pin.gone && !(pin.fallen && swept !== null && pin.x <= swept);
        put(pins.current[spot]!, there ? onLane(pin) : null, pin?.fallen ? 'down' : 'up');
        if (!pin?.fallen || replay!.fallen.has(spot)) return;
        if (replay!.fallen.size === 0) start('impact', within(pin));
        replay!.fallen.add(spot);
        start('dust', within(pin));
      });
      if (t >= shot.ms && !replay.landed) {
        replay.landed = true;
        if (shot.after === 0) start(shot.fresh ? 'burst' : 'spark', within(DECK_MIDDLE));
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      watcher.disconnect();
    };
  }, [start]);

  const t = now();
  const shot = bowler.shot;
  const rolling = shot !== null && t >= shot.at + RELEASE_MS && t < shot.at + RELEASE_MS + shot.ms;
  return (
    <>
      <canvas ref={canvas} className="bwl__canvas" />
      <span className="bwl__things">
        {SPOTS.map((spot) => (
          <span key={spot} ref={(el) => { pins.current[spot] = el; }} className="bwl__pin" data-state="off">
            <PropSprite name="pin" />
          </span>
        ))}
        <span ref={ball} className="bwl__ball" data-state="off">
          <PropSprite name="ball" color={avatar.color} play={rolling} />
        </span>
        {live.map(({ id, name, at }) => (
          <span
            key={id}
            className={`bwl__fx bwl__fx--${name}`}
            style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}
          >
            <EffectSprite name={name} onDone={() => end(id)} />
          </span>
        ))}
      </span>
    </>
  );
}

/** The kit's palms and lamps along the boardwalk's rail, placed in boardwalk-bowl.css. */
const FIXTURES = ['palm-a', 'lamp-a', 'lamp-b', 'palm-b'];

function Sky() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!;
    const paint = () => {
      const box = el.getBoundingClientRect();
      if (!box.height) return;
      el.width = Math.round((SKY_H * box.width) / box.height);
      el.height = SKY_H;
      paintSky(el.getContext('2d')!, el.width);
    };
    const watcher = new ResizeObserver(paint);
    watcher.observe(el);
    paint();
    return () => watcher.disconnect();
  }, []);
  return <canvas ref={canvas} className="bwl__sky-art" />;
}

function Lane({ player, bowler, view, best, final, now }: { player: Player; bowler: Bowler; view: TvView; best: number; final: boolean; now: () => number }) {
  const t = now();
  const shot = bowler.shot;
  const score = scoreOf(bowler.frames);
  const done = frameDone(bowler.frames[view.frame] ?? [], view.frame === view.frames - 1);
  const settled = t >= bowler.readyAt;
  const open = view.phase === 'bowling' && !done;
  const landed = shot !== null && t >= shot.at + RELEASE_MS + shot.ms;
  const action =
    shot && t < shot.at + 620
      ? 'bowl'
      : shot && landed && !settled
        ? shot.after === 0
          ? 'win'
          : shot.after === shot.before
            ? 'lose'
            : 'idle'
        : view.phase === 'over'
          ? score === best
            ? 'win'
            : 'idle'
          : open
            ? 'ready'
            : 'idle';
  const champion = final && score === best && score > 0;
  const dust = useEffects<{ x: number; y: number }>();
  // The sheet only shows a ball once it has been seen to land.
  const shown = bowler.frames.map((balls, i) => (i === view.frame && shot && !landed ? balls.slice(0, -1) : balls));
  return (
    <li
      className="bwl__row"
      style={{ '--player': player.color } as CSSProperties}
      data-testid="bwl-lane"
      data-score={scoreOf(shown)}
      data-standing={pinsIn(bowler.standing)}
    >
      <span className="bwl__name">{player.name}</span>
      <span className="bwl__lane">
        <LaneView bowler={bowler} avatar={player.avatar} open={open} now={now} />
        <span className="bwl__bowler">
          <AvatarSprite
            key={action === 'bowl' ? `bowl${shot!.n}` : action}
            avatar={player.avatar}
            action={action}
            play
            label={player.name}
            // The ball leaves the hand on the clip's release frame, with a scuff of dust off the boards.
            onEvent={(event, at) => event === 'release' && dust.start('dust', socketPosition(at.footA))}
          />
          {dust.live.map(({ id, name, at }) => (
            <span key={id} className="bwl__scuff" style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}>
              <EffectSprite name={name} onDone={() => dust.end(id)} />
            </span>
          ))}
        </span>
        {champion && (
          <span className="bwl__prize">
            <PropSprite name="trophy" play />
            <EffectSprite name="confetti" className="bwl__confetti" />
          </span>
        )}
        {shot && landed && !settled && (
          <span key={shot.n} className={`bwl__call${shot.after === 0 ? ' bwl__call--big' : ''}`}>
            {callOf(shot)}
          </span>
        )}
      </span>
      <span className="bwl__sheet">
        {Array.from({ length: view.frames }, (_, i) => (
          <span key={i} className={`bwl__box${i === view.frames - 1 ? ' bwl__box--last' : ''}${i === view.frame && view.phase !== 'ready' ? ' bwl__box--now' : ''}`}
            data-testid="bwl-box">
            {marks(shown[i] ?? [])}
          </span>
        ))}
        <span className="bwl__total">{scoreOf(shown)}</span>
      </span>
    </li>
  );
}

function Pins({ standing }: { standing: number }) {
  return (
    <span className="bwl-pad__pins" data-testid="bwl-pins" data-standing={pinsIn(standing)}>
      {[3, 2, 1, 0].map((row) => (
        <span key={row} className="bwl-pad__pin-row">
          {Array.from({ length: row + 1 }, (_, k) => {
            const spot = (row * (row + 1)) / 2 + k;
            return (
              <span key={k} className={`bwl-pad__pin${standing & (1 << spot) ? '' : ' bwl-pad__pin--down'}`}>
                <PropSprite name="pin" />
              </span>
            );
          })}
        </span>
      ))}
    </span>
  );
}

/** A keyboard has no speed to read: an arrow key bowls a firm ball, straight or to one side. */
const KEY_THROWS: Partial<Record<SwipeDir, Throw>> = {
  up: { power: 0.6, aim: 0 },
  left: { power: 0.6, aim: -0.3 },
  right: { power: 0.6, aim: 0.3 },
};

export const boardwalkBowlUi: GameUi<Throw, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const bowling = players.filter((p) => p.id in view.bowlers);
    const best = Math.max(0, ...Object.values(view.bowlers).map((b) => scoreOf(b.frames)));
    // The prize waits for the last ball on every lane to come to rest.
    const final = view.phase === 'over' && Object.values(view.bowlers).every((b) => t >= b.readyAt);
    const headline =
      view.phase === 'ready'
        ? `Bowlers ready… ${secondsLeft(view.until, t)}`
        : view.phase === 'over'
          ? 'Final scores!'
          : `Frame ${view.frame + 1} of ${view.frames}`;
    return (
      <div className="bwl">
        <div className="bwl__sky">
          <Sky />
          {FIXTURES.map((fixture) => (
            <span key={fixture} className={`bwl__fixture bwl__fixture--${fixture}`} />
          ))}
          <p className="bwl__headline">{headline}</p>
          {view.phase === 'bowling' && (
            <p className={`bwl__clock${view.until - t < 10_000 ? ' bwl__clock--late' : ''}`}>{secondsLeft(view.until, t)}</p>
          )}
        </div>
        <ul className="bwl__alley" style={{ '--lanes': bowling.length } as CSSProperties}>
          {bowling.map((p) => (
            <Lane key={p.id} player={p} bowler={view.bowlers[p.id]!} view={view} best={best} final={final} now={now} />
          ))}
        </ul>
      </div>
    );
  },

  Pad({ view, me, send, now }) {
    useTicker();
    const canSwing = useMotionAccess() === 'granted';
    const surface = useRef<HTMLDivElement>(null);
    const path = useRef<Touch[] | null>(null);
    const finger = useRef(-1);
    const motion = useRef<Motion[]>([]);
    const [weak, setWeak] = useState(false);
    // The ball this phone threw that the server has not shown back yet.
    const [sentAfter, setSentAfter] = useState<number | null>(null);

    const bowler = view.bowler;
    const shot = bowler?.shot ?? null;
    const balls = bowler?.frames[view.frame] ?? [];
    const t = now();
    const done = !bowler || frameDone(balls, view.frame === view.frames - 1);
    const rolling = bowler !== null && t < bowler.readyAt;
    const pending = sentAfter !== null && (shot?.n ?? 0) === sentAfter;
    const canBowl = view.phase === 'bowling' && !done && !rolling && !pending;
    const landed = shot !== null && t >= shot.at + RELEASE_MS + shot.ms;

    useEffect(() => {
      if (!canSwing || !canBowl) return;
      const onMotion = (e: DeviceMotionEvent) => {
        const rate = e.rotationRate;
        if (!rate || rate.alpha === null || rate.beta === null || rate.gamma === null) return;
        // Phones report the turn about their x, y and z axes as alpha, beta and gamma.
        motion.current.push({ t: performance.now(), pitch: rate.alpha, roll: rate.beta, yaw: rate.gamma });
        if (motion.current.length > 240) motion.current.splice(0, 120);
      };
      window.addEventListener('devicemotion', onMotion);
      return () => {
        window.removeEventListener('devicemotion', onMotion);
        motion.current = [];
      };
    }, [canSwing, canBowl]);

    // A throw the server never took (it arrived as the frame closed) must not hold the lane shut.
    useEffect(() => {
      if (sentAfter === null) return;
      const id = window.setTimeout(() => setSentAfter(null), 2_000);
      return () => clearTimeout(id);
    }, [sentAfter]);

    const bowl = (thrown: Throw | null) => {
      if (!canBowl) return;
      setWeak(!thrown);
      if (!thrown) return;
      setSentAfter(shot?.n ?? 0);
      navigator.vibrate?.(30);
      send(thrown);
    };
    /** The finger lifted: a flick up the screen is a throw, and so is letting go at the end of a swing. */
    const letGo = () => {
      const stroke = path.current;
      path.current = null;
      if (!stroke) return;
      bowl(readFlick(stroke, surface.current?.clientHeight ?? 0) ?? readSwing(motion.current, performance.now()));
    };

    const frameNo = Math.min(view.frame + 1, view.frames);
    const hint = canSwing ? 'Hold, swing, let go!' : 'Flick up to bowl!';
    const big =
      view.phase === 'ready'
        ? String(secondsLeft(view.until, t))
        : view.phase === 'over'
          ? ORDINALS[view.place - 1]
          : shot && landed && (rolling || done)
            ? callOf(shot)
            : rolling || pending
              ? '…'
              : `${view.score}`;
    const line =
      view.phase === 'ready'
        ? 'Bowlers ready…'
        : view.phase === 'over'
          ? `You bowled ${view.score}`
          : !bowler
            ? 'Watch the lanes'
            : canBowl
              ? weak
                ? canSwing
                  ? 'Swing harder, or flick up!'
                  : 'Flick up, faster!'
                : hint
              : rolling || pending
                ? 'Rolling…'
                : 'Frame bowled. Watch the lanes!';
    return (
      <div
        ref={surface}
        className="bwl-pad"
        // One finger bowls: a second one resting on the pad neither bends the stroke nor holds the throw back.
        onPointerDownCapture={(e) => {
          if (!canBowl || path.current) return;
          path.current = [{ t: e.timeStamp, x: e.clientX, y: e.clientY }];
          finger.current = e.pointerId;
        }}
        onPointerMoveCapture={(e) => {
          if (e.pointerId === finger.current) path.current?.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
        }}
        onPointerUpCapture={(e) => {
          if (e.pointerId !== finger.current) return;
          // The finger can lift somewhere it was never reported moving through.
          path.current?.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
          letGo();
        }}
        onPointerCancelCapture={(e) => {
          if (e.pointerId === finger.current) path.current = null;
        }}
      >
        <GestureSurface
          className={`bwl-pad__surface${canBowl ? ' bwl-pad__surface--open' : ''}`}
          aria-label={canSwing ? 'Hold, swing the phone and let go to bowl, or flick up' : 'Flick up to bowl'}
          disabled={!canBowl}
          data-state={canBowl ? 'open' : 'closed'}
          // A finger's swipe is read as a flick when it lifts; only an arrow key bowls from here.
          onSwipe={(dir) => !path.current && bowl(KEY_THROWS[dir] ?? null)}
        >
          <span className="bwl-pad__frame">
            Frame {frameNo} of {view.frames}
          </span>
          <AvatarSprite
            key={shot && t < shot.at + 620 ? `bowl${shot.n}` : 'rest'}
            className="bwl-pad__me"
            avatar={me.avatar}
            action={shot && t < shot.at + 620 ? 'bowl' : canBowl ? 'ready' : 'idle'}
            play
          />
          <span className="bwl-pad__big" data-testid="bwl-big">{big}</span>
          <span className="bwl-pad__hint">
            {canBowl && <CueSprite name={canSwing ? 'hold' : 'swipeUp'} className="bwl-pad__cue" />}
            {line}
          </span>
          {bowler && <Pins standing={landed || !shot ? bowler.standing : shot.before} />}
          <span className="bwl-pad__score" data-testid="bwl-score">
            {view.score} pins · {ORDINALS[view.place - 1]}
          </span>
        </GestureSurface>
      </div>
    );
  },
};
