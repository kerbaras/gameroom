import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Player } from '@tapup/shared/protocol';
import { clips, duration } from '@tapup/engine/avatar';
import { AvatarSprite, socketPosition, type Attachment } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import { HobbyHorse } from './hobby-horse';
import { LEAP, LET_GO_MS, type tapDerby } from './logic';
import './tap-derby.css';

type TvView = ReturnType<typeof tapDerby.tvView>;

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

const SKID_MS = duration(clips.skid);
const WINNER_TROPHY: Attachment[] = [{ prop: 'trophy', socket: 'crown' }];
/** The stoplight prop's frames: the first four are red, the last four green. */
const RED = 0;
const GREEN = 4;

/** How long after their last tap a rider keeps galloping: phones send taps in batches, a few a second. */
const STILL_MS = 600;
/** The race's own clock shows for its last seconds; before that the riders only need to mash. */
const HURRY_S = 10;

/** How many taps before a take-off line the TV warns the rider of the fence. */
const WARN_TAPS = 10;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/** A rider's name, in letters small enough for all of it to fit its pill. */
function Name({ name }: { name: string }) {
  const pill = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = pill.current!;
    const fit = () => {
      el.style.removeProperty('--fit');
      const over = el.scrollWidth - el.clientWidth;
      if (over <= 0) return;
      const { paddingLeft, paddingRight } = getComputedStyle(el);
      const room = el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      // Widths are read in whole pixels, so the letters are set a hair smaller than the sum says.
      el.style.setProperty('--fit', String((0.98 * room) / (room + over)));
    };
    fit();
    // The lanes are sized by the window, and the name is measured again once its font has loaded.
    window.addEventListener('resize', fit);
    void document.fonts.ready.then(fit);
    return () => window.removeEventListener('resize', fit);
  }, [name]);
  return (
    <span ref={pill} className="td__name">
      <span>{name}</span>
    </span>
  );
}

/**
 * One rider's lane. They gallop while their taps keep coming, kicking up dust at each step, stand when they stop and
 * turn grey while their phone is gone, and skid to a stop across the line under confetti; whoever gallops alone in
 * front rides with speed lines, and the winner lifts the trophy. At a fence they leap it, or go down with it.
 */
function Lane({ player, view, t, waiting, leads }: { player: Player; view: TvView; t: number; waiting: boolean; leads: boolean }) {
  const { goal, fences, heats } = view;
  const taps = view.taps[player.id]!;
  const place = view.finished.indexOf(player.id);
  const leap = view.leaps[player.id];
  /** Where the horse is drawn: on its way to the landing while it leaps, and in a heap at the fence once it is down. */
  const run = (taps + (leap ? (leap.down ? LEAP / 2 : LEAP) : 0)) / goal;
  const points = view.points[player.id]!;
  const home = place >= 0;
  const [galloping, setGalloping] = useState(false);
  useEffect(() => {
    if (taps === 0) return;
    setGalloping(true);
    const id = window.setTimeout(() => setGalloping(false), STILL_MS);
    return () => clearTimeout(id);
  }, [taps]);
  const running = !waiting && !home && galloping;
  const away = !home && !player.connected;
  // The winner's hop takes the hobby horse up with its rider.
  const [aloft, setAloft] = useState(false);
  const fx = useEffects<{ x: number; y: number }>();
  const [skidding, setSkidding] = useState(false);
  const wasHome = useRef(home);
  useEffect(() => {
    // A rider already home when the TV opens the game is not crossing the line now.
    if (!home || wasHome.current) return;
    wasHome.current = true;
    setSkidding(true);
    fx.start('confetti', { x: 0.5, y: 0.2 });
    const id = window.setTimeout(() => setSkidding(false), SKID_MS);
    return () => clearTimeout(id);
  }, [home, fx.start]);
  /** The fences this horse has knocked down stay down. */
  const [felled, setFelled] = useState<number[]>([]);
  const down = !!leap?.down;
  useEffect(() => {
    if (!down) return;
    setFelled((all) => [...all, taps]);
    fx.start('impact', { x: 0.9, y: 0.6 });
  }, [down, taps, fx.start]);
  const action = skidding ? 'skid' : home ? 'win' : down ? 'stun' : leap ? 'jump' : running ? 'runRight' : waiting ? 'ready' : 'idle';
  const next = fences.find((at) => at >= taps);
  /** Tapping carries the horse to the take-off line, so the rider is told to let go only once it is off the ground. */
  const call = leap ? !down && t < view.startsAt + leap.at + LET_GO_MS && 'Let go!' : running && next !== undefined && next - taps <= WARN_TAPS && 'Ready…';
  const horse = ['td__horse', running && !leap && 'td__horse--running', aloft && 'td__horse--aloft', leap && (down ? 'td__horse--down' : 'td__horse--leaping')];
  return (
    <li className={`td__lane${away ? ' td__lane--away' : ''}`} style={{ '--player': player.color } as React.CSSProperties}>
      <Name name={player.name} />
      <span className="td__track">
        {fences.map((at) => (
          <span key={at} className={`td__fence${felled.includes(at) ? ' td__fence--down' : ''}`} style={{ '--run': (at + LEAP / 2) / goal } as React.CSSProperties}>
            {call && at === next && <b className={`td__call${leap ? ' td__call--now' : ''}`}>{call}</b>}
          </span>
        ))}
        <span className={horse.filter(Boolean).join(' ')} style={{ '--run': run } as React.CSSProperties}>
          {leads && running && !leap && (
            <span className="td__boost">
              <EffectSprite name="boost" />
            </span>
          )}
          {fx.live.map(({ id, name, at }) => (
            <span key={id} className="td__fx" style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}>
              <EffectSprite name={name} onDone={() => fx.end(id)} />
            </span>
          ))}
          <span className="td__mount">
            <HobbyHorse part="stick" className="td__steed" />
            <AvatarSprite
              className="td__avatar"
              avatar={player.avatar}
              action={action}
              play
              attach={place === 0 && !skidding ? WINNER_TROPHY : undefined}
              onEvent={(event, at) => {
                if (event === 'takeoff') setAloft(true);
                if (event === 'land') setAloft(false);
                // A step lands on the far foot: `stepL` plants `footB`, `stepR` plants `footA`.
                if (event === 'stepL' || event === 'stepR') fx.start('dust', socketPosition(event === 'stepL' ? at.footB : at.footA));
              }}
              label={player.name}
            />
            <HobbyHorse part="head" className="td__steed" />
          </span>
        </span>
      </span>
      {home ? (
        <span className="td__place">{ORDINALS[place]}</span>
      ) : heats > 1 && view.heat > 1 ? (
        <span className="td__points">
          {points}
          <small>pts</small>
        </span>
      ) : (
        <PropSprite name="flag" play className="td__flag" />
      )}
    </li>
  );
}

/** What the riders are told at the gate and as they ride. */
function calls({ heat, heats, fences }: TvView): { gate: string; ride: string } {
  if (heats > 1) return { gate: `${heat === heats ? 'Last dash' : `Dash ${heat} of ${heats}`}…`, ride: 'Mash to gallop!' };
  if (fences.length) return { gate: 'Let go at the fences…', ride: 'Mash, then let go to jump!' };
  return { gate: 'Riders ready…', ride: 'Mash to gallop!' };
}

export const tapDerbyUi: GameUi<never, TvView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const waiting = t < view.startsAt;
    const racers = players.filter((p) => p.id in view.taps);
    const headline = waiting
      ? `${calls(view).gate} ${secondsLeft(view.startsAt, t)}`
      : view.finished.length === 0 && secondsLeft(view.endsAt, t) > HURRY_S
        ? calls(view).ride
        : view.finished.length === Object.keys(view.taps).length
          ? 'Photo finish!'
          : `Last call: ${secondsLeft(view.endsAt, t)}`;
    const most = Math.max(...Object.values(view.taps));
    const ahead = racers.filter((p) => view.taps[p.id] === most);
    const leads = !waiting && most > 0 && view.finished.length === 0 && ahead.length === 1 ? ahead[0]!.id : null;
    return (
      <div className={`td td--${view.look}`} data-testid="td" data-look={view.look} data-heat={view.heat}>
        <div className="td__sky">
          <p className="td__headline">
            <PropSprite name="stoplight" frame={waiting ? RED : GREEN} className="td__light" />
            {headline}
          </p>
        </div>
        <ul className="td__lanes" style={{ '--lanes': racers.length } as React.CSSProperties}>
          {racers.map((p) => (
            <Lane key={`${view.heat}-${p.id}`} player={p} view={view} t={t} waiting={waiting} leads={leads === p.id} />
          ))}
        </ul>
      </div>
    );
  },
};
