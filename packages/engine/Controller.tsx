import { useEffect, useRef, useState, type CSSProperties, type FC } from 'react';
import { useTicker } from './client/clock';
import { GestureSurface, SHAKE_MIN, requestMotion, useMotionAccess, useShake, useTilt, type Press } from './client/gestures';
import { useBlow } from './client/mic';
import { Die } from './client/die';
import { CueSprite } from './client/sprites';
import { AimSurface } from './Aim';
import { DrawSurface } from './Draw';
import { FlingSurface } from './Fling';
import { PickSurface } from './Pick';
import { WriteSurface } from './Write';
import { MAX_BATCH, areasOf, type Control, type ControlInput, type Controls, type SteerAxis, type SwipeDir } from './controls';
import type { PhoneView, Secret } from './game';
import type { GameUi, SceneProps } from './game-sdk';
import './controller.css';

const CUES = { hold: 'hold', tap: 'tap', mash: 'tap', shake: 'shake', blow: 'blow', steer: 'hold', pick: 'swipeUp', peek: 'hold', aim: 'swipeUp', fling: 'swipeUp', write: 'tap', draw: 'tap' } as const;
const SWIPE_CUES = { left: 'swipeLeft', up: 'swipeUp', right: 'swipeRight', down: 'swipeDown' } as const;
const SEND_EVERY_MS = 150;

/** A lean smaller than this is a hand that is not quite still. */
const DEAD_ZONE = 0.12;
/** Leans are sent no more often than this, and only once they have changed by `STEER_STEP`. */
const STEER_GAP_MS = 60;
const STEER_STEP = 0.08;
/** An unchanged lean is said again this often, so the server knows the phone is still there. */
const STEER_REPEAT_MS = 500;

/** One to three by how hard the jolt was. */
const countOf = (force: number) => Math.max(1, Math.min(3, Math.floor(force / SHAKE_MIN)));

/**
 * How many ms after `at` this screen turned to the signal, undefined before it has. A busy phone turns late, and a page
 * opened after `at` has only its own wait to answer for.
 */
function useSignal(at: number | undefined, now: () => number): number | undefined {
  const [shown, setShown] = useState<{ at: number; late: number }>();
  useEffect(() => {
    if (at === undefined) return;
    const from = Math.max(at, now());
    const id = window.setTimeout(() => setShown({ at, late: now() - from }), at - now());
    return () => clearTimeout(id);
  }, [at]);
  return shown && shown.at === at ? shown.late : undefined;
}

interface Props {
  controls: Controls;
  view: PhoneView;
  send: (input: ControlInput) => void;
  now: () => number;
  /** The game's drawing of `view.scene`. */
  Scene?: FC<SceneProps>;
  /** The game's drawing of an option to pick. */
  Option?: FC<{ id: string }>;
  /** The view after an input the server has yet to answer. */
  ahead?: GameUi['ahead'];
}

/** The view with everything this phone has sent in it. What the server has dealt with, or was meant for a phase that is over, is dropped. */
export function lookAhead(view: PhoneView, sent: ControlInput[], ahead: GameUi['ahead']): PhoneView {
  if (!ahead) return view;
  return sent
    .filter(({ turn, at }) => turn === view.turn && at > (view.heard ?? 0))
    .reduce((next, { control, value }) => ahead(next, control, value), view);
}

/**
 * The phone of a game that declares its controls: one touch area for each, sharing the screen, so a single control is
 * the whole phone, and so are a swipe and a tap together. Eyes belong on the TV: the countdown and the result are there,
 * and the phone has words only for what cannot be played without them.
 */
export function Controller({ controls, view: told, send, now, Scene, Option, ahead }: Props) {
  const [sent, setSent] = useState<ControlInput[]>([]);
  const view = lookAhead(told, sent, ahead);
  const { beatMs, signal, timer } = view;
  useTicker(beatMs ? 33 : timer ? 100 : undefined);
  const late = useSignal(signal?.at, now);
  const lastAt = useRef(0);
  const flush = useRef<(() => void) | null>(null);
  const [shown, show] = useState<string>();
  // The phase this phone last chose in with a pick.
  const [pickedIn, setPickedIn] = useState<number>();
  const [pressed, setPressed] = useState<SceneProps['press']>();
  const t = now();
  const waiting = t < view.startsAt;
  const finished = t >= view.finishAt;
  const missed = !!signal && t > signal.until;
  const over = finished || !!view.done || missed;
  const go = late !== undefined && !over;
  const buzz = !!view.buzz && !over;
  useEffect(() => {
    if (buzz) navigator.vibrate?.([40, 60, 40]);
  }, [buzz]);
  const beats = beatMs ? (t - view.startsAt) / beatMs : null;
  const beat = beats === null ? null : Math.floor(beats);
  // A phone whose clock is a moment behind the server's hears of a round just before its first beat: that beat ticks once, not twice.
  const tickedAt = useRef(-Infinity);
  useEffect(() => {
    if (!beatMs || over || performance.now() - tickedAt.current < beatMs / 2) return;
    tickedAt.current = performance.now();
    navigator.vibrate?.(12);
  }, [beat]);
  const sendAs = (name: string, looking?: true) => (value: ControlInput['value'], madeAt = performance.now()) => {
    if (controls[name]!.kind !== 'write' && !looking) flush.current?.();
    // The server's clock, as this phone knows it, says when each input was made, not when a busy phone got to it; no two share a time.
    // To a player the signal comes when this screen shows it: an answer is timed from there, and anything sooner is too soon.
    const made = now() - Math.max(0, performance.now() - madeAt);
    const at = !signal ? made : go ? made - late : Math.min(made, signal.at - 1);
    lastAt.current = Math.max(Math.round(at), lastAt.current + 1);
    if (controls[name]!.kind === 'tap') setPressed({ control: name, at: lastAt.current });
    const input: ControlInput = { control: name, value, at: lastAt.current, turn: view.turn, shown: looking };
    if (controls[name]!.kind === 'pick' && !looking) setPickedIn(view.turn);
    if (ahead && !looking) setSent((all) => [...all.filter(({ turn, at }) => turn === view.turn && at > (told.heard ?? 0)), input]);
    send(input);
  };
  const all = Object.entries(controls).filter(([name]) => view.use?.includes(name) ?? true);
  // A stroke and a touch cannot be mistaken for each other, so they need no area of their own.
  const touch = all.some(([, { kind }]) => kind === 'swipe') ? all.find((entry): entry is [string, Extract<Control, { kind: 'tap' }>] => entry[1].kind === 'tap') : undefined;
  const taps = all.filter((entry) => entry !== touch && entry[1].kind === 'tap').map(([name]) => name);
  // The keys that reach a tap whichever control has focus: two side by side are the left and right arrows, and one beside
  // a control that steers across is up or space.
  const keys: Record<string, string> =
    taps.length === 2 ? { ArrowLeft: taps[0]!, ArrowRight: taps[1]! }
    : taps.length && all.some(([, control]) => control.kind === 'steer' && control.axis === 'x') ? { ArrowUp: taps[0]!, ' ': taps[0]! }
    : {};
  const writes = Object.values(controls).some(({ kind }) => kind === 'write');
  const playing = !waiting && !finished;
  const big = playing ? view.big : undefined;
  // A game whose picture needs no words gives it the whole phone.
  const pictureOnly = !!Scene && !!view.scene && !signal && !view.hand && view.big === undefined && !view.note && !timer;
  // Two areas with nothing but a cue on each could be told apart only by trying them.
  const labelled = areasOf(all.map(([, control]) => control)) > 1;
  return (
    <div className={`controller${all.length ? '' : ' controller--idle'}${view.hand ? ' controller--hand' : ''}${all.some(([, { kind }]) => kind === 'write') ? ' controller--write' : ''}${all.some(([, { kind }]) => kind === 'draw') ? ' controller--draw' : ''}${all.some(([, control]) => control.kind === 'pick' && control.pictures) ? ' controller--pictures' : ''}${Scene && view.scene ? ' controller--scene' : ''}${signal && !over ? (go ? ' controller--go' : ' controller--wait') : ''}`}>
      <div className="controller__status" hidden={pictureOnly}>
        {view.hand && (
          <p className="controller__hand" data-testid="controller-hand" aria-label="Your dice">
            {view.hand.map(({ face, lit }, i) => (
              <Die key={i} value={face} hit={lit} />
            ))}
          </p>
        )}
        {big !== undefined && (
          <p className="controller__big" data-testid="controller-big" style={{ '--chars': String(big).length } as CSSProperties}>
            {big}
            {view.die && <Die value={view.die} />}
          </p>
        )}
        {/* Read out where the player's focus is elsewhere: a text that comes back leaves it in the field. */}
        <p className="controller__note" role={signal || writes ? 'status' : undefined}>{playing && (missed ? signal.missed : go ? signal!.note : view.note)}</p>
        {timer && playing && <Bar fill={Math.min(1, Math.max(0, (timer.until - t) / (timer.until - timer.from)))} thin />}
      </div>
      {Scene && !!view.scene && (
        <div className="controller__scene" data-testid="controller-scene">
          <Scene scene={view.scene} now={now} press={pressed} />
        </div>
      )}
      <div
        className="controller__controls"
        onKeyDownCapture={(e) => {
          const name = keys[e.key];
          if (!name || over) return;
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) sendAs(name)(true);
        }}
        // Letting go of space would otherwise centre the steering.
        onKeyUpCapture={(e) => {
          if (e.key in keys) e.stopPropagation();
        }}
      >
        {all.filter((entry) => entry !== touch).map(([name, control]) => control.kind === 'pick' ? (
          <PickSurface
            key={name}
            label={control.label}
            options={view.options ?? []}
            chosen={view.chosen}
            shown={shown}
            onShow={(id) => {
              show(id);
              if (control.share && !over) sendAs(name, true)(id);
            }}
            turn={view.turn}
            again={pickedIn !== undefined && view.turn === pickedIn + 1}
            disabled={over}
            send={sendAs(name)}
            Picture={control.pictures ? Option : undefined}
          />
        ) : control.kind === 'aim' ? (
          <AimSurface key={name} label={control.label} from={view.aim} disabled={over} send={sendAs(name)} />
        ) : control.kind === 'fling' ? (
          <FlingSurface key={name} label={control.label} flick={control.flick} heard={view.made[name] ?? 0} disabled={over || waiting} send={sendAs(name)} />
        ) : control.kind === 'write' ? (
          <WriteSurface key={name} label={control.label} max={control.max} share={control.share} back={view.back} turn={view.turn} disabled={over} alone={all.length === 1} flush={flush} send={sendAs(name)} />
        ) : control.kind === 'draw' ? (
          <DrawSurface key={name} label={control.label} drawing={view.drawing ?? []} disabled={over} send={sendAs(name)} />
        ) : (
          <Surface
            key={name}
            control={control}
            stuck={view.held.includes(name)}
            made={view.made[name] ?? 0}
            fill={view.fill}
            into={beats === null ? undefined : beats - Math.floor(beats)}
            waiting={waiting}
            startsIn={view.startsAt - t}
            disabled={over && control.kind !== 'peek'}
            secret={view.secret}
            labelled={labelled}
            send={sendAs(name)}
            touch={touch && control.kind === 'swipe' ? { label: touch[1].label, careful: touch[1].careful, send: () => sendAs(touch[0])(true) } : undefined}
          />
        ))}
      </div>
    </div>
  );
}

function Surface({ control, stuck, made, fill, into, waiting, startsIn, disabled: over, secret, labelled, send, touch }: {
  control: Control;
  stuck: boolean;
  made: number;
  fill?: number;
  /** How far into the beat it is, 0 to 1, for a control tapped to one. */
  into?: number;
  waiting: boolean;
  /** Ms until the round starts; negative after that. */
  startsIn: number;
  disabled: boolean;
  /** What a peek shows. */
  secret?: Secret;
  /** The phone has another area: each says in words what it is for. Alone, the cue says it. */
  labelled: boolean;
  send: (value: ControlInput['value'], madeAt?: number) => void;
  /** The tap that shares this area with a swipe. */
  touch?: { label: string; careful?: boolean; send: () => void };
}) {
  const { kind } = control;
  const effort = kind === 'mash' || kind === 'shake' || kind === 'blow';
  // Effort made before the start would not count, but the microphone is asked for during the countdown.
  const disabled = over || (effort && waiting && kind !== 'blow');
  const [down, setDown] = useState(false);
  const [total, add] = useEffort(effort ? MAX_BATCH[kind] : 0, made, send);
  const full = (kind === 'shake' && control.shows?.full) || Infinity;
  const make = (count: number) => {
    // A long buzz when the bar fills up, a tick otherwise.
    navigator.vibrate?.(Math.floor((total + count) / full) > Math.floor(total / full) ? 120 : 8);
    add(count);
  };
  const orShake = kind === 'mash' && !!control.orShake;
  useShake((force) => make(orShake ? 1 : countOf(force)), (kind === 'shake' || orShake) && !disabled);
  // Breath comes a fraction at a time; only whole units are sent.
  const breath = useRef(0);
  const [strength, setStrength] = useState(0);
  const { access, start } = useBlow((heard, ms) => {
    setStrength(heard);
    if (kind !== 'blow' || waiting) return;
    breath.current += (heard * control.full * ms) / 1000;
    const whole = Math.floor(breath.current);
    breath.current -= whole;
    if (whole) add(whole);
  }, kind === 'blow' && !over);
  const hears = access === 'on';
  const motion = useMotionAccess();
  const canShake = motion === 'granted';
  // A reloaded iPhone that will not say again whether it may feel motion has to be touched first: the touch asks.
  const touchFirst = motion === 'unknown' && (kind === 'shake' || orShake);
  // Asked as a finger lifts, tap or swipe: a hold that the page ended by itself is no touch to ask from.
  useEffect(() => {
    if (!touchFirst) return;
    const ask = () => void requestMotion();
    window.addEventListener('pointerup', ask);
    return () => window.removeEventListener('pointerup', ask);
  }, [touchFirst]);
  // A phone that reloaded during a hold has no finger on it yet, and the lift it missed will never come.
  useEffect(() => {
    if (stuck && kind === 'hold') send(false);
  }, []);
  const steering = useSteer(kind === 'steer' ? control.axis : null, disabled, send, kind === 'steer' && control.thumbOnly);
  const lastHold = useRef(false);
  const chargeFrom = useRef(0);
  const press = (on: boolean, at: number) => {
    setDown(on);
    if (effort) {
      if (on && !waiting) make(kind === 'blow' ? control.perTap : 1);
      return;
    }
    if (on) navigator.vibrate?.(12);
    if ((kind === 'tap' || kind === 'peek') && on) send(true, at);
    // Every finger on the surface presses it; the control changes once.
    if (kind === 'hold' && on !== lastHold.current) {
      lastHold.current = on;
      // A finger that is down before the start charges from the start.
      if (on) chargeFrom.current = performance.now() + Math.max(0, startsIn);
      send(on, at);
    }
  };
  const charging = kind === 'hold' ? control.charge : undefined;
  const heldMs = down ? performance.now() - chargeFrom.current : 0;
  const on = down && !disabled && !(charging && heldMs >= charging.mostMs);
  const charge = charging && on ? Math.min(1, Math.max(0, heldMs) / charging.fullMs) : 0;
  useEffect(() => {
    if (charge === 1) navigator.vibrate?.(60);
  }, [charge === 1]);
  const bySwipe = kind === 'shake' && !canShake;
  const byTap = kind === 'blow' && !hears;
  /** What to do on this phone, by what it can feel and hear. */
  const how = byTap ? control.tap : bySwipe ? control.swipe : kind === 'steer' && !steering.leaning ? control.touch : control.label;
  // The cue alone would hide that a peek has a secret, which way of a swipe does what, and which half of the phone steers where.
  const wordy = kind === 'peek' || (kind === 'swipe' && control.ways.length > 1) || (kind === 'steer' && !steering.leaning);
  // The microphone is asked for in words: no cue says it.
  const text = kind === 'blow' && access === 'asking' ? 'Allow the microphone…'
    : kind === 'blow' && waiting && access === 'off' ? 'Tap to turn on your microphone'
    : kind === 'mash' || (!labelled && !wordy) ? null
    // Eyes are on the TV once a steer moves something: there is nothing to read then.
    : kind === 'steer' && !waiting ? null
    : on && kind === 'hold' ? control.held
    : how;
  const open = kind === 'peek' && down ? secret : undefined;
  return (
    <GestureSurface
      className={`controller__control${on ? ' controller__control--on' : ''}`}
      data-testid="gesture"
      data-state={kind === 'steer' ? steering.way : on ? 'on' : 'off'}
      aria-label={touch ? `${how}. ${touch.label}` : how}
      disabled={disabled}
      onPress={(thumb) => {
        press(true, thumb.at);
        steering.hold(thumb, thumb.at);
      }}
      // The thumb left behind has been down a while; it steers from when the other lifted.
      onHandover={(thumb, at) => steering.hold(thumb, at)}
      onSlide={kind === 'steer' ? steering.slide : undefined}
      onRelease={(at) => {
        press(false, at);
        steering.hold(null, at);
      }}
      // A phone only asks for the microphone, and only lets sound start, as a finger lifts.
      onTap={kind === 'blow' ? start : touch?.send}
      carefulTap={touch?.careful}
      onSwipe={(dir) => (kind === 'swipe' ? send(dir) : steering.key(dir))}
      onArrowUp={steering.keyUp}
      onStroke={() => kind === 'shake' && make(1)}
    >
      {kind === 'shake' && control.shows && !waiting && <Refill full={control.shows.full} total={total} />}
      {fill !== undefined && !waiting && <Bar fill={fill} />}
      {charging && !over && <Bar fill={charge} />}
      {open && (
        <span className="controller__secret" data-testid="controller-secret" role="status">
          {open.over}
          <b>{open.word}</b>
          {open.under}
        </span>
      )}
      {!over && !open && (
        <span className="controller__cues">
          {into !== undefined && <i className="controller__ring" data-testid="controller-ring" data-into={into.toFixed(3)} style={{ scale: 1 - into * 0.35 }} />}
          {kind === 'swipe' ? control.ways.map((way) => <CueSprite key={way} name={SWIPE_CUES[way]} className="controller__cue" />) : <CueSprite name={touchFirst ? 'tap' : bySwipe ? 'swipeUp' : byTap ? 'tap' : kind === 'steer' && steering.leaning ? (control.axis === 'y' ? 'tiltY' : 'tilt') : CUES[kind]} className="controller__cue" />}
          {touch && <CueSprite name="tap" className="controller__cue" />}
          {(touchFirst || (orShake && canShake)) && <CueSprite name="shake" className="controller__cue" />}
          {kind === 'steer' && <Stick axis={control.axis} steer={steering.steer} way={steering.way} leaning={steering.leaning} />}
        </span>
      )}
      {!over && !open && text && <span>{text}</span>}
      {!over && touch && labelled && <span>{touch.label}</span>}
      {!over && hears && <Bar fill={strength} thin />}
    </GestureSurface>
  );
}

/**
 * Turns leaning the phone, or a finger on one half of the surface, into a steer from -1 to 1. A finger wins over the lean.
 * With no `axis` it does nothing.
 */
function useSteer(axis: SteerAxis | null, off: boolean, send: (steer: number, madeAt?: number) => void, thumbOnly = false) {
  const canTilt = useMotionAccess() === 'granted' && !thumbOnly;
  // A phone can allow motion and still never report any: it leans once a reading arrives.
  const [leaning, setLeaning] = useState(false);
  const [shown, show] = useState(0);
  const lean = useRef(0);
  const finger = useRef<number | null>(null);
  const held = useRef(false);
  const sent = useRef({ steer: 0, at: 0 });
  const latest = useRef({ send, off });
  latest.current = { send, off };
  const say = (force = false, at?: number) => {
    if (!axis || latest.current.off) return;
    const steer = finger.current ?? lean.current;
    show(steer);
    const since = Date.now() - sent.current.at;
    const turned = Math.abs(steer - sent.current.steer);
    // Coming back to centre and a finger landing or lifting go out at once; a slow lean is thinned out.
    const due = force || (turned > 0 && steer === 0) || (turned >= STEER_STEP && since >= STEER_GAP_MS) || since >= STEER_REPEAT_MS;
    if (!due) return;
    sent.current = { steer, at: Date.now() };
    latest.current.send(steer, at);
  };
  useTilt((tilt) => {
    if (!axis) return;
    setLeaning(true);
    const by = tilt[axis];
    lean.current = Math.abs(by) < DEAD_ZONE ? 0 : Math.round(((by - Math.sign(by) * DEAD_ZONE) / (1 - DEAD_ZONE)) * 50) / 50;
    say();
  }, !!axis && canTilt);
  useEffect(() => {
    if (!axis) return;
    // Also the first word after a reload: the server may still hold a lean from before it.
    say(true);
    const id = setInterval(say, STEER_REPEAT_MS / 2);
    return () => clearInterval(id);
  }, [axis]);
  const point = (steer: number | null, at?: number) => {
    finger.current = steer;
    say(true, at);
  };
  const sideOf = (thumb: Press) => (axis === 'y' ? (thumb.y < 0.5 ? 1 : -1) : thumb.x < 0.5 ? -1 : 1);
  const wayOf = (dir: SwipeDir) => {
    const keys: Partial<Record<SwipeDir, number>> = axis === 'y' ? { up: 1, down: -1 } : { left: -1, right: 1 };
    return keys[dir] ?? null;
  };
  const steer = off ? 0 : shown;
  const way = steer === 0 ? 'centre' : axis === 'y' ? (steer > 0 ? 'up' : 'down') : steer > 0 ? 'right' : 'left';
  return {
    leaning,
    steer,
    way,
    hold(thumb: Press | null, at: number) {
      held.current = !!thumb;
      point(thumb && sideOf(thumb), at);
    },
    /** The thumb that holds moved: it steers to the half it is over now, which is news only as it crosses. */
    slide(thumb: Press) {
      if (sideOf(thumb) !== finger.current) point(sideOf(thumb));
    },
    /**
     * An arrow key walks for as long as it is down. A lean has no release to copy, so there it steers until one across
     * the axis centres it. A thumb that slides while it holds is no key: it steers by the half it is over.
     */
    key(dir: SwipeDir) {
      if (!held.current) point(wayOf(dir));
    },
    keyUp(dir: SwipeDir, at: number) {
      const way = wayOf(dir);
      if (thumbOnly && !held.current && way !== null && way === finger.current) point(null, at);
    },
  };
}

/** The way the phone is steering: an arrow at each end, and a bubble that follows the lean or the finger. */
function Stick({ axis, steer, way, leaning }: { axis: SteerAxis; steer: number; way: string; leaning: boolean }) {
  const [least, most] = axis === 'y' ? ['down', 'up'] : ['left', 'right'];
  return (
    <span className={`controller__stick controller__stick--${axis}`} data-testid="controller-stick" data-by={leaning ? 'tilt' : 'touch'} aria-hidden="true">
      <span className={`controller__end${way === least ? ' controller__end--on' : ''}`}>{axis === 'y' ? '▼' : '◀'}</span>
      <span className="controller__track">
        <span className="controller__bubble" style={{ [axis === 'y' ? 'bottom' : 'left']: `${50 + steer * 42}%` }} />
      </span>
      <span className={`controller__end${way === most ? ' controller__end--on' : ''}`}>{axis === 'y' ? '▲' : '▶'}</span>
    </span>
  );
}

function Bar({ fill, thin }: { fill: number; thin?: boolean }) {
  return (
    <span className={`controller__bar${thin ? ' controller__bar--thin' : ''}`} data-testid={thin ? 'controller-level' : 'controller-fill'}>
      <span className="controller__fill" style={{ width: `${fill * 100}%` }} />
    </span>
  );
}

function Refill({ full, total }: { full: number; total: number }) {
  const filled = Math.floor(total / full);
  const percent = ((total % full) / full) * 100;
  return (
    <span className="controller__bar" data-testid="controller-bar" data-filled={filled} data-percent={Math.round(percent)}>
      {/* Keyed so it starts over from empty instead of sliding back. */}
      <span key={filled} className="controller__fill" style={{ width: `${percent}%` }} />
    </span>
  );
}

/** Counts what the phone makes ahead of the server's `made`, and sends what is new in batches of up to `max`. */
function useEffort(max: number, made: number, send: (batch: number) => void): [total: number, add: (count: number) => void] {
  const pending = useRef(0);
  const [total, setTotal] = useState(made);
  useEffect(() => setTotal((n) => Math.max(n, made)), [made]);
  // `send` changes with every view; the timer must not restart with it.
  const latest = useRef(send);
  latest.current = send;
  useEffect(() => {
    const id = setInterval(() => {
      const batch = Math.min(pending.current, max);
      if (!batch) return;
      pending.current -= batch;
      latest.current(batch);
    }, SEND_EVERY_MS);
    return () => clearInterval(id);
  }, [max]);
  const add = (count: number) => {
    pending.current += count;
    setTotal((n) => n + count);
  };
  return [total, add];
}
