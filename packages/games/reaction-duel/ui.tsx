import { useEffect, useState } from 'react';
import type { GameUi, Player } from '../../engine/game-sdk';
import { AvatarSprite, socketPosition, type Attachment } from '../../engine/client/avatar';
import { CueSprite, EffectSprite, PropSprite, useEffects } from '../../engine/client/sprites';
import { useTicker } from '../../engine/client/clock';
import { WINDOW_MS, type reactionDuel, type Result } from './logic';
import { GestureSurface, type Press } from '../../engine/client/gestures';
import './reaction-duel.css';

type Input = Parameters<typeof reactionDuel.onInput>[3];
type TvView = ReturnType<typeof reactionDuel.tvView>;
type PadView = ReturnType<typeof reactionDuel.padView>;

const RESEND_MS = 1_000;
/** How long the runners take to cover their distance on the reveal; the CSS transition lasts as long. */
const RUN_MS = 900;
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

/**
 * When this screen turned green, on the `performance.now()` clock; null while it is red.
 * The view carries the moment ahead of time, so a slow link does not delay the light.
 * A screen that opens after that moment (a reload) counts from when green began, not from now.
 */
function useGreenAt(round: number, goAt: number, now: () => number): number | null {
  const [green, setGreen] = useState<{ round: number; at: number } | null>(null);
  useEffect(() => {
    const late = Math.max(0, now() - goAt);
    const id = window.setTimeout(() => setGreen({ round, at: performance.now() - late }), Math.max(0, goAt - now()));
    return () => clearTimeout(id);
  }, [round, goAt, now]);
  return green?.round === round ? green.at : null;
}

/** The round whose reveal run has finished: the runners stop running and take their bows. */
function useArrived(round: number, reveal: boolean): boolean {
  const [arrived, setArrived] = useState(0);
  useEffect(() => {
    if (!reveal) return;
    const id = window.setTimeout(() => setArrived(round), RUN_MS);
    return () => clearTimeout(id);
  }, [round, reveal]);
  return reveal && arrived === round;
}

/** The round's winner lifts the cup. */
const CUP: Attachment[] = [{ prop: 'trophy', socket: 'crown' }];

type Run = 'ready' | 'stun' | 'sleep' | 'runRight' | 'win' | 'idle';

/**
 * A player on the track or on their own phone, with the kit's effects on them: an alert when the light turns green,
 * dust under their feet as they run, stars when they jumped the light, Zs when they never tapped and confetti for
 * the winner.
 */
function Runner({ player, action, alert }: { player: Player; action: Run; alert: boolean }) {
  const dust = useEffects<{ x: number; y: number }>();
  return (
    <>
      <AvatarSprite
        className="rd__avatar"
        avatar={player.avatar}
        action={action}
        play
        attach={action === 'win' ? CUP : undefined}
        label={player.name}
        onEvent={(event, at) => {
          if (event === 'stepL' || event === 'stepR') dust.start('dust', socketPosition(event === 'stepL' ? at.footB : at.footA));
        }}
      />
      {dust.live.map(({ id, name, at }) => (
        <span key={id} className="rd__dust" style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}>
          <EffectSprite name={name} onDone={() => dust.end(id)} />
        </span>
      ))}
      {alert && <EffectSprite name="alert" className="rd__over" />}
      {action === 'stun' && <EffectSprite name="stun" className="rd__over" />}
      {action === 'sleep' && <EffectSprite name="sleep" className="rd__over" />}
      {action === 'win' && <EffectSprite name="confetti" className="rd__burst" />}
    </>
  );
}

const status = (r: Result | undefined | null, over: boolean): string =>
  !r ? (over ? 'Too slow' : '…') : 'ms' in r ? `${r.ms} ms` : 'Too soon!';

export const reactionDuelUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const green = useGreenAt(view.round, view.goAt, now) !== null;
    const reveal = view.phase === 'reveal';
    const arrived = useArrived(view.round, reveal);
    const time = (id: string) => {
      const r = view.results[id];
      return r && 'ms' in r ? r.ms : Infinity;
    };
    const rows = players.filter((p) => p.id in view.totals);
    const fastest = Math.min(...rows.map((p) => time(p.id)));
    const winners = fastest < Infinity ? rows.filter((p) => time(p.id) === fastest).map((p) => p.name) : [];
    const last = view.round >= view.rounds;
    const light = reveal ? 'reveal' : green ? 'go' : 'wait';
    const call =
      light === 'wait'
        ? 'Wait for green…'
        : light === 'go'
          ? 'TAP!'
          : winners.length === 0
            ? 'Nobody wins!'
            : winners.length === 1
              ? `${winners[0]} wins!`
              : `${winners.length}-way tie!`;
    // The kit's stoplight is red on its first frames and green on its last; the winner's cup takes its place.
    const lamp = reveal ? (
      <PropSprite name={winners.length > 0 ? 'trophy' : 'bell'} play className="rd__lamp" />
    ) : (
      <PropSprite name="stoplight" frame={green ? 4 : 0} className="rd__lamp" />
    );
    return (
      <div
        className="rd"
        data-state={light}
        data-crowded={rows.length > 5 || undefined}
        style={{ '--rd-lanes': rows.length } as React.CSSProperties}
      >
        <div className="rd__stand">
          <p className="rd__round">
            Round {view.round} of {view.rounds}
          </p>
          <div className="rd__sign" data-testid="rd-light" data-state={light}>
            {lamp}
            <p className="rd__call" data-long={(reveal && call.length > 13) || undefined}>
              {call}
            </p>
            {lamp}
          </div>
          <p className="rd__next">
            {reveal && `${last ? 'Final results' : 'Next round'} in ${Math.max(0, Math.ceil((view.nextAt - now()) / 1000))}`}
          </p>
        </div>
        <ul className="rd__track">
          {rows.map((p, i) => {
            const r = view.results[p.id];
            const ran = r && 'ms' in r ? r.ms : null;
            // On the reveal each player runs as far as they were fast: the quickest reaches the finish line.
            const drive = reveal && ran !== null ? fastest / Math.max(ran, 1) : 0;
            const action: Run =
              r && ran === null
                ? 'stun'
                : !reveal
                  ? 'ready'
                  : ran === null
                    ? 'sleep'
                    : !arrived
                      ? 'runRight'
                      : ran === fastest
                        ? 'win'
                        : 'idle';
            return (
              <li key={p.id} style={{ '--player': p.color, '--drive': drive } as React.CSSProperties}>
                <span className="rd__name">{p.name}</span>
                <span className="rd__lane">
                  {i === 0 && <i className="rd__flag" />}
                  <span className="rd__runner" data-testid="rd-runner" data-action={action}>
                    <Runner player={p} action={action} alert={green && !reveal && !r} />
                  </span>
                </span>
                <span className="rd__time">{status(r, reveal)}</span>
                <span className="rd__gain">{reveal && view.points[p.id] ? `+${view.points[p.id]}` : ''}</span>
                <span className="rd__total">{view.totals[p.id]}</span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  },

  Pad({ view, me, send, now }) {
    const greenAt = useGreenAt(view.round, view.goAt, now);
    // The answer for this round until the server shows it back.
    const [sent, setSent] = useState<Input | null>(null);
    const mine = sent?.round === view.round ? sent : null;
    const result: Result | null = view.result ?? (mine && ('ms' in mine ? { ms: mine.ms } : { early: true }));

    const [missed, setMissed] = useState(0);
    useEffect(() => {
      if (greenAt === null) return;
      const id = window.setTimeout(() => setMissed(view.round), Math.max(0, greenAt + WINDOW_MS - performance.now()));
      return () => clearTimeout(id);
    }, [greenAt, view.round]);

    // A phone that was offline when it tapped sends its time again until the server has it.
    const unconfirmed = view.phase === 'wait' && !view.result ? mine : null;
    useEffect(() => {
      if (!unconfirmed) return;
      const id = window.setInterval(() => send(unconfirmed), RESEND_MS);
      return () => clearInterval(id);
    }, [unconfirmed, send]);

    const reveal = view.phase === 'reveal';
    const tooSlow = !result && (reveal || missed === view.round);
    const open = !reveal && !result && !tooSlow;
    const state = result ? ('ms' in result ? 'done' : 'early') : tooSlow ? 'slow' : greenAt === null ? 'wait' : 'go';

    const run: Run =
      state === 'early' ? 'stun' : state === 'slow' ? 'sleep' : state !== 'done' ? 'ready' : !reveal ? 'runRight' : view.place === 1 ? 'win' : 'idle';

    const tap = ({ at }: Press) => {
      if (!open) return;
      const input: Input =
        greenAt === null
          ? { round: view.round, early: true }
          : { round: view.round, ms: Math.min(WINDOW_MS, Math.max(0, Math.round(at - greenAt))) };
      setSent(input);
      send(input);
      navigator.vibrate?.(greenAt === null ? [40, 40, 40] : 12);
    };

    return (
      <GestureSurface className="rd-pad" data-state={state} data-testid="rd-pad" onPress={tap}>
        <span className="rd-pad__round">
          Round {view.round} of {view.rounds}
        </span>
        <span className="rd-pad__runner">
          <Runner player={me} action={run} alert={state === 'go'} />
        </span>
        <span className="rd-pad__big">
          {state === 'wait' && 'Wait…'}
          {state === 'go' && 'TAP!'}
          {state === 'done' && status(result, true)}
          {state === 'early' && 'Too soon!'}
          {state === 'slow' && 'Too slow!'}
        </span>
        {open && <CueSprite name="tap" className="rd-pad__cue" />}
        <span className="rd-pad__hint">
          {state === 'wait' && 'Tap when the screen flashes'}
          {state === 'done' && !reveal && 'Locked in'}
          {state === 'early' && !reveal && 'You are out this round'}
          {reveal && view.place !== null && `${ORDINALS[view.place - 1]} · +${view.points}`}
        </span>
        <span className="rd-pad__total">
          {view.total} {view.total === 1 ? 'point' : 'points'}
          {view.best !== null && ` · best ${view.best} ms`}
        </span>
      </GestureSurface>
    );
  },
};
