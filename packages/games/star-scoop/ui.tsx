import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { FALL_MS, FALL_PX, FIELD, GROUND_PX, POINTS, ROW_PX, SPEED, dropX, dropY, steered, touches, type Drop, type Kind } from './logic';
import { playCatch } from './sound';
import { SKY, creature, fixture, shipFrame, useGround, useShip, type Fixture } from './sprites';
import './star-scoop.css';

interface Hit {
  /** Ms into the round. */
  at: number;
  kind: Kind;
  /** What it did to the score: a rock takes nothing from a ship that has nothing. */
  points: number;
}
interface TvView {
  startsAt: number;
  playUntil: number;
  /** Round ms the ships are shown at. */
  t: number;
  drops: Drop[];
  /** Round ms at which each drop a ship touched was touched, by its index. */
  caught: Record<number, number>;
  ships: Record<string, { x: number; dir: number; lift: number; score: number; last: Hit | null }>;
}
const KINDS: Kind[] = ['star', 'gold', 'rock'];
const EFFECT = { star: 'spark', gold: 'burst', rock: 'impact' } as const;
/** How long a catch or a crash stays on screen. */
const FLASH_MS = 700;
/** How far up a drop is drawn before it reaches the line, in falls: enough for a screen taller than the art was sized for. */
const ABOVE = 2;
/** The TV flies a ship on from the last view for this long at most; past it the views have stopped coming. */
const AHEAD_MS = 250;
/** How much faster than a ship flies its picture closes on where the ship is, after a steer that arrived late moved it. */
const CATCH_UP = 1.6;
/** A touch the TV sees is shown at once and waits this long for the server to say the same. */
const UNCONFIRMED_MS = 500;

/** Re-renders every frame, for what moves smoothly. */
function useFrames(): void {
  const [, draw] = useState(0);
  useEffect(() => {
    let frame = requestAnimationFrame(function next() {
      draw((n) => n + 1);
      frame = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
}

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
const signed = (points: number) => (points > 0 ? `+${points}` : `−${-points}`);
const vars = (v: Record<string, string | number>) => v as CSSProperties;

/** What stands on the moon under the ships, by how far across the screen it is (0 to 100). */
const SCENERY: Array<[at: number, what: 'crystal' | Fixture]> = [
  [5, 'crystal'],
  [19, 'rock'],
  [34, 'lantern'],
  [57, 'oreVein'],
  [73, 'crystal'],
  [91, 'rock'],
];

/** A star, a gem or a boulder, as it falls and as the legend shows it. */
function DropArt({ kind, ms }: { kind: Kind; ms: number }) {
  if (kind === 'rock') return <span className="ss__art ss__art--rock" style={creature('boulder', ms)} />;
  return <PropSprite className={`ss__art ss__art--${kind}`} name={kind === 'star' ? 'sunStar' : 'gem'} play />;
}

/** The kit's starfighter in the pilot's colour: the wings behind the pilot, the hull in front. */
function Ship({ player, action, frame, bob }: { player: Player; action: 'stun' | 'dance' | 'wave' | 'idle'; frame: number; bob: number }) {
  const art = useShip(player.avatar.color);
  const layer = (url: string | undefined) => (url ? { backgroundImage: `url("${url}")`, backgroundPositionX: `${(frame / 7) * 100}%` } : undefined);
  return (
    <span className="ss__hull" style={vars({ '--bob': bob })}>
      <span className="ss__layer" style={layer(art?.rear)} />
      <AvatarSprite className="ss__pilot" avatar={player.avatar} action={action} play label={player.name} />
      <span className="ss__layer" style={layer(art?.front)} />
    </span>
  );
}

export const starScoopUi: GameUi<never, TvView> = {
  Tv({ view, players, now }) {
    useFrames();
    const t = now();
    /** Ms into the round. */
    const at = t - view.startsAt;
    const waiting = at < 0;
    const over = t >= view.playUntil;
    const ground = useGround();
    // The ships bob on the kit's own frames; with reduced motion they hold still.
    const still = useRef(window.matchMedia('(prefers-reduced-motion: reduce)').matches).current;
    const { frame, bob } = shipFrame(still ? 0 : t);
    const pilots = players.filter((p) => p.id in view.ships);

    // Each ship is drawn where it is now: flown on from the last view the way it was going. A steer that reached the
    // server late moves the ship at once; its picture catches up quickly instead of jumping.
    const drawn = useRef({ at, x: {} as Record<string, number> }).current;
    const flown = (CATCH_UP * SPEED * Math.max(0, at - drawn.at)) / 1000;
    const shipX = Object.fromEntries(
      pilots.map((p) => {
        const { x, dir } = view.ships[p.id]!;
        const to = over ? x : steered(x, dir, Math.min(Math.max(0, at - view.t), AHEAD_MS));
        const from = drawn.x[p.id] ?? to;
        return [p.id, from + Math.min(flown, Math.max(-flown, to - from))];
      }),
    );
    drawn.at = at;
    drawn.x = shipX;

    // A drop is gone the moment a ship touches it. The TV sees the touch as it happens and the server confirms it a
    // moment later; a touch it does not confirm is taken back.
    const seen = useRef(new Map<number, number>()).current;
    const sounded = useRef(new Set<number>()).current;
    for (const [i, since] of seen) if (i in view.caught || at - since > UNCONFIRMED_MS) seen.delete(i);
    /** The catch or crash a ship is still showing. */
    const hitOn = (p: Player): Hit | null => {
      const { last } = view.ships[p.id]!;
      return last && at - last.at < FLASH_MS ? last : null;
    };

    // Only what is on screen is drawn. Each drop falls on its own CSS animation, started in the past
    // by exactly as much as the drop is already under way, so it is where the server has it.
    const falling = view.drops.flatMap((drop, i) => {
      const lands = drop[2];
      if (at < lands - ABOVE * FALL_MS || dropY(drop, at) > GROUND_PX + (i in view.caught || seen.has(i) ? (FLASH_MS * FALL_PX) / FALL_MS : 0)) return [];
      if (!(i in view.caught) && !seen.has(i) && !waiting && !over && dropY(drop, at) < GROUND_PX) {
        if (pilots.some((p) => touches(shipX[p.id]!, view.ships[p.id]!.lift, drop, at))) seen.set(i, at);
      }
      const caughtAt = view.caught[i] ?? seen.get(i);
      const kind = KINDS[drop[1]]!;
      if (caughtAt !== undefined && !sounded.has(i)) {
        sounded.add(i);
        playCatch(kind);
      }
      return [{ i, drop, kind, lands, caughtAt }];
    });

    return (
      <div className="ss" style={vars({ '--field': FIELD, '--fall': FALL_PX, '--above': ABOVE, '--ground': GROUND_PX, '--sky': `url("${SKY}")` })}>

        <header className="ss__hud">
          <ul className="ss__scores">
            {pilots.map((p) => (
              <li key={p.id} style={vars({ '--player': p.color })}>
                <AvatarSprite className="ss__face" avatar={p.avatar} label="" />
                <span className="ss__who">{p.name}</span>
                <span className="ss__score">{view.ships[p.id]!.score}</span>
              </li>
            ))}
          </ul>
          <span className="ss__clock">{waiting ? '' : secondsLeft(view.playUntil, t)}</span>
        </header>

        <div className="ss__field">
          {falling.map((d) =>
            d.caughtAt === undefined ? (
              <span
                key={d.i}
                className={`ss__drop ss__drop--${d.kind}`}
                style={vars({ '--x': dropX(d.drop), '--ms': `${FALL_MS}ms` })}
                // The delay is fixed when the drop appears; later renders must not restart the fall.
                ref={(el) => {
                  if (el && !el.dataset.delay) {
                    el.dataset.delay = '1';
                    el.style.animationDelay = `${Math.round(view.startsAt + d.lands - ABOVE * FALL_MS - now())}ms`;
                  }
                }}
              >
                <DropArt kind={d.kind} ms={still ? 0 : t} />
              </span>
            ) : (
              // The drop itself is gone: its effect plays where the ship touched it.
              at - d.caughtAt < FLASH_MS && (
                <span key={`fx${d.i}`} className={`ss__pop ss__pop--${d.kind}`} style={vars({ '--x': dropX(d.drop), '--y': dropY(d.drop, d.caughtAt) })}>
                  <EffectSprite className="ss__fx" name={EFFECT[d.kind]} />
                </span>
              )
            ),
          )}

          {pilots.map((p) => {
            const ship = view.ships[p.id]!;
            const hit = hitOn(p);
            return (
              <div
                key={p.id}
                className={`ss__ship${hit ? ` ss__ship--${hit.kind === 'rock' ? 'crash' : 'catch'}` : ''}`}
                // The lower of two ships is in front, so its pilot shows against the hull of the one above.
                style={vars({ '--player': p.color, '--x': shipX[p.id]!, '--lift': ship.lift, '--row': Math.round(ship.lift / ROW_PX) })}
              >
                {!!hit?.points && (
                  <span key={hit.at} className="ss__points">
                    {signed(hit.points)}
                  </span>
                )}
                <Ship player={p} action={hit ? (hit.kind === 'rock' ? 'stun' : 'dance') : waiting ? 'wave' : 'idle'} frame={frame} bob={bob} />
                {hit?.kind === 'rock' && <EffectSprite className="ss__fx ss__fx--stun" name="stun" />}
              </div>
            );
          })}
        </div>

        <div className="ss__ground" style={ground && vars({ '--top': `url("${ground.top}")`, '--under': `url("${ground.under}")` })}>
          {SCENERY.map(([at, what]) => (
            <span
              key={at}
              className={`ss__scenery ss__scenery--${what === 'crystal' ? 'life' : 'fixture'}`}
              style={{ left: `${at}%`, ...(what === 'crystal' ? creature(what, still ? 0 : t) : fixture(what, still ? 0 : t)) }}
            />
          ))}
        </div>

        {waiting && (
          <div className="ss__banner">
            <p className="ss__count">{secondsLeft(view.startsAt, t)}</p>
            <ul className="ss__legend">
              {KINDS.map((kind) => (
                <li key={kind}>
                  <span className="ss__drop-box">
                    <DropArt kind={kind} ms={0} />
                  </span>
                  {signed(POINTS[kind])}
                </li>
              ))}
            </ul>
          </div>
        )}
        {over && (
          <div className="ss__banner">
            <p className="ss__count">Time!</p>
          </div>
        )}
      </div>
    );
  },
};
