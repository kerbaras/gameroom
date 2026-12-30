import { useEffect, useRef, useState } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Player } from '@tapup/shared/protocol';
import { clips, duration } from '@tapup/engine/avatar';
import { AvatarSprite, socketPosition, type Attachment } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface, useMotionAccess, useShake } from '@tapup/engine/client/gestures';
import { CueSprite, EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import { HobbyHorse } from './hobby-horse';
import './tap-derby.css';

interface TvView {
  startsAt: number;
  endsAt: number;
  goal: number;
  taps: Record<string, number>;
  finished: string[];
}
interface PadView {
  startsAt: number;
  endsAt: number;
  goal: number;
  taps: number;
  /** 1-based finishing place, 0 while still running. */
  place: number;
  leader: number;
}
type Input = { taps: number };

const SEND_EVERY_MS = 150;
const MAX_BATCH = 12;
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

const SKID_MS = duration(clips.skid);
const WINNER_TROPHY: Attachment[] = [{ prop: 'trophy', socket: 'crown' }];
/** The stoplight prop's frames: the first four are red, the last four green. */
const RED = 0;
const GREEN = 4;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/**
 * One rider's lane. They gallop while short of the line, kicking up dust at each step, and skid to a stop across it
 * under confetti; whoever is alone in front rides with speed lines, and the winner lifts the trophy.
 */
function Lane({ player, run, place, waiting, leads }: { player: Player; run: number; place: number; waiting: boolean; leads: boolean }) {
  const home = place >= 0;
  const running = !waiting && !home && run > 0;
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
    <li className="td__lane" style={{ '--player': player.color } as React.CSSProperties}>
      <span className="td__name">{player.name}</span>
      <span className="td__track">
        <span className={`td__horse${running ? ' td__horse--running' : ''}`} style={{ '--run': run } as React.CSSProperties}>
          {leads && (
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

export const tapDerbyUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const waiting = t < view.startsAt;
    const racers = players.filter((p) => p.id in view.taps);
    const headline = waiting
      ? `Riders ready… ${secondsLeft(view.startsAt, t)}`
      : view.finished.length === 0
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

  Pad({ view, me, send, now }) {
    useTicker();
    // Taps not yet sent, and taps sent that the server has not shown back yet.
    const pending = useRef(0);
    const [local, setLocal] = useState(view.taps);
    useEffect(() => setLocal((n) => Math.max(n, view.taps)), [view.taps]);
    // `send` changes identity whenever a view arrives; the timer must not restart with it.
    const sendRef = useRef(send);
    sendRef.current = send;
    useEffect(() => {
      const id = window.setInterval(() => {
        const taps = Math.min(pending.current, MAX_BATCH);
        if (!taps) return;
        pending.current -= taps;
        sendRef.current({ taps });
      }, SEND_EVERY_MS);
      return () => clearInterval(id);
    }, []);

    const t = now();
    const waiting = t < view.startsAt;
    const home = view.place > 0;
    const over = t >= view.endsAt;
    const racing = !waiting && !home && !over;
    const gallop = () => {
      pending.current++;
      setLocal((n) => n + 1);
      navigator.vibrate?.(8);
    };
    // A jolt of the phone is one stride, the same as a tap; phones without motion access just tap.
    useShake(gallop, racing);
    const canShake = useMotionAccess() === 'granted';
    // Only the server says a horse is home: taps it did not count leave the phone one short.
    const shown = home ? view.goal : Math.min(local, view.goal - 1);
    const big = waiting ? secondsLeft(view.startsAt, t) : home ? ORDINALS[view.place - 1] : `${shown}%`;
    const hint = waiting
      ? 'Riders ready…'
      : home
        ? 'You made it home!'
        : over
          ? 'Race over!'
          : view.leader >= view.goal
            ? `Hurry! ${secondsLeft(view.endsAt, t)}s left`
            : canShake
              ? 'Tap or shake to gallop!'
              : 'Tap anywhere to gallop!';
    return (
      <GestureSurface className={`td-pad${home ? ' td-pad--home' : ''}`} disabled={!racing} onPress={gallop}>
        <span className={`td-pad__rider${racing ? ' td-pad__rider--running' : ''}`}>
          <HobbyHorse part="stick" className="td__steed" />
          <AvatarSprite
            className="td__avatar"
            avatar={me.avatar}
            action={home ? 'win' : racing ? 'runRight' : waiting ? 'ready' : 'idle'}
            play
          />
          <HobbyHorse part="head" className="td__steed" />
        </span>
        <span className="td-pad__big">{big}</span>
        <span className="td-pad__hint">{hint}</span>
        {racing && (
          <span className="td-pad__cues">
            <CueSprite name="tap" className="td-pad__cue" />
            {canShake && <CueSprite name="shake" className="td-pad__cue" />}
          </span>
        )}
        <span className="td-pad__track">
          <span className="td-pad__fill" style={{ width: `${(shown / view.goal) * 100}%` }} />
        </span>
      </GestureSurface>
    );
  },
};
