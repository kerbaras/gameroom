import { useEffect, useLayoutEffect, useRef } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Player } from '@tapup/shared/protocol';
import { AvatarSprite, socketPosition } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import { FIXTURES, type Fixture } from './kit';
import { along } from './track';
import './count-up.css';

interface TvView {
  startsAt: number;
  endsAt: number;
  taps: Record<string, number>;
}

/**
 * How long after their last tap a player's avatar keeps running: longer than the gap between the taps of a slow,
 * steady thumb, which reach the TV in batches, so it does not stop and start between them.
 */
const RUN_MS = 800;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));


/** A fixture of the kit standing on a lane's grass, `at` percent of the way along it. */
function Decor({ name, at }: { name: Fixture; at: number }) {
  return <span className="cu__decor" data-fixture={name} style={{ left: `${at}%`, '--fixture': FIXTURES.indexOf(name) } as React.CSSProperties} />;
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

/** A player's name in their pill, in letters small enough for all of it to show. */
function Name({ player }: { player: Player }) {
  const pill = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = pill.current!;
    const fit = () => {
      el.style.removeProperty('--fit');
      // The padding does not shrink with the letters, and letters do not shrink exactly in step: once more if still cut.
      const padding = parseFloat(getComputedStyle(el).paddingLeft) * 2;
      for (let scale = 1, pass = 0; el.scrollWidth > el.clientWidth && pass < 3; pass++) {
        scale *= (el.clientWidth - padding) / (el.scrollWidth - padding);
        el.style.setProperty('--fit', String(scale));
      }
    };
    fit();
    // The pill's size follows the screen's and the number of rows.
    const resized = new ResizeObserver(fit);
    resized.observe(el);
    return () => resized.disconnect();
  }, [player.name, player.glyph]);
  return (
    <span className="cu__name" ref={pill}>
      {player.glyph} {player.name}
    </span>
  );
}

/**
 * One player's lane, a strip of meadow with the flag post at its far end. Their avatar runs along it while their taps
 * keep coming, kicking up dust at each step, and stands as far along as their taps have carried them, never past a spot
 * just short of the post; whoever is ahead flies the flag from their back.
 */
function Racer({ player, lane, taps, most, leads, now }: { player: Player; lane: number; taps: number; most: number; leads: boolean; now: () => number }) {
  const tappedAt = useRef(-Infinity);
  // The taps already made when this TV first shows the lane are not a tap seen now: a reloaded TV starts at rest.
  const seen = useRef(taps);
  useEffect(() => {
    if (taps > seen.current) tappedAt.current = now();
    seen.current = taps;
  }, [taps, now]);
  const running = now() - tappedAt.current < RUN_MS;
  const dust = useEffects<{ x: number; y: number }>();
  return (
    <li style={{ '--player': player.color } as React.CSSProperties} data-testid="cu-racer" data-running={running}>
      <Name player={player} />
      <span className="cu__lane">
        <span className="cu__course">
          {plants(lane).map((plant) => (
            <Decor key={`${plant.name}${plant.at}`} {...plant} />
          ))}
          <Decor name="checkpoint" at={100} />
          <span className="cu__runner" style={{ '--along': along(taps, most) } as React.CSSProperties}>
            {dust.live.map(({ id, name, at }) => (
              <span key={id} className="cu__dust" style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}>
                <EffectSprite name={name} onDone={() => dust.end(id)} />
              </span>
            ))}
            {leads && (
              <span className="cu__flag" data-testid="cu-flag">
                <PropSprite name="flag" play />
              </span>
            )}
            <AvatarSprite
              className="cu__avatar"
              avatar={player.avatar}
              action={running ? 'runRight' : 'idle'}
              play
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

export const countUpUi: GameUi<never, TvView> = {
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
          {waiting ? `Get ready… ${secondsLeft(view.startsAt, t)}` : t < view.endsAt ? `Tap! ${secondsLeft(view.endsAt, t)}` : 'Finish!'}
        </p>
        <ul className="cu__bars" style={{ '--rows': racers.length } as React.CSSProperties}>
          {racers.map((p, lane) => (
            <Racer key={p.id} player={p} lane={lane} taps={view.taps[p.id]!} most={most} leads={leads === p.id} now={now} />
          ))}
        </ul>
      </div>
    );
  },
};
