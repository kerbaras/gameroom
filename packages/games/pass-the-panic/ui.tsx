import type { CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { Badge, Bomb, Meadow, Repeat } from './art';
import { WRAP_MS, type passThePanic } from './logic';
import './pass-the-panic.css';

type TvView = ReturnType<typeof passThePanic.tvView>;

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

/** The bat's delivery at the top of a round, in ms before the bomb is live: in from the sky, lets go, caught. */
const BAT_IN = 2_400;
const BAT_THERE = 1_800;
const BAT_DROP = 850;
const CAUGHT = 500;

const secondsLeft = (until: number, now: number) => Math.max(1, Math.ceil((until - now) / 1000));

function poseOf(view: TvView, id: string, t: number): Pose {
  if (view.winner === id) return 'win';
  if (view.phase === 'boom' && view.boom === id) return 'boom';
  if (view.out.includes(id)) return 'out';
  if (view.phase === 'ready' && view.holder === id && view.startsAt - t > CAUGHT) return 'brace';
  if (view.holder === id) return view.heat === 2 || view.swell ? 'panic' : 'hold';
  if (view.flight?.to === id) return view.guard ? 'shield' : 'brace';
  if (view.flight?.from === id) return view.flight.bounced ? 'shield' : 'throw';
  return 'idle';
}

const part = (from: number, to: number, at: number) => Math.min(1, Math.max(0, (at - from) / (to - from)));

/** The middle of a seat along the row, 0 to 1. */
const slot = (view: TvView, id: string) => (view.seats.indexOf(id) + 0.5) / view.seats.length;

/** Whether a player looks left: at the player they are throwing to or catching from. */
function looksLeft(view: TvView, id: string): boolean {
  const { flight } = view;
  const other = flight?.from === id ? flight.to : flight?.to === id ? flight.from : null;
  return other !== null && view.seats.includes(other) && view.seats.indexOf(other) < view.seats.indexOf(id);
}

/** Where the bomb is along the row (0 to 1) and how high (0 in a player's hands, 1 at the top of its path), or null when there is none. */
function bombAt(view: TvView, t: number): { x: number; lift: number; path: 'near' | 'far' | 'drop' } | null {
  if (view.flight) {
    const { from, to, startAt, landAt } = view.flight;
    const p = part(startAt, landAt, t);
    const start = slot(view, view.seats.includes(from) ? from : to);
    return { x: start + (slot(view, to) - start) * p, lift: 4 * p * (1 - p), path: landAt - startAt >= WRAP_MS ? 'far' : 'near' };
  }
  if (!view.holder) return null;
  const left = view.phase === 'ready' ? view.startsAt - t : 0;
  return { x: slot(view, view.holder), lift: 1 - part(BAT_DROP, CAUGHT, left) ** 2, path: 'drop' };
}

function call(view: TvView, name: (id: string | null) => string, t: number): string {
  if (view.phase === 'done') return view.winner ? `${name(view.winner)} survives!` : 'Game over';
  if (view.phase === 'boom') return `${name(view.boom)} is out!`;
  if (view.phase === 'ready') return `${name(view.holder)} gets the bomb in ${secondsLeft(view.startsAt, t)}`;
  if (view.flight && view.guard) return `${name(view.flight.to)} raises a shield!`;
  if (view.flight) return view.flight.bounced ? `Deflected! Back to ${name(view.flight.to)}` : `Heads up, ${name(view.flight.to)}!`;
  return `${name(view.holder)} has the bomb!`;
}

export const passThePanicUi: GameUi<never, TvView> = {
  Tv({ view, players, now }) {
    useTicker(33);
    const t = now();
    const byId = new Map(players.map((p) => [p.id, p]));
    const seated = view.seats.map((id) => byId.get(id)).filter((p): p is Player => !!p);
    const name = (id: string | null) => byId.get(id ?? '')?.name ?? 'Someone';
    const bomb = view.phase === 'ready' || view.phase === 'play' ? bombAt(view, t) : null;
    const left = view.startsAt - t;
    /** How far the bat is above its place over the holder, 0 to 1, with the bomb still in its claws on the way in. */
    const away = Math.max(1 - part(BAT_IN, BAT_THERE, left), part(BAT_DROP, 0, left));
    const blastAt = view.phase === 'boom' && view.boom && view.seats.includes(view.boom) ? slot(view, view.boom) : null;

    return (
      <div className="ptp" data-phase={view.phase} data-heat={view.heat} data-swell={view.swell} style={{ '--ptp-n': Math.max(3, view.seats.length) } as CSSProperties}>
        <div className="ptp__sky" aria-hidden />
        <div className="ptp__glow" aria-hidden />
        <Meadow seats={view.seats.length} />
        <p className="ptp__title" aria-hidden>
          Pass the Panic
        </p>
        <p className="ptp__round">Round {view.round}</p>
        <p className="ptp__call" data-testid="ptp-call">
          {call(view, name, t)}
        </p>

        <div className="ptp__row">
          {seated.map((p) => {
            const pose = poseOf(view, p.id, t);
            const standing = !view.out.includes(p.id);
            return (
              <div key={p.id} className="ptp__seat" data-testid="ptp-seat" data-pose={pose} style={{ '--player': p.color } as CSSProperties}>
                <span className="ptp__fig" data-left={looksLeft(view, p.id)}>
                  <AvatarSprite avatar={p.avatar} action={CLIP[pose]} play label={p.name} />
                  {pose === 'shield' && <EffectSprite name={view.flight?.from === p.id ? 'parry' : 'shield'} className="ptp__over" />}
                  {pose === 'panic' && <Repeat name="alert" t={t} every={900} className="ptp__over ptp__over--head" />}
                  {pose === 'boom' && <EffectSprite name="stun" className="ptp__over ptp__over--head" />}
                  {pose === 'win' && <PropSprite name="trophy" play className="ptp__over ptp__over--head" />}
                  {pose === 'win' && <Repeat name="confetti" t={t} every={700} className="ptp__over ptp__over--wide" />}
                </span>
                <span className="ptp__name">
                  {standing && <Badge className="ptp__badge" ready={view.shields[p.id] ?? false} />}
                  <b>{p.name}</b>
                </span>
              </div>
            );
          })}
          {bomb && (
            <div className="ptp__bomb" data-testid="ptp-bomb" data-path={bomb.path} style={{ '--ptp-x': bomb.x, '--ptp-lift': bomb.lift, '--ptp-away': view.phase === 'ready' && left > BAT_DROP ? away : 0 } as CSSProperties}>
              <Bomb heat={view.swell ? 2 : view.heat} t={t} />
            </div>
          )}
          {view.phase === 'ready' && view.holder && (
            <span className="ptp-strip ptp__bat" style={{ '--ptp-x': slot(view, view.holder), '--ptp-away': away } as CSSProperties} aria-hidden />
          )}
          {blastAt !== null && (
            <div className="ptp__blast" style={{ '--ptp-x': blastAt } as CSSProperties}>
              <EffectSprite name="smoke" />
              <EffectSprite name="impact" />
              <EffectSprite name="burst" />
              <span>Boom!</span>
            </div>
          )}
        </div>
      </div>
    );
  },
};
