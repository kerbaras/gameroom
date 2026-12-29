import { useEffect, useState } from 'react';
import type { GameUi } from '../../shared/game-sdk';
import { useTicker } from '../../client/clock';
import { WINDOW_MS, type reactionDuel, type Result } from './logic';
import './reaction-duel.css';

type Input = Parameters<typeof reactionDuel.onInput>[3];
type TvView = ReturnType<typeof reactionDuel.tvView>;
type PadView = ReturnType<typeof reactionDuel.padView>;

const RESEND_MS = 1_000;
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

const status = (r: Result | undefined | null, over: boolean): string =>
  !r ? (over ? 'Too slow' : '…') : 'ms' in r ? `${r.ms} ms` : 'Too soon!';

export const reactionDuelUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const green = useGreenAt(view.round, view.goAt, now) !== null;
    const reveal = view.phase === 'reveal';
    const time = (id: string) => {
      const r = view.results[id];
      return r && 'ms' in r ? r.ms : Infinity;
    };
    const rows = players.filter((p) => p.id in view.totals);
    if (reveal) rows.sort((a, b) => time(a.id) - time(b.id));
    const fastest = Math.min(...rows.map((p) => time(p.id)));
    const winners = fastest < Infinity ? rows.filter((p) => time(p.id) === fastest).map((p) => p.name) : [];
    const last = view.round >= view.rounds;
    const light = reveal ? 'reveal' : green ? 'go' : 'wait';
    return (
      <div className="rd">
        <div className="rd__light" data-state={light} data-testid="rd-light">
          <p className="rd__round">
            Round {view.round} of {view.rounds}
          </p>
          <p className="rd__call">
            {light === 'wait' && 'Wait for green…'}
            {light === 'go' && 'TAP!'}
            {light === 'reveal' &&
              (winners.length === 0 ? 'Nobody wins!' : winners.length === 1 ? `${winners[0]} wins!` : `${winners.join(' & ')} tie!`)}
          </p>
          {reveal && (
            <p className="rd__next">
              {last ? 'Final results' : 'Next round'} in {Math.max(0, Math.ceil((view.nextAt - now()) / 1000))}
            </p>
          )}
        </div>
        <ul className="rd__rows">
          {rows.map((p) => (
            <li key={p.id} style={{ '--player': p.color } as React.CSSProperties}>
              <span className="rd__name">
                {p.glyph} {p.name}
              </span>
              <span className="rd__time">{status(view.results[p.id], reveal)}</span>
              <span className="rd__gain">{reveal && view.points[p.id] ? `+${view.points[p.id]}` : ''}</span>
              <span className="rd__total">{view.totals[p.id]}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  },

  Pad({ view, send, now }) {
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

    const tap = (e: React.PointerEvent) => {
      if (!open) return;
      // The event carries when the finger landed, which is earlier than when this handler runs.
      const at = e.timeStamp > 0 && e.timeStamp <= performance.now() ? e.timeStamp : performance.now();
      const input: Input =
        greenAt === null
          ? { round: view.round, early: true }
          : { round: view.round, ms: Math.min(WINDOW_MS, Math.max(0, Math.round(at - greenAt))) };
      setSent(input);
      send(input);
      navigator.vibrate?.(greenAt === null ? [40, 40, 40] : 12);
    };

    return (
      <button className="rd-pad" data-state={state} data-testid="rd-pad" onPointerDown={tap}>
        <span className="rd-pad__round">
          Round {view.round} of {view.rounds}
        </span>
        <span className="rd-pad__big">
          {state === 'wait' && 'Wait…'}
          {state === 'go' && 'TAP!'}
          {state === 'done' && status(result, true)}
          {state === 'early' && 'Too soon!'}
          {state === 'slow' && 'Too slow!'}
        </span>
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
      </button>
    );
  },
};
