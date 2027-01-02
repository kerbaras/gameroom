import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useFit } from '@tapup/engine/client/fit';
import { EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { FALL_PX, FIELD, GROUND_PX, POINTS, VIEW_MS, drawnX, dropX, dropY, nightOf, type Drop, type Kind, type NightId } from './logic';
import { playCatch } from './sound';
import { SKY, creature, fixture, shipFrame, useGround, useShip, type Fixture } from './sprites';
import './star-scoop.css';

/** A row of score chips holds this many at any length of name: a fuller room caps each name's width. */
const ROW = 4;

/** A player's name on their score chip, in letters small enough for all of it to show. */
function Name({ name }: { name: string }) {
  return (
    <span className="ss__who" data-testid="ss-name" ref={useFit<HTMLSpanElement>(name)}>
      {name}
    </span>
  );
}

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
  night?: NightId;
  drops: Drop[];
  /** Round ms at which each drop a ship touched was touched, by its index. */
  caught: Record<number, number>;
  ships: Ships;
}
type Ships = Record<string, { x: number; lift: number; score: number; last: Hit | null }>;
const KINDS: Kind[] = ['star', 'gold', 'rock'];
const EFFECT = { star: 'spark', gold: 'burst', rock: 'impact' } as const;
/** How long a catch or a crash stays on screen. */
const FLASH_MS = 700;
/** How far up a drop is drawn before it reaches the line, in falls: enough for a screen taller than the art was sized for. */
const ABOVE = 2;
/**
 * The TV shows the round this long ago: a view and a little more. Every ship is then drawn between two places the server
 * had it, never ahead of it on a guess, so a ship touches a drop on the TV exactly when it did on the server.
 */
const BEHIND_MS = VIEW_MS + 20;
/** The fastest a ship is drawn changing rows, in px a second, and the most of a late frame that is drawn at once. */
const RISE = 360;
const FRAME_MS = 20;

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

export const starScoopUi: GameUi<TvView> = {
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

    // The views the picture is drawn between, oldest first: the last one at or before the moment shown, and those after it.
    const views = useRef<Array<{ t: number; ships: Ships }>>([]).current;
    if (views.at(-1)?.t !== view.t) views.push({ t: view.t, ships: view.ships });
    /** Ms into the round that the TV is showing. */
    const shown = over ? at : at - BEHIND_MS;
    while (views.length > 1 && views[1]!.t <= shown) views.shift();
    const [from, to = from] = views as [(typeof views)[number], (typeof views)[number]?];
    const part = to.t > from.t ? Math.min(Math.max(0, (shown - from.t) / (to.t - from.t)), 1) : 1;
    const between = (id: string, of: 'x' | 'lift') => {
      const [a, b] = [(from.ships[id] ?? to.ships[id] ?? view.ships[id]!)[of], (to.ships[id] ?? view.ships[id]!)[of]];
      return a + (b - a) * part;
    };
    /** Each ship's score and last touch as of the moment shown. */
    const then = (id: string) => {
      // The view after holds nothing later than its last touch, so once that is shown the whole of it is.
      const next = to.ships[id];
      return next?.last && next.last.at <= shown ? next : (from.ships[id] ?? view.ships[id]!);
    };

    // A frame that came late does not show as a jump: the picture makes the distance up over the next ones.
    const drawn = useRef({ at, x: {} as Record<string, number>, lift: {} as Record<string, number> }).current;
    const secs = Math.min(Math.max(0, at - drawn.at), FRAME_MS) / 1000;
    const shipX = Object.fromEntries(pilots.map((p) => [p.id, drawnX(drawn.x[p.id] ?? between(p.id, 'x'), between(p.id, 'x'), at - drawn.at)]));
    const shipLift = Object.fromEntries(
      pilots.map((p) => {
        const to = between(p.id, 'lift');
        const was = drawn.lift[p.id] ?? to;
        return [p.id, was + Math.min(Math.max(to - was, -RISE * secs), RISE * secs)];
      }),
    );
    Object.assign(drawn, { at, x: shipX, lift: shipLift });

    /** The catch or crash a ship is still showing. */
    const hitOn = (p: Player): Hit | null => {
      const { last } = then(p.id);
      return last && last.at <= shown && shown - last.at < FLASH_MS ? last : null;
    };

    // Only what is on screen is drawn. Each drop falls on its own CSS animation, started in the past by exactly as much
    // as the drop is already under way. A drop is gone the moment a ship touched it, and only then: the server says
    // which were touched and when, and the TV plays the effect and the sound when the moment it is showing gets there.
    const sounded = useRef(new Set<number>()).current;
    const { fallMs } = nightOf(view.night);
    const falling = view.drops.flatMap((drop, i) => {
      const lands = drop[2];
      if (shown < lands - ABOVE * fallMs) return [];
      const caughtAt = view.caught[i] !== undefined && view.caught[i] <= shown ? view.caught[i] : undefined;
      if (caughtAt === undefined ? dropY(drop, shown, fallMs) > GROUND_PX : shown - caughtAt >= FLASH_MS) return [];
      const kind = KINDS[drop[1]]!;
      if (caughtAt !== undefined && !sounded.has(i)) {
        sounded.add(i);
        playCatch(kind);
      }
      return [{ i, drop, kind, lands, caughtAt }];
    });

    return (
      <div className="ss" data-testid="ss-night" data-night={view.night ?? 'clear'} style={vars({ '--field': FIELD, '--fall': FALL_PX, '--above': ABOVE, '--ground': GROUND_PX, '--sky': `url("${SKY}")` })}>

        <header className="ss__hud">
          <ul className="ss__scores" data-crowd={pilots.length > ROW || undefined}>
            {pilots.map((p) => (
              <li key={p.id} style={vars({ '--player': p.color })}>
                <AvatarSprite className="ss__face" avatar={p.avatar} label="" />
                <Name name={p.name} />
                <span className="ss__score">{then(p.id).score}</span>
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
                style={vars({ '--x': dropX(d.drop), '--ms': `${fallMs}ms` })}
                // The delay is fixed when the drop appears; later renders must not restart the fall.
                ref={(el) => {
                  if (el && !el.dataset.delay) {
                    el.dataset.delay = '1';
                    el.style.animationDelay = `${Math.round(view.startsAt + d.lands - ABOVE * fallMs + BEHIND_MS - now())}ms`;
                  }
                }}
              >
                <DropArt kind={d.kind} ms={still ? 0 : t} />
              </span>
            ) : (
              // The drop itself is gone: its effect plays where the ship touched it.
              <span key={`fx${d.i}`} className={`ss__pop ss__pop--${d.kind}`} style={vars({ '--x': dropX(d.drop), '--y': dropY(d.drop, d.caughtAt, fallMs) })}>
                <EffectSprite className="ss__fx" name={EFFECT[d.kind]} />
              </span>
            ),
          )}

          {pilots.map((p) => {
            const hit = hitOn(p);
            const lift = shipLift[p.id]!;
            return (
              <div
                key={p.id}
                className={`ss__ship${hit ? ` ss__ship--${hit.kind === 'rock' ? 'crash' : 'catch'}` : ''}`}
                // The lower of two ships is in front, so its pilot shows against the hull of the one above.
                style={vars({ '--player': p.color, '--x': shipX[p.id]!, '--lift': lift, '--back': Math.round(lift) })}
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
