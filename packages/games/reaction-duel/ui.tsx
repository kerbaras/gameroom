import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { AvatarSprite, socketPosition } from '@tapup/engine/client/avatar';
import { sizeContainer } from '@tapup/engine/client/container';
import { CueSprite, EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import { useTicker } from '@tapup/engine/client/clock';
import { REVEAL_MS, type Colour, type Decoy, type reactionDuel, type Result } from './logic';
import './reaction-duel.css';

type TvView = ReturnType<typeof reactionDuel.tvView>;

/** How long the runners take to cover their distance on the reveal; the CSS transition lasts as long. */
const RUN_MS = 900;

/**
 * Whether the server's clock has passed `at`, drawn again at that moment.
 * The view carries the moment ahead of time, so a slow link does not delay the light.
 * A screen that opens after that moment (a reload) is past it from its first frame.
 */
function usePast(at: number, now: () => number): boolean {
  const [, draw] = useState(0);
  useEffect(() => {
    const id = window.setTimeout(() => draw(at), Math.max(0, at - now()));
    return () => clearTimeout(id);
  }, [at, now]);
  return now() >= at;
}

/** The decoy that is lit by the server's clock, drawn again whenever one lights up or goes out. */
function useDecoy(decoys: Decoy[], now: () => number): Decoy | undefined {
  const t = now();
  usePast(decoys.flatMap(({ at, until }) => [at, until]).find((edge) => edge > t) ?? 0, now);
  return decoys.find(({ at, until }) => t >= at && t < until);
}

const CALLS: Record<Colour, string> = { blue: 'Blue!', purple: 'Purple!', pink: 'Pink!', yellow: 'Yellow!' };

/** Text that is never cut: a line too wide for its box is set smaller until it fits. */
function Fit({ as: Tag, className, children }: { as: 'p' | 'span'; className: string; children: string }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      // Glyph widths round to whole pixels, so text does not shrink exactly with its size: measure again.
      let scale = 1;
      for (let pass = 0; pass < 6; pass++) {
        el.style.setProperty('--rd-fit', String(scale));
        if (el.scrollWidth <= el.clientWidth) break;
        scale *= el.clientWidth / el.scrollWidth;
      }
    };
    // The box's room follows the TV's size and what sits beside it; the line's width follows its font.
    const watcher = new ResizeObserver(fit);
    watcher.observe(el);
    watcher.observe(el.parentElement!);
    document.fonts.addEventListener('loadingdone', fit);
    return () => {
      watcher.disconnect();
      document.fonts.removeEventListener('loadingdone', fit);
    };
  }, [children, className]);
  return (
    <Tag className={className} ref={ref as React.Ref<never>}>
      {children}
    </Tag>
  );
}

type Run = 'ready' | 'stun' | 'sleep' | 'runRight' | 'win' | 'idle';

/**
 * A player on the track, with the kit's effects on them: an alert when the light turns green,
 * dust under their feet as they run, stars when they jumped the light, Zs when they never tapped, and a cup and confetti
 * for the winner.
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
      {action === 'win' && <PropSprite name="trophy" play className="rd__over" />}
      {action === 'win' && <EffectSprite name="confetti" className="rd__burst" />}
    </>
  );
}

const status = (r: Result | undefined | null, over: boolean): string =>
  !r ? (over ? 'Too slow' : '…') : 'ms' in r ? `${r.ms} ms` : 'late' in r ? 'Too slow' : r.fooled ? 'Fooled!' : 'Too soon!';

export const reactionDuelUi: GameUi<TvView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const reveal = view.phase === 'reveal';
    const green = usePast(view.goAt, now);
    // The phones stop taking taps here; the round stays open a little longer for taps still on their way.
    const closed = usePast(view.goAt + view.windowMs, now);
    const decoy = useDecoy(view.decoys, now);
    // The reveal run is over: the runners stop running and take their bows.
    const arrived = usePast(view.nextAt - REVEAL_MS + RUN_MS, now) && reveal;
    const time = (id: string) => {
      const r = view.results[id];
      return r && 'ms' in r ? r.ms : Infinity;
    };
    const rows = players.filter((p) => p.id in view.totals);
    const fastest = Math.min(...rows.map((p) => time(p.id)));
    const winners = fastest < Infinity ? rows.filter((p) => time(p.id) === fastest).map((p) => p.name) : [];
    const last = view.round >= view.rounds;
    // A tie between everyone who ran pays nobody, so nobody celebrates it.
    const won = (id: string) => time(id) === fastest && view.points[id]! > 0;
    const light = reveal ? 'reveal' : closed ? 'closed' : green ? 'go' : decoy ? 'decoy' : 'wait';
    /** A decoy of Quick Draw calls for a tap just as green does: only its colour and its place on the lamp give it away. */
    const lies = light === 'decoy' && view.trick === 'lies';
    const call =
      light === 'wait'
        ? 'Wait for green…'
        : light === 'decoy' && !lies
          ? CALLS[decoy!.colour]
        : light === 'go' || lies
          ? 'TAP!'
          : light === 'closed'
            ? 'Time’s up!'
            : winners.length === 0
              ? 'Nobody wins!'
              : winners.length === 1
                ? `${winners[0]} wins!`
                : `${winners.length}-way tie!`;
    // The kit's stoplight is red at the top on its first frames, where a decoy is lit too, and green at the bottom on its last; the winner's cup takes its place.
    const lamp = reveal ? (
      <PropSprite name={rows.some((p) => won(p.id)) ? 'trophy' : 'bell'} play className="rd__lamp" />
    ) : (
      <PropSprite name="stoplight" frame={light === 'go' ? 4 : 0} className="rd__lamp" />
    );
    return (
      <div
        className="rd"
        data-state={light}
        data-colour={light === 'decoy' ? decoy!.colour : undefined}
        data-trick={view.trick}
        data-crowded={rows.length > 5 || undefined}
        style={{ '--rd-lanes': rows.length } as React.CSSProperties}
      >
        <div className="rd__stand">
          <p className="rd__round">
            Round {view.round} of {view.rounds}
          </p>
          <div className="rd__sign" data-testid="rd-light" data-state={light}>
            {lamp}
            <Fit as="p" className="rd__call">
              {call}
            </Fit>
            {lamp}
          </div>
          <p className="rd__next">
            {reveal && `${last ? 'Results' : 'Next round'} in ${Math.max(0, Math.ceil((view.nextAt - now()) / 1000))}`}
          </p>
        </div>
        <ul className="rd__track">
          {rows.map((p, i) => {
            const r = view.results[p.id];
            const ran = r && 'ms' in r ? r.ms : null;
            // On the reveal each player runs as far as they were fast: the quickest reaches the finish line.
            const drive = reveal && ran !== null ? fastest / Math.max(ran, 1) : 0;
            const action: Run =
              r && 'early' in r
                ? 'stun'
                : !reveal
                  ? 'ready'
                  : ran === null
                    ? 'sleep'
                    : !arrived
                      ? 'runRight'
                      : won(p.id)
                        ? 'win'
                        : 'idle';
            return (
              <li key={p.id} style={{ '--player': p.color, '--drive': drive } as React.CSSProperties}>
                <Fit as="span" className="rd__name">
                  {p.name}
                </Fit>
                <span ref={sizeContainer} className="rd__lane">
                  {i === 0 && <i className="rd__flag" />}
                  <span className="rd__runner" data-testid="rd-runner" data-action={action}>
                    <Runner player={p} action={action} alert={(light === 'go' || lies) && !r} />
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
};
