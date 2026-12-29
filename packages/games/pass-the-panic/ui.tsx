import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameUi, Player } from '../../engine/game-sdk';
import type { Action } from '../../engine/avatar';
import { AvatarSprite } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface } from '../../engine/client/gestures';
import { Badge, Blast, Bomb, Bubble } from './art';
import { WRAP_MS, type passThePanic } from './logic';
import './pass-the-panic.css';

type TvView = ReturnType<typeof passThePanic.tvView>;
type PadView = ReturnType<typeof passThePanic.padView>;
type Input = { act: 'left' | 'right' | 'shield'; at: number };

type Pose = 'idle' | 'hold' | 'panic' | 'throw' | 'brace' | 'shield' | 'boom' | 'out' | 'win';
/** What a player's avatar does on the TV. */
const CLIP: Record<Pose, Action> = {
  idle: 'idle',
  hold: 'carry',
  panic: 'carry',
  throw: 'throw',
  brace: 'ready',
  shield: 'block',
  boom: 'stun',
  out: 'down',
  win: 'win',
};

const secondsLeft = (until: number, now: number) => Math.max(1, Math.ceil((until - now) / 1000));

function poseOf(view: TvView, id: string): Pose {
  if (view.winner === id) return 'win';
  if (view.boom === id) return 'boom';
  if (view.out.includes(id)) return 'out';
  if (view.holder === id) return view.heat === 2 || view.swell ? 'panic' : 'hold';
  if (view.flight?.to === id) return view.guard ? 'shield' : 'brace';
  if (view.flight?.from === id) return 'throw';
  return 'idle';
}

/** Where the bomb is along the row (0 to 1) and how high in its arc (0 to 1), or null when there is none. */
function bombAt(view: TvView, t: number): { x: number; lift: number; far: boolean } | null {
  const slot = (id: string) => (view.seats.indexOf(id) + 0.5) / view.seats.length;
  if (view.flight) {
    const { from, to, startAt, landAt } = view.flight;
    const p = Math.min(1, Math.max(0, (t - startAt) / (landAt - startAt)));
    return { x: slot(from) + (slot(to) - slot(from)) * p, lift: 4 * p * (1 - p), far: landAt - startAt >= WRAP_MS };
  }
  return view.holder ? { x: slot(view.holder), lift: 0, far: false } : null;
}

function call(view: TvView, name: (id: string | null) => string, t: number): string {
  if (view.phase === 'done') return view.winner ? `${name(view.winner)} survives!` : 'Game over';
  if (view.phase === 'boom') return `${name(view.boom)} is out!`;
  if (view.phase === 'ready') return `${name(view.holder)} gets the bomb in ${secondsLeft(view.startsAt, t)}`;
  if (view.flight && view.guard) return `${name(view.flight.to)} raises a shield!`;
  if (view.flight) return view.flight.bounced ? `Deflected! Back to ${name(view.flight.to)}` : `Heads up, ${name(view.flight.to)}!`;
  return `${name(view.holder)} has the bomb!`;
}

export const passThePanicUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(33);
    const t = now();
    const byId = new Map(players.map((p) => [p.id, p]));
    const seated = view.seats.map((id) => byId.get(id)).filter((p): p is Player => !!p);
    const name = (id: string | null) => byId.get(id ?? '')?.name ?? 'Someone';
    const bomb = view.phase === 'ready' || view.phase === 'play' ? bombAt(view, t) : null;
    const blastAt = view.boom ? (view.seats.indexOf(view.boom) + 0.5) / view.seats.length : null;

    return (
      <div className="ptp" data-phase={view.phase} data-heat={view.heat} data-swell={view.swell} style={{ '--ptp-n': Math.max(3, view.seats.length) } as CSSProperties}>
        <div className="ptp__sky" aria-hidden />
        <div className="ptp__glow" aria-hidden />
        <p className="ptp__title" aria-hidden>
          Pass the Panic
        </p>
        <p className="ptp__round">Round {view.round}</p>
        <p className="ptp__call" data-testid="ptp-call">
          {call(view, name, t)}
        </p>

        <div className="ptp__row">
          {seated.map((p) => {
            const pose = poseOf(view, p.id);
            const standing = !view.out.includes(p.id);
            return (
              <div key={p.id} className="ptp__seat" data-testid="ptp-seat" data-pose={pose} style={{ '--player': p.color } as CSSProperties}>
                <span className="ptp__fig">
                  <AvatarSprite avatar={p.avatar} action={CLIP[pose]} play label={p.name} />
                  {pose === 'shield' && <Bubble className="ptp__bubble" />}
                </span>
                <span className="ptp__name">
                  {standing && <Badge className="ptp__badge" ready={view.shields[p.id] ?? false} />}
                  <b>{p.name}</b>
                </span>
              </div>
            );
          })}
          {bomb && (
            <div className="ptp__bomb" data-testid="ptp-bomb" data-far={bomb.far} style={{ '--ptp-x': bomb.x, '--ptp-lift': bomb.lift } as CSSProperties}>
              <Bomb heat={view.swell ? 2 : view.heat} />
            </div>
          )}
          {blastAt !== null && (
            <div className="ptp__blast" style={{ '--ptp-x': blastAt } as CSSProperties}>
              <Blast />
              <span>Boom!</span>
            </div>
          )}
        </div>
        <div className="ptp__ground" aria-hidden />
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker(100);
    const t = now();
    const { role } = view;
    const playing = view.phase === 'play' && role !== 'out';
    const state = view.phase === 'done' ? (view.won ? 'won' : 'over') : view.boom === 'me' ? 'boom' : view.phase !== 'play' ? 'wait' : role;

    // One buzz when the bomb is thrown this way, a longer one when it goes off in these hands.
    const was = useRef(state);
    useEffect(() => {
      if (state !== was.current) {
        if (state === 'incoming' || state === 'holder') navigator.vibrate?.(40);
        if (state === 'boom') navigator.vibrate?.([120, 60, 240]);
      }
      was.current = state;
    }, [state]);

    const act = (what: Input['act']) => {
      if (playing) send({ act: what, at: now() });
    };

    let big: string;
    let hint: string;
    if (view.phase === 'done') {
      big = view.won ? 'You survived!' : 'Game over';
      hint = view.won ? 'Last one standing.' : 'Look at the TV.';
    } else if (view.boom === 'me') {
      big = 'Boom!';
      hint = 'It went off in your hands. You are out.';
    } else if (role === 'out') {
      big = 'Out';
      hint = view.phase === 'boom' ? `${view.boom ?? 'Someone'} blew up too.` : 'Watch the TV and enjoy the panic.';
    } else if (view.phase === 'boom') {
      big = 'Phew!';
      hint = `${view.boom ?? 'Someone'} blew up. ${view.standing} left.`;
    } else if (view.phase === 'ready') {
      big = String(secondsLeft(view.startsAt, t));
      hint = role === 'holder' ? `Round ${view.round}: the bomb starts with you!` : `Round ${view.round}: ${view.with ?? 'someone'} starts with the bomb.`;
    } else if (role === 'holder') {
      big = view.queued ? 'Passing…' : 'Pass it!';
      hint = view.queued ? `Going ${view.queued} as soon as you have it.` : 'Swipe left or right.';
    } else if (role === 'incoming') {
      big = view.shieldUp ? 'Shield up!' : 'Incoming!';
      hint = view.shieldUp ? 'It bounces straight back.' : view.shield ? 'Tap now to deflect it.' : 'Get ready to swipe.';
    } else {
      big = 'Safe';
      hint = `${view.with ?? 'Someone'} has the bomb.`;
    }

    return (
      <GestureSurface
        className="ptp-pad"
        aria-label="Swipe left or right to pass the bomb, tap to deflect it"
        data-state={state}
        data-heat={playing ? view.heat : 0}
        disabled={!playing}
        onSwipe={(dir) => {
          if (dir === 'left' || dir === 'right') act(dir);
        }}
        onTap={() => act('shield')}
      >
        {state === 'boom' ? <Blast className="ptp-pad__art" /> : (state === 'holder' || state === 'incoming') && <Bomb className="ptp-pad__art" heat={view.heat} />}
        <span className="ptp-pad__big" data-testid="ptp-big">
          {big}
        </span>
        <span className="ptp-pad__hint">{hint}</span>
        {role !== 'out' && view.phase !== 'done' && (
          <>
            <span className="ptp-pad__ways">
              <span data-on={view.queued === 'left'}>
                ← <b>{view.left}</b>
              </span>
              <span data-on={view.queued === 'right'}>
                <b>{view.right}</b> →
              </span>
            </span>
            <span className="ptp-pad__shield" data-ready={view.shield}>
              {view.shield ? 'Shield ready: tap when the bomb flies at you' : 'Shield used this round'}
            </span>
          </>
        )}
      </GestureSurface>
    );
  },
};
