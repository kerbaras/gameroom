import { Fragment, useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { Badge, Bomb, Meadow, Repeat } from './art';
import { BOOM_MS, FLIGHT_MS, type passThePanic } from './logic';
import './pass-the-panic.css';

type TvView = ReturnType<typeof passThePanic.tvView>;
type BombView = NonNullable<TvView['second']>;
/** The round's bombs: one, or two on Double Trouble. */
const bombsOf = (view: TvView): BombView[] => (view.second ? [view, view.second] : [view]);
/** A bomb that has just gone off, while the TV still shows it: with a second one around, play goes on meanwhile. */
const blasting = (view: TvView, bomb: BombView, t: number) => !!bomb.boom && (view.phase === 'boom' || (view.phase === 'play' && t < bomb.boomAt + BOOM_MS));
/** How long the screen shakes when a bomb goes off. */
const QUAKE_MS = 500;
/** How long a blast has the headline while the other bomb still goes round. */
const CALL_MS = 1_400;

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
  const bombs = bombsOf(view);
  if (bombs.some((bomb) => bomb.boom === id && blasting(view, bomb, t))) return 'boom';
  if (view.out.includes(id)) return 'out';
  const held = bombs.find((bomb) => bomb.holder === id);
  if (held && view.phase === 'ready' && view.startsAt - t > CAUGHT) return 'brace';
  if (held) return held.heat === 2 || held.swell ? 'panic' : 'hold';
  const coming = bombs.find((bomb) => bomb.flight?.to === id);
  if (coming) return coming.guard ? 'shield' : 'brace';
  const thrown = bombs.find((bomb) => bomb.flight?.from === id);
  if (thrown) return thrown.flight!.bounced ? 'shield' : 'throw';
  return 'idle';
}

const part = (from: number, to: number, at: number) => Math.min(1, Math.max(0, (at - from) / (to - from)));

/** The middle of a seat along the row, 0 to 1. */
const slot = (view: TvView, id: string) => (view.seats.indexOf(id) + 0.5) / view.seats.length;

/** Whether a player looks left: at the player they are throwing to or catching from. */
function looksLeft(view: TvView, id: string): boolean {
  const flights = bombsOf(view).flatMap(({ flight }) => flight ?? []);
  const flight = flights.find(({ to }) => to === id) ?? flights.find(({ from }) => from === id);
  const other = !flight ? null : flight.to === id ? flight.from : flight.to;
  return other !== null && view.seats.includes(other) && view.seats.indexOf(other) < view.seats.indexOf(id);
}

/** Where the bomb is along the row (0 to 1) and how high (0 in a player's hands, 1 at the top of its path), or null when there is none. */
function bombAt(view: TvView, bomb: BombView, t: number): { x: number; lift: number; path: 'near' | 'far' | 'drop' } | null {
  if (bomb.flight) {
    const { from, to, startAt, landAt } = bomb.flight;
    const p = part(startAt, landAt, t);
    const start = slot(view, view.seats.includes(from) ? from : to);
    return { x: start + (slot(view, to) - start) * p, lift: 4 * p * (1 - p), path: landAt - startAt > FLIGHT_MS ? 'far' : 'near' };
  }
  if (!bomb.holder) return null;
  const left = view.phase === 'ready' ? view.startsAt - t : 0;
  return { x: slot(view, bomb.holder), lift: 1 - part(BAT_DROP, CAUGHT, left) ** 2, path: 'drop' };
}

function callOne(view: TvView, bomb: BombView, name: (id: string | null) => string, t: number): string {
  if (view.phase === 'ready') return `${name(bomb.holder)} gets the bomb in ${secondsLeft(view.startsAt, t)}`;
  if (bomb.flight && bomb.guard) return `${name(bomb.flight.to)} raises a shield!`;
  if (bomb.flight) return bomb.flight.bounced ? `Deflected! Back to ${name(bomb.flight.to)}` : `Heads up, ${name(bomb.flight.to)}!`;
  return `${name(bomb.holder)} has the bomb!`;
}

/** What to say with two bombs around: whatever happened last, and who has them otherwise. */
function callTwo(view: TvView, bombs: BombView[], name: (id: string | null) => string, t: number): string {
  if (view.phase === 'ready') return `Two bombs drop in ${secondsLeft(view.startsAt, t)}`;
  const flights = bombs.flatMap(({ flight, guard }) => (flight ? [{ ...flight, guard }] : [])).sort((a, b) => b.startAt - a.startAt);
  const [last] = flights;
  if (last?.guard) return `${name(last.to)} raises a shield!`;
  if (last?.bounced) return `Deflected! Off to ${name(last.to)}`;
  if (last) return `Heads up, ${flights.map(({ to }) => name(to)).join(' and ')}!`;
  return `${view.seats.filter((id) => bombs.some(({ holder }) => holder === id)).map(name).join(' and ')}, pass!`;
}

/** Who is called out. With two bombs the round goes on after the first blast, which then has the headline only for a moment. */
function lastOut(view: TvView, t: number): string | null {
  const [blown] = bombsOf(view).filter(({ boom }) => boom).sort((a, b) => b.boomAt - a.boomAt);
  return blown && (view.phase === 'boom' || (view.phase === 'play' && t < blown.boomAt + CALL_MS)) ? blown.boom : null;
}

function call(view: TvView, name: (id: string | null) => string, t: number): string {
  if (view.phase === 'done') return view.winner ? `${name(view.winner)} survives!` : 'Game over';
  const blown = lastOut(view, t);
  if (blown) return `${name(blown)} is out!`;
  const live = bombsOf(view).filter(({ holder, flight }) => holder || flight);
  if (live.length > 1) return callTwo(view, live, name, t);
  return callOne(view, live[0] ?? view, name, t);
}

/** A name as the whole characters the player sees, so an emoji or an accented letter is never split across two lines;
 *  by code point on the few browsers without `Intl.Segmenter`, as the shared name rules do. */
const characters: (text: string) => string[] =
  typeof Intl.Segmenter === 'function'
    ? ((graphemes) => (text: string) => Array.from(graphemes.segment(text), (g) => g.segment))(
        new Intl.Segmenter(undefined, { granularity: 'grapheme' }),
      )
    : (text) => Array.from(text);

/** Below this share of its full size a name breaks in the middle instead of shrinking further on one line. */
const NAME_MIN_SCALE = 0.75;

/** A name on its tag, fitted to the room the tag has: the more players, the narrower the tags. */
function Name({ name }: { name: string }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Glyph widths round to whole pixels, so text does not shrink exactly with its size: measure again.
    const shrink = (from: number, floor: number) => {
      let scale = from;
      for (let pass = 0; pass < 4; pass++) {
        el.style.setProperty('--ptp-fit', String(Math.max(scale, floor)));
        if (el.scrollWidth <= el.clientWidth || scale < floor) break;
        scale *= (el.clientWidth - 1) / el.scrollWidth;
      }
      return scale;
    };
    const fit = () => {
      el.removeAttribute('data-wrap');
      if (shrink(1, NAME_MIN_SCALE) >= NAME_MIN_SCALE) return;
      el.setAttribute('data-wrap', '');
      shrink(NAME_MIN_SCALE, 0);
    };
    const watcher = new ResizeObserver(fit);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [name]);
  const letters = characters(name);
  const half = Math.ceil(letters.length / 2);
  return (
    <b ref={ref}>
      <span>{letters.slice(0, half).join('')}</span>
      <span>{letters.slice(half).join('')}</span>
    </b>
  );
}

export const passThePanicUi: GameUi<TvView> = {
  Tv({ view, players, now }) {
    useTicker(33);
    const t = now();
    const byId = new Map(players.map((p) => [p.id, p]));
    const seated = view.seats.map((id) => byId.get(id)).filter((p): p is Player => !!p);
    const name = (id: string | null) => byId.get(id ?? '')?.name ?? 'Someone';
    const bombs = bombsOf(view);
    const live = bombs.filter(({ boom }) => !boom);
    // The last bomb's glow lasts through its blast, and is gone by the time the winner is called.
    const heat = view.phase === 'done' ? 0 : Math.max(...(live.length ? live : bombs).map((bomb) => bomb.heat));
    const swell = live.some((bomb) => bomb.swell);
    const said = call(view, name, t);
    const left = view.startsAt - t;
    /** How far the bat is above its place over the holder, 0 to 1, with the bomb still in its claws on the way in. */
    const away = Math.max(1 - part(BAT_IN, BAT_THERE, left), part(BAT_DROP, 0, left));
    const quake = view.phase === 'play' && bombs.some(({ boom, boomAt }) => boom && t < boomAt + QUAKE_MS);

    return (
      <div className="ptp" data-phase={view.phase} data-heat={heat} data-swell={swell} data-quake={quake || undefined} data-sky={view.sky} style={{ '--ptp-n': Math.max(3, view.seats.length) } as CSSProperties}>
        <div className="ptp__sky" aria-hidden />
        <div className="ptp__glow" aria-hidden />
        <Meadow seats={view.seats.length} />
        <p className="ptp__title" aria-hidden>
          Pass the Panic
        </p>
        <p className="ptp__round">Round {view.round}</p>
        <p className="ptp__call" data-testid="ptp-call" data-out={!!lastOut(view, t) || undefined} data-long={(!!view.second && said.length > 24) || undefined}>
          {said}
        </p>

        <div className="ptp__row">
          {seated.map((p) => {
            const pose = poseOf(view, p.id, t);
            const standing = !view.out.includes(p.id);
            return (
              <div key={p.id} className="ptp__seat" data-testid="ptp-seat" data-pose={pose} style={{ '--player': p.color } as CSSProperties}>
                <span className="ptp__fig" data-left={looksLeft(view, p.id)}>
                  <AvatarSprite avatar={p.avatar} action={CLIP[pose]} play label={p.name} />
                  {pose === 'shield' && <EffectSprite name={bombs.some(({ flight }) => flight?.from === p.id) ? 'parry' : 'shield'} className="ptp__over" />}
                  {pose === 'panic' && <Repeat name="alert" t={t} every={900} className="ptp__over ptp__over--head" />}
                  {pose === 'boom' && <EffectSprite name="stun" className="ptp__over ptp__over--head" />}
                  {pose === 'win' && <PropSprite name="trophy" play className="ptp__over ptp__over--head" />}
                  {pose === 'win' && <Repeat name="confetti" t={t} every={700} className="ptp__over ptp__over--wide" />}
                </span>
                <span className="ptp__name">
                  {standing && <Badge className="ptp__badge" ready={view.shields[p.id] ?? false} />}
                  <Name name={p.name} />
                </span>
              </div>
            );
          })}
          {bombs.map((bomb, i) => {
            const at = view.phase === 'ready' || view.phase === 'play' ? bombAt(view, bomb, t) : null;
            const blastAt = blasting(view, bomb, t) && view.seats.includes(bomb.boom!) ? slot(view, bomb.boom!) : null;
            return (
              <Fragment key={i}>
                {at && (
                  <div className="ptp__bomb" data-testid="ptp-bomb" data-path={at.path} data-heat={bomb.heat} data-swell={bomb.swell} data-second={i === 1 || undefined} style={{ '--ptp-x': at.x, '--ptp-lift': at.lift, '--ptp-away': view.phase === 'ready' && left > BAT_DROP ? away : 0 } as CSSProperties}>
                    <Bomb heat={bomb.swell ? 2 : bomb.heat} t={t} />
                  </div>
                )}
                {view.phase === 'ready' && bomb.holder && (
                  <span className="ptp-strip ptp__bat" style={{ '--ptp-x': slot(view, bomb.holder), '--ptp-away': away } as CSSProperties} aria-hidden />
                )}
                {blastAt !== null && (
                  <div className="ptp__blast" style={{ '--ptp-x': blastAt } as CSSProperties}>
                    <EffectSprite name="smoke" />
                    <EffectSprite name="impact" />
                    <EffectSprite name="burst" />
                    <span>Boom!</span>
                  </div>
                )}
              </Fragment>
            );
          })}
        </div>
      </div>
    );
  },
};
