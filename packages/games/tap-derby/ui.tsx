import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Player } from '@tapup/shared/protocol';
import { clips, duration } from '@tapup/engine/avatar';
import { AvatarSprite, socketPosition, type Attachment } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import { HobbyHorse } from './hobby-horse';
import './tap-derby.css';

interface TvView {
  startsAt: number;
  endsAt: number;
  goal: number;
  taps: Record<string, number>;
  finished: string[];
}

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
 * front rides with speed lines, and the winner lifts the trophy.
 */
function Lane({ player, run, place, waiting, leads }: { player: Player; run: number; place: number; waiting: boolean; leads: boolean }) {
  const home = place >= 0;
  const [galloping, setGalloping] = useState(false);
  useEffect(() => {
    if (run === 0) return;
    setGalloping(true);
    const id = window.setTimeout(() => setGalloping(false), STILL_MS);
    return () => clearTimeout(id);
  }, [run]);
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
  const action = skidding ? 'skid' : home ? 'win' : running ? 'runRight' : waiting ? 'ready' : 'idle';
  return (
    <li className={`td__lane${away ? ' td__lane--away' : ''}`} style={{ '--player': player.color } as React.CSSProperties}>
      <Name name={player.name} />
      <span className="td__track">
        <span className={`td__horse${running ? ' td__horse--running' : ''}${aloft ? ' td__horse--aloft' : ''}`} style={{ '--run': run } as React.CSSProperties}>
          {leads && running && (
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
      ) : (
        <PropSprite name="flag" play className="td__flag" />
      )}
    </li>
  );
}

export const tapDerbyUi: GameUi<never, TvView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const waiting = t < view.startsAt;
    const racers = players.filter((p) => p.id in view.taps);
    const headline = waiting
      ? `Riders ready… ${secondsLeft(view.startsAt, t)}`
      : view.finished.length === 0 && secondsLeft(view.endsAt, t) > HURRY_S
        ? 'Mash to gallop!'
        : view.finished.length === Object.keys(view.taps).length
          ? 'Photo finish!'
          : `Last call: ${secondsLeft(view.endsAt, t)}`;
    const most = Math.max(...Object.values(view.taps));
    const ahead = racers.filter((p) => view.taps[p.id] === most);
    const leads = !waiting && most > 0 && view.finished.length === 0 && ahead.length === 1 ? ahead[0]!.id : null;
    return (
      <div className="td">
        <div className="td__sky">
          <p className="td__headline">
            <PropSprite name="stoplight" frame={waiting ? RED : GREEN} className="td__light" />
            {headline}
          </p>
        </div>
        <ul className="td__lanes" style={{ '--lanes': racers.length } as React.CSSProperties}>
          {racers.map((p) => (
            <Lane key={p.id} player={p} run={view.taps[p.id]! / view.goal} place={view.finished.indexOf(p.id)} waiting={waiting} leads={leads === p.id} />
          ))}
        </ul>
      </div>
    );
  },
};
