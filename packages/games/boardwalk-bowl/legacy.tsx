// TEMPORARY: the Canvas 2D and HTML drawing from before the PixiJS stage, word for word but for its two imports and
// `data-renderer="legacy"`, shown only for `?stage=legacy`. Delete it with legacy-art.ts and legacy.css after the TV verdict.
import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import type { Avatar } from '@tapup/engine/avatar';
import { AvatarSprite, socketPosition } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import { APPROACH, LANE_H, SKY_H, laneMap, paintLane, paintSky, paintSweep } from './legacy-art';
import { RELEASE_MS, SWEEP_MS, frameDone, scoreOf, type Bowler, type Shot, type boardwalkBowl } from './logic';
import { FRAME_MS, HEAD_PIN_X, LANE_END, PIN_COUNT, PIN_SPOTS, bumperY, pinsIn, roll, type Body, type Spot, type Throw } from './physics';
import { RACKS, setupOf } from './racks';
import './legacy.css';

type TvView = ReturnType<typeof boardwalkBowl.tvView>;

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

/** The game is final once it is over and the last ball on every lane has come to rest. */
export const isFinal = (view: TvView, t: number) => view.phase === 'over' && Object.values(view.bowlers).every((b) => t >= b.readyAt);

/** The line over the lanes. */
export function headlineOf(view: TvView, t: number): string {
  if (view.phase === 'ready') return `Bowlers ready… ${secondsLeft(view.until, t)}`;
  return isFinal(view, t) ? 'Final scores!' : `Frame ${view.frame + 1} of ${view.frames}`;
}

/** What a bowler's character is doing at `t`; `best` is the highest score on any lane. */
export function actionOf(view: TvView, bowler: Bowler, best: number, t: number): 'bowl' | 'win' | 'lose' | 'ready' | 'idle' {
  const { shot } = bowler;
  const done = frameDone(bowler.frames[view.frame] ?? [], view.frame === view.frames - 1);
  const landed = shot !== null && t >= shot.at + RELEASE_MS + shot.ms;
  if (shot && t < shot.at + BOWL_MS) return 'bowl';
  if (shot && landed && t < bowler.readyAt) return shot.after === 0 ? 'win' : shot.after === shot.before ? 'lose' : 'idle';
  if (isFinal(view, t)) return best > 0 && scoreOf(bowler.frames) === best ? 'win' : 'idle';
  // A bowler whose ball is on its way watches it go.
  return view.phase === 'bowling' && !done && t >= bowler.readyAt ? 'ready' : 'idle';
}

/** How long the character's throw plays for. */
const BOWL_MS = 620;
/** How long a bumper stays lit once a ball has hit it. */
const LIT_MS = 260;
const SPOTS = Array.from({ length: PIN_COUNT }, (_, spot) => spot);
/** The middle of the pin deck, in lane widths, where a strike goes off. */
const DECK_MIDDLE: Spot = { x: (HEAD_PIN_X + LANE_END) / 2, y: 0 };

/**
 * One lane: the boards on a canvas, and over them the kit's pins and ball, moved through the bowler's latest throw as
 * it is replayed. Pins that go over kick up dust, the first hit lands with an impact and a cleared deck bursts.
 */
function LaneView({ bowler, avatar, open, view, now }: { bowler: Bowler; avatar: Avatar; open: boolean; view: TvView; now: () => number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ball = useRef<HTMLSpanElement>(null);
  const pins = useRef<Array<HTMLSpanElement | null>>([]);
  const bumpers = useRef<Array<HTMLSpanElement | null>>([]);
  const { live, start, end } = useEffects<Spot>();
  const latest = useRef({ bowler, open, view, now });
  latest.current = { bowler, open, view, now };

  useEffect(() => {
    const el = canvas.current!;
    const g = el.getContext('2d')!;
    const lane = document.createElement('canvas');
    let painted = 0;
    let paintedFrame = -1;
    let replay: { n: number; frames: Body[][]; spots: number[]; fallen: Set<number>; bumps: Array<{ bumper: number; ms: number }>; bumped: number; landed: boolean } | null = null;
    let raf = 0;

    const resize = () => {
      const box = el.getBoundingClientRect();
      const width = box.height > 0 ? Math.max(160, Math.round((LANE_H * box.width) / box.height)) : 0;
      if (!width || width === painted) return;
      el.width = lane.width = painted = width;
      el.height = lane.height = LANE_H;
      paintedFrame = -1;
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
      const { bowler: b, open: canBowl, view: v, now: clock } = latest.current;
      const setup = setupOf(v.lane, v.frame);
      const rack = setup.rack ?? PIN_SPOTS;
      if (paintedFrame !== v.frame) paintLane(lane.getContext('2d')!, painted, v.lane, setup);
      paintedFrame = v.frame;
      const map = laneMap(painted);
      const onLane = ({ x, y }: Spot): Spot => ({ x: map.x(x), y: map.y(y) });
      /** A lane position as fractions of the lane's box, to start an effect at. */
      const within = (at: Spot): Spot => ({ x: map.x(at.x) / painted, y: map.y(at.y) / LANE_H });
      const shot = b.shot;
      const t = shot ? clock() - shot.at - RELEASE_MS : Infinity;
      g.drawImage(lane, 0, 0);
      setup.bumpers?.forEach((bumper, i) => {
        const hit = replay?.n === shot?.n && replay?.bumps.some((bump) => bump.bumper === i && t >= bump.ms && t < bump.ms + LIT_MS);
        put(bumpers.current[i]!, onLane({ x: bumper.x, y: bumperY(bumper, clock() - v.startsAt) }), hit ? 'lit' : 'up');
      });
      if (!shot || t < 0 || t >= shot.ms + SWEEP_MS) {
        // Between balls: the pins as they stand, or as they stood while the bowler runs up.
        const standing = shot && t < 0 ? shot.before : b.standing;
        SPOTS.forEach((spot) => put(pins.current[spot]!, standing & (1 << spot) ? onLane(rack[spot]!) : null));
        // A ball waits on the approach for the bowler's next throw.
        put(ball.current, canBowl && t >= 0 ? { x: APPROACH - 7, y: LANE_H - 8 } : null);
        return;
      }
      const index = Math.floor(t / FRAME_MS);
      if (replay?.n !== shot.n) {
        const rolled = roll(shot, shot.before, true, { ...setup, from: shot.at - v.startsAt + RELEASE_MS });
        replay = { n: shot.n, frames: rolled.frames, spots: rolled.pins, fallen: new Set(), bumps: rolled.bumps, bumped: 0, landed: false };
        // A lane first seen part way through a roll shows where things are, without replaying what was missed.
        if (t > 4 * FRAME_MS) {
          const missed = rolled.frames[Math.min(rolled.frames.length - 1, index)]!;
          rolled.pins.forEach((spot, i) => missed[i + 1]!.fallen && replay!.fallen.add(spot));
          replay.bumped = rolled.bumps.filter(({ ms }) => t >= ms).length;
          replay.landed = t >= shot.ms;
        }
      }
      const frame = replay.frames[Math.min(replay.frames.length - 1, index)]!;
      // After the roll the sweep comes down the deck and takes the fallen pins with it.
      const swept = t > shot.ms ? HEAD_PIN_X - 0.4 + ((t - shot.ms) / (SWEEP_MS * 0.7)) * (LANE_END - HEAD_PIN_X + 0.6) : null;
      if (swept !== null && swept < LANE_END + 0.2) paintSweep(g, painted, swept);

      const rolling = frame[0]!;
      for (let bump = replay.bumps[replay.bumped]; bump && t >= bump.ms; bump = replay.bumps[++replay.bumped]) start('impact', within(rolling));
      // A ball too slow to reach the pit is swept off the deck with the fallen pins.
      const cleared = (body: Body) => swept !== null && body.x <= swept;
      const sweeping = swept !== null && swept < LANE_END + 0.2;
      put(ball.current, rolling.gone || cleared(rolling) ? null : onLane(rolling), 'rolling');
      SPOTS.forEach((spot) => {
        // The ball is first in a frame, then the pins that stood for this throw.
        const at = replay!.spots.indexOf(spot);
        const pin = at < 0 ? undefined : frame[at + 1];
        const there = pin && !pin.gone && !(pin.fallen && cleared(pin));
        // The pins left standing are lifted clear while the sweep goes under them.
        put(pins.current[spot]!, there ? onLane(pin) : null, pin?.fallen ? 'down' : sweeping ? 'lifted' : 'up');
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
        {setupOf(view.lane, view.frame).bumpers?.map((_, i) => (
          <span key={i} ref={(el) => { bumpers.current[i] = el; }} className="bwl__bumper" data-testid="bwl-bumper" data-state="off" />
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

function Sky({ look }: { look: TvView['lane'] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!;
    const paint = () => {
      const box = el.getBoundingClientRect();
      if (!box.height) return;
      el.width = Math.round((SKY_H * box.width) / box.height);
      el.height = SKY_H;
      paintSky(el.getContext('2d')!, el.width, look);
    };
    const watcher = new ResizeObserver(paint);
    watcher.observe(el);
    paint();
    return () => watcher.disconnect();
  }, [look]);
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
  const action = actionOf(view, bowler, best, t);
  const champion = final && best > 0 && score === best;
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
      <span className="bwl__name" style={{ '--letters': [...player.name].length } as CSSProperties}>{player.name}</span>
      <span className="bwl__lane">
        <LaneView bowler={bowler} avatar={player.avatar} open={open} view={view} now={now} />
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

export const boardwalkBowlUi: GameUi<TvView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const bowling = players.filter((p) => p.id in view.bowlers);
    const best = Math.max(0, ...Object.values(view.bowlers).map((b) => scoreOf(b.frames)));
    // The prize waits for the last ball on every lane to come to rest.
    const final = isFinal(view, t);
    return (
      <div className={`bwl${view.lane ? ` bwl--${view.lane}` : ''}`} data-testid="bwl" data-renderer="legacy">
        <div className="bwl__sky">
          <Sky look={view.lane} />
          {FIXTURES.map((fixture) => (
            <span key={fixture} className={`bwl__fixture bwl__fixture--${fixture}`} />
          ))}
          <p className="bwl__headline">
            {headlineOf(view, t)}
            {view.lane === 'racks' && view.phase !== 'over' && <small className="bwl__rack">{RACKS[view.frame]!.name}</small>}
          </p>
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
};
