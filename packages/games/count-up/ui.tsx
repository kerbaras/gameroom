import { useEffect, useRef, useState } from 'react';
import type { GameUi } from '../../engine/game-sdk';
import type { Player } from '../../shared/protocol';
import { AvatarSprite, socketPosition, type Attachment } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface } from '../../engine/client/gestures';
import { CueSprite, EffectSprite, useEffects } from '../../engine/client/sprites';
import { FIXTURES, type Fixture } from './kit';
import './count-up.css';

interface TvView {
  startsAt: number;
  endsAt: number;
  taps: Record<string, number>;
}
interface PadView {
  startsAt: number;
  endsAt: number;
  taps: number;
}
type Input = { taps: number };

const SEND_EVERY_MS = 150;
const MAX_BATCH = 12;

/** How long after their last tap a player's avatar keeps running. */
const RUN_MS = 400;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

const LEADER_FLAG: Attachment[] = [{ prop: 'flag', socket: 'pawB' }];

/** A fixture of the kit standing on a lane's grass, `at` percent of the way along it. */
function Decor({ name, at }: { name: Fixture; at: number }) {
  return <span className="cu__decor" style={{ left: `${at}%`, '--fixture': FIXTURES.indexOf(name) } as React.CSSProperties} />;
}

/** What grows on a lane: trees behind the first one, and a bush and two flowers on each, in different places. */
function plants(lane: number): { name: Fixture; at: number }[] {
  const trees = [
    { name: 'spruce', at: 4 },
    { name: 'oak', at: 17 },
    { name: 'spruce', at: 83 },
  ] as const;
  return [
    ...(lane === 0 ? trees : []),
    { name: 'bush', at: 10 + ((lane * 37) % 70) },
    { name: 'flower', at: 6 + ((lane * 53 + 30) % 80) },
    { name: 'flower', at: 6 + ((lane * 29 + 62) % 80) },
  ];
}

/**
 * One player's lane, a strip of meadow with the flag post at its far end. Their avatar runs along it while their taps
 * keep coming, kicking up dust at each step, and stands as far along as their share of the leader's taps; whoever is
 * ahead carries the flag.
 */
function Racer({ player, lane, taps, most, leads, now }: { player: Player; lane: number; taps: number; most: number; leads: boolean; now: () => number }) {
  const tappedAt = useRef(-Infinity);
  useEffect(() => {
    if (taps > 0) tappedAt.current = now();
  }, [taps, now]);
  const running = now() - tappedAt.current < RUN_MS;
  const dust = useEffects<{ x: number; y: number }>();
  return (
    <li style={{ '--player': player.color } as React.CSSProperties} data-testid="cu-racer">
      <span className="cu__name">
        {player.glyph} {player.name}
      </span>
      <span className="cu__lane">
        <span className="cu__course">
          {plants(lane).map((plant) => (
            <Decor key={`${plant.name}${plant.at}`} {...plant} />
          ))}
          <Decor name="checkpoint" at={100} />
          <span className="cu__runner" style={{ left: `${(taps / most) * 100}%` }}>
            {dust.live.map(({ id, name, at }) => (
              <span key={id} className="cu__dust" style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}>
                <EffectSprite name={name} onDone={() => dust.end(id)} />
              </span>
            ))}
            <AvatarSprite
              className="cu__avatar"
              avatar={player.avatar}
              action={running ? 'runRight' : 'idle'}
              play
              attach={leads ? LEADER_FLAG : undefined}
              onEvent={(event, at) => {
                // A step lands on the far foot: `stepL` plants `footB`, `stepR` plants `footA`.
                if (event === 'stepL' || event === 'stepR') dust.start('dust', socketPosition(event === 'stepL' ? at.footB : at.footA));
              }}
              label={player.name}
            />
          </span>
        </span>
      </span>
      <span className="cu__count">{taps}</span>
    </li>
  );
}

export const countUpUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker();
    const t = now();
    const waiting = t < view.startsAt;
    const racers = players.filter((p) => p.id in view.taps);
    const most = Math.max(1, ...Object.values(view.taps));
    const ahead = racers.filter((p) => view.taps[p.id] === most);
    const leads = ahead.length === 1 ? ahead[0]!.id : null;
    return (
      <div className="cu">
        <p className="cu__clock">
          {waiting ? `Get ready… ${secondsLeft(view.startsAt, t)}` : `Tap! ${secondsLeft(view.endsAt, t)}`}
        </p>
        <ul className="cu__bars" style={{ '--rows': racers.length } as React.CSSProperties}>
          {racers.map((p, lane) => (
            <Racer key={p.id} player={p} lane={lane} taps={view.taps[p.id]!} most={most} leads={leads === p.id} now={now} />
          ))}
        </ul>
      </div>
    );
  },

  Pad({ view, send, now }) {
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
    const over = t >= view.endsAt;
    return (
      <GestureSurface
        className="cu-pad"
        disabled={waiting || over}
        onPress={() => {
          pending.current++;
          setLocal((n) => n + 1);
          navigator.vibrate?.(8);
        }}
      >
        <span className="cu-pad__count">{waiting ? secondsLeft(view.startsAt, t) : local}</span>
        {!waiting && !over && <CueSprite name="tap" className="cu-pad__cue" />}
        <span className="cu-pad__hint">{waiting ? 'Get ready…' : over ? 'Time!' : 'Tap anywhere, fast!'}</span>
      </GestureSurface>
    );
  },
};
