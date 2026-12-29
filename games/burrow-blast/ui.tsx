import { memo, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { GameUi, Player } from '../../shared/game-sdk';
import { AvatarSprite } from '../../client/avatar';
import { useTicker } from '../../client/clock';
import { EffectSprite } from '../../client/sprites';
import type { Action } from '../../shared/avatar';
import type { Effect } from '../../shared/sprites';
import { HEIGHT, MAX_HP, MAX_POWER, MIN_POWER, SAMPLE_MS, STEP, WIDTH, type burrowBlast } from './logic';
import { FIXTURES, FIXTURE_FRAME_MS, GEAR_FRAME_MS, PIXEL, TILE, TILES, TURF, gearOf, type Gear, type Sheet } from './sprites';
import './burrow-blast.css';

type TvView = ReturnType<typeof burrowBlast.tvView>;
type PadView = ReturnType<typeof burrowBlast.padView>;
type Input = { angle: number; power: number; fire: boolean };
type Aim = { angle: number; power: number };

/** The aim dial's own coordinates: the player's avatar, `me` wide, stands at (x, y) and full power reaches `reach` away. */
const DIAL = { width: 240, height: 150, x: 120, y: 128, reach: 112, me: 52 };

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
const rad = (angle: number) => (angle * Math.PI) / 180;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function windLabel(wind: number): string {
  const strength = Math.round(Math.abs(wind) * 10);
  if (strength === 0) return 'No wind';
  return wind < 0 ? `◀ Wind ${strength}` : `Wind ${strength} ▶`;
}

/** Where the shot is `t` ms into its flight, in world units. */
function shotAt(shot: NonNullable<TvView['shot']>, t: number): { x: number; y: number } {
  const last = shot.path.length / 2 - 1;
  const at = (i: number) => ({ x: shot.path[i * 2]!, y: shot.path[i * 2 + 1]! });
  const i = Math.min(Math.floor(t / SAMPLE_MS), last - 1);
  const from = i * SAMPLE_MS;
  const to = i === last - 1 ? shot.ms : from + SAMPLE_MS;
  const f = to > from ? clamp((t - from) / (to - from), 0, 1) : 1;
  const a = at(i);
  const b = at(i + 1);
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}

/** Which way the shot points `t` ms into its flight, in degrees clockwise on screen. */
function heading(shot: NonNullable<TvView['shot']>, t: number): number {
  const a = shotAt(shot, Math.max(0, t - 40));
  const b = shotAt(shot, t + 40);
  return (Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI;
}

/** The edge of a player's avatar on the TV, in world units, and how far above its feet it throws from. */
const AVATAR = 22;
const GRIP = 8;
/** How far to the firing side a launcher's grip and a lobbed weapon are held, clear of the face; and the size of a shot's pixel in the air, big enough to follow. */
const HAND = [9, 10] as const;
/** A launcher pointing up slides this much further out, so its barrel stands beside the head. */
const STEEP = 5;
/** From a launcher's grip to the mouth of its barrel. */
const BARREL = 20;
const SHOT = 0.7;

/** What a player's avatar is doing: it reacts to its own turn, shot, hits and the result. */
function actionOf(view: TvView, m: TvView['moles'][number]): Action {
  if (m.out !== null) return 'down';
  if (view.phase === 'done') return view.winner === m.id ? 'win' : 'idle';
  if (view.phase === 'boom') return view.blast?.hits.some((h) => h.id === m.id) ? 'hit' : 'idle';
  if (view.turn !== m.id) return 'idle';
  return view.phase === 'flight' ? 'throw' : 'ready';
}

/** One frame of a kit sheet, its pivot at (0, 0) of the group it is drawn in. `scale` is units per kit pixel. */
function Frame({ sheet, frame, scale = PIXEL }: { sheet: Sheet; frame: number; scale?: number }) {
  const [w, h] = sheet.cell;
  const shown = ((Math.floor(frame) % sheet.frames) + sheet.frames) % sheet.frames;
  return (
    <svg x={-sheet.pivot[0] * scale} y={-sheet.pivot[1] * scale} width={w * scale} height={h * scale} viewBox={`${shown * w} 0 ${w} ${h}`}>
      <image className="bb__pixels" href={sheet.href} width={sheet.frames * w} height={h} />
    </svg>
  );
}

/**
 * A player's weapon in their hand, drawn around the grip. A launcher points along `aim`; the rest are held up on the
 * side the shot will leave from. `fired` is how long ago it went off, in ms, or null while it is only held.
 */
function Held({ gear, aim, fired, now, scale }: { gear: Gear; aim: number; fired: number | null; now: number; scale?: number }) {
  const left = aim > 90;
  const frame = fired === null ? Math.floor(now / 320) % 3 : Math.min(7, 3 + Math.floor(fired / GEAR_FRAME_MS));
  const pose = gear.launcher ? `rotate(${-aim})${left ? ' scale(1 -1)' : ''}` : left ? 'scale(-1 1)' : '';
  return (
    <g transform={pose} data-testid="bb-gear" data-gear={gear.name}>
      <Frame sheet={gear.held} frame={frame} scale={scale} />
    </g>
  );
}

/** A kit effect centred on (x, y), `size` world units to an avatar-sized cell. It plays once and is gone. */
function Fx({ name, x, y, size }: { name: Effect; x: number; y: number; size: number }) {
  return (
    <foreignObject className="bb__fx" x={x - size / 2} y={y - size / 2} width={size} height={size}>
      <EffectSprite name={name} />
    </foreignObject>
  );
}

/** Where a shot leaves a player: the mouth of a launcher's barrel, or the hand that lobbed it. */
function muzzle(m: { seat: number; x: number; y: number }, aim: number): { x: number; y: number } {
  const side = aim > 90 ? -1 : 1;
  const top = HEIGHT - m.y - GRIP;
  if (!gearOf(m.seat).launcher) return { x: m.x + side * HAND[1], y: top - 4 };
  const grip = m.x + side * (HAND[0] + STEEP * Math.sin(rad(aim)));
  return { x: grip + Math.cos(rad(aim)) * BARREL, y: top - Math.sin(rad(aim)) * BARREL };
}

/** Where the scenery stands, in world units from the left. It rides the ground down as craters open under it. */
const SCENERY: readonly (readonly [keyof typeof FIXTURES, number])[] = [
  ['oak', 22], ['flower', 50], ['bush', 78], ['mushroom', 104], ['spruce', 132], ['rock', 160],
  ['flower', 186], ['sign', 210], ['bush', 238], ['oak', 268], ['mushroom', 296],
];
/** The drop across a fixture's footing, in world units, past which it is gone. */
const CLIFF = 9;
const CLOUDS = [
  { x: 40, y: 58, drift: 70 },
  { x: 214, y: 78, drift: 96 },
] as const;

/** The ground: the kit's meadow dirt under a cap of its grass, cut column by column to the heightmap. */
const Ground = memo(function Ground({ terrain }: { terrain: readonly number[] }) {
  const top = (i: number) => Math.round((HEIGHT - terrain[i]!) / PIXEL) * PIXEL;
  const outline = terrain.map((_, i) => `${i * STEP - STEP / 2},${top(i)} ${i * STEP + STEP / 2},${top(i)}`).join(' ');
  return (
    <g data-testid="bb-ground">
      <polygon points={`${-STEP},${HEIGHT} ${outline} ${WIDTH + STEP},${HEIGHT}`} fill="url(#bb-dirt)" />
      <polygon points={`${-STEP},${HEIGHT} ${outline} ${WIDTH + STEP},${HEIGHT}`} fill="url(#bb-deep)" />
      {terrain.map((_, i) => (
        <svg
          key={i}
          x={i * STEP - STEP / 2}
          y={top(i) - PIXEL}
          width={STEP}
          height={TURF.height * PIXEL}
          viewBox={`${((i * STEP) / PIXEL) % TURF.width} 0 ${STEP / PIXEL} ${TURF.height}`}
        >
          <image className="bb__pixels" href={TILES.turf} width={TURF.width} height={TURF.height} />
        </svg>
      ))}
    </g>
  );
});

function Scene({ view, players, now }: { view: TvView; players: Map<string, Player>; now: number }) {
  // The server only shows the barrel while aiming; the launcher keeps that angle through its own shot and blast.
  const lastAim = useRef<{ id: string; angle: number } | null>(null);
  if (view.aim && view.turn) lastAim.current = { id: view.turn, angle: view.aim.angle };
  const flown = view.shot ? now - view.shot.t0 : -1;
  const flying = view.shot && flown >= 0 ? shotAt(view.shot, flown) : null;
  const hits = new Map(view.blast?.hits.map((h) => [h.id, h.damage]));
  const shake = view.blast?.kind === 'boom' ? 'bb__world bb__world--shake' : 'bb__world';
  const shooter = view.moles.find((m) => m.id === view.turn);
  const sway = now / FIXTURE_FRAME_MS;
  const col = (x: number) => clamp(Math.round(x / STEP), 0, view.terrain.length - 1);
  return (
    <svg className="bb__scene" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} data-testid="bb-scene">
      <defs>
        <linearGradient id="bb-deep" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.45" stopColor="#2a1245" stopOpacity="0" />
          <stop offset="1" stopColor="#2a1245" stopOpacity="0.55" />
        </linearGradient>
        {(['dirt', 'sea', 'surf'] as const).map((id) => (
          <pattern key={id} id={`bb-${id}`} width={TILE} height={TILE} patternUnits="userSpaceOnUse">
            <image className="bb__pixels" href={{ dirt: TILES.ground, sea: TILES.water, surf: TILES.surf }[id]} width={TILE} height={TILE} />
          </pattern>
        ))}
      </defs>
      <image className="bb__pixels" href={TILES.background} width={WIDTH} height={HEIGHT} preserveAspectRatio="xMidYMid slice" />
      {CLOUDS.map((c) => (
        <g key={c.x} className="bb__cloud" style={{ animationDuration: `${c.drift}s` }}>
          <g transform={`translate(${c.x} ${c.y})`}>
            <Frame sheet={FIXTURES.cloud} frame={sway / 2} />
          </g>
        </g>
      ))}

      <g key={`world-${view.blast?.n}`} className={shake}>
        {SCENERY.map(([name, x]) => {
          const under = [view.terrain[col(x - 3)]!, view.terrain[col(x)]!, view.terrain[col(x + 3)]!];
          const base = Math.min(...under);
          // Nothing grows under the sea, where somebody is standing, or on ground a blast has left too broken to stand on.
          const room = FIXTURES[name] === FIXTURES.oak || FIXTURES[name] === FIXTURES.spruce ? 26 : 14;
          if (base <= view.water + 2 || Math.max(...under) - base > CLIFF || view.moles.some((m) => Math.abs(m.x - x) < room)) return null;
          return (
            <g key={x} transform={`translate(${x} ${HEIGHT - base + 1})`}>
              <Frame sheet={FIXTURES[name]} frame={sway + x} />
            </g>
          );
        })}
        <Ground terrain={view.terrain} />

        {view.moles.map((m) => {
          const player = players.get(m.id);
          const color = player?.color ?? '#fff';
          const hasTurn = view.turn === m.id && view.phase !== 'boom';
          const mine = view.turn === m.id;
          const aim = mine && lastAim.current?.id === m.id ? lastAim.current.angle : m.x < WIDTH / 2 ? 20 : 160;
          const top = HEIGHT - m.y;
          const damage = hits.get(m.id);
          const gear = gearOf(m.seat);
          // What is lobbed leaves the hand; a launcher stays and kicks.
          const fired = mine && view.phase !== 'aim';
          if (m.out === 'drowned') {
            return (
              <g key={m.id} transform={`translate(${m.x} ${HEIGHT - view.water + 3})`} data-testid="bb-buoy">
                <g className="bb__buoy">
                  <Frame sheet={FIXTURES.buoy} frame={sway + m.seat} />
                </g>
              </g>
            );
          }
          return (
            <g key={m.id} transform={`translate(${m.x} ${top})`} data-testid="bb-mole">
              {hasTurn &&
                view.aim &&
                [0.25, 0.5, 0.75, 1].map((f) => {
                  const reach = 19 + view.aim!.power * 0.3 * f;
                  return <rect key={f} className="bb__aim" fill={color} width={1.5 + f} height={1.5 + f} x={Math.cos(rad(aim)) * reach - 1} y={-GRIP - Math.sin(rad(aim)) * reach - 1} />;
                })}
              {player && (
                <foreignObject x={-AVATAR / 2} y={-AVATAR} width={AVATAR} height={AVATAR} opacity={m.out === null ? 1 : 0.55}>
                  <AvatarSprite className="bb__avatar" avatar={player.avatar} action={actionOf(view, m)} play label={player.name} />
                </foreignObject>
              )}
              {m.out === null && view.phase !== 'done' && !(fired && !gear.launcher) && (
                <g transform={`translate(${(aim > 90 ? -1 : 1) * (gear.launcher ? HAND[0] + STEEP * Math.sin(rad(aim)) : HAND[1])} ${-GRIP})`}>
                  <Held gear={gear} aim={aim} fired={fired ? Math.max(0, flown) : null} now={mine ? now : 0} />
                </g>
              )}
              {m.out === null && (
                <g transform={`translate(0 ${-AVATAR})`}>
                  <text className="bb__hp" y={-4.5} fill={color}>
                    {m.hp}
                  </text>
                  <rect className="bb__bar" x={-8} y={-3} width={16} height={3} />
                  <rect x={-7} y={-2} width={(14 * m.hp) / MAX_HP} height={1} fill={color} />
                  {view.turn === m.id && view.phase === 'aim' && <path className="bb__pointer" d="M-4 -20 H4 V-18 H2 V-16 H1 V-14 H-1 V-16 H-2 V-18 H-4 Z" fill={color} />}
                </g>
              )}
              {damage !== undefined && <Fx key={`hit-${view.blast!.n}`} name="pop" x={0} y={-AVATAR / 2} size={AVATAR * 1.2} />}
              {view.phase === 'done' && view.winner === m.id && <Fx name="confetti" x={0} y={-AVATAR} size={AVATAR * 1.6} />}
              {damage !== undefined && (
                <text key={view.blast!.n} className="bb__damage" y={-AVATAR - 13}>
                  -{damage}
                </text>
              )}
            </g>
          );
        })}

        <g className="bb__water" style={{ transform: `translateY(${HEIGHT - view.water}px)` }}>
          <rect y={TILE - 1} width={WIDTH} height={HEIGHT} fill="url(#bb-sea)" />
          <rect className="bb__surf" x={-TILE} width={WIDTH + TILE * 2} height={TILE} fill="url(#bb-surf)" />
        </g>
      </g>

      {view.shot && shooter && flown >= 0 && (
        <Fx key={`fire-${view.shot.t0}`} name={gearOf(shooter.seat).launcher ? 'spark' : 'dust'} {...muzzle(shooter, lastAim.current?.angle ?? 90)} size={16} />
      )}
      {flying &&
        shooter &&
        [3, 2, 1].map((back) => {
          const at = shotAt(view.shot!, Math.max(0, flown - back * 45));
          return <rect key={back} className="bb__trail" x={at.x - 1} y={HEIGHT - at.y - 1} width={2.5 - back * 0.5} height={2.5 - back * 0.5} />;
        })}
      {flying && shooter && (
        <g
          transform={`translate(${flying.x} ${HEIGHT - flying.y})${gearOf(shooter.seat).launcher ? ` rotate(${heading(view.shot!, flown)})` : ''}`}
          data-testid="bb-shot"
          data-gear={gearOf(shooter.seat).name}
        >
          <Frame sheet={gearOf(shooter.seat).shot} frame={flown / GEAR_FRAME_MS} scale={SHOT} />
        </g>
      )}
      {view.blast?.kind === 'boom' && (
        <g key={view.blast.n} data-testid="bb-blast">
          <Fx name="landing" x={view.blast.x} y={HEIGHT - view.blast.y + 2} size={40} />
          <Fx name="smoke" x={view.blast.x} y={HEIGHT - view.blast.y - 10} size={40} />
          <Fx name="impact" x={view.blast.x} y={HEIGHT - view.blast.y} size={46} />
        </g>
      )}
      {view.blast?.kind === 'splash' && (
        <g key={view.blast.n} data-testid="bb-blast">
          <Fx name="ripple" x={view.blast.x} y={HEIGHT - view.blast.y} size={26} />
          <Fx name="splash" x={view.blast.x} y={HEIGHT - view.blast.y - 5} size={26} />
        </g>
      )}
    </svg>
  );
}

function tvStatus(view: TvView, players: Map<string, Player>, now: number) {
  const name = (id: string | null) => (id === null ? undefined : players.get(id));
  const current = name(view.turn);
  const who = <b>{current?.name}</b>;
  if (view.phase === 'done') {
    const winner = name(view.winner);
    return winner ? (
      <>
        <b>{winner.name}</b> wins!
      </>
    ) : (
      'Nobody made it out!'
    );
  }
  if (view.phase === 'aim') return <>{who}, take aim · {secondsLeft(view.deadline, now)}</>;
  if (view.phase === 'flight') return <>{who} fires!</>;
  const out = view.blast?.hits.filter((h) => view.moles.find((m) => m.id === h.id)?.out).map((h) => name(h.id)?.name) ?? [];
  if (out.length) return `${out.join(' and ')} ${out.length > 1 ? 'are' : 'is'} out!`;
  if (view.blast?.kind === 'splash') return 'Splash!';
  if (view.blast?.kind === 'gone') return 'Lost in the night sky.';
  return view.blast?.hits.length ? 'Direct hit!' : 'Just dirt.';
}

export const burrowBlastUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(view.phase === 'flight' ? 33 : 130);
    const byId = new Map(players.map((p) => [p.id, p]));
    const t = now();
    return (
      <div className="bb" style={{ '--player': byId.get(view.winner ?? view.turn ?? '')?.color } as CSSProperties}>
        <div className="bb__stage">
          <Scene view={view} players={byId} now={t} />
          <div className="bb__hud">
            <p className="bb__status" data-testid="bb-status">
              {tvStatus(view, byId, t)}
            </p>
            {view.phase !== 'done' && (
              <p className={view.flood ? 'bb__wind bb__wind--flood' : 'bb__wind'} data-testid="bb-wind">
                {view.flood ? 'Flood! · ' : ''}
                {windLabel(view.wind)}
              </p>
            )}
            <ul className="bb__moles">
              {view.moles.map((m) => {
                const p = byId.get(m.id);
                return (
                  <li
                    key={m.id}
                    className={`bb__chip${m.out ? ' bb__chip--out' : ''}${m.id === view.turn ? ' bb__chip--turn' : ''}`}
                    style={{ '--player': p?.color } as CSSProperties}
                  >
                    {p && <AvatarSprite className="bb__face" avatar={p.avatar} />}
                    {p?.name} <b>{m.out ? 'out' : m.hp}</b>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    );
  },

  Pad({ view, me, send, now }) {
    useTicker(250);
    // The phone owns the aim: the server's copy only seeds it, on first render and after a reload.
    const [aim, setAim] = useState<Aim>({ angle: view.angle, power: view.power });
    const sent = useRef(aim);
    const sendLatest = useRef(send);
    sendLatest.current = send;
    const dial = useRef<SVGSVGElement>(null);
    const alive = view.out === null && view.phase !== 'done';
    const canFire = alive && view.myTurn && view.phase === 'aim';

    // Lets the TV follow the barrel without sending every pixel of the drag.
    useEffect(() => {
      if (!alive || (sent.current.angle === aim.angle && sent.current.power === aim.power)) return;
      const id = window.setTimeout(() => {
        sent.current = aim;
        sendLatest.current({ ...aim, fire: false });
      }, 120);
      return () => clearTimeout(id);
    }, [aim, alive]);

    const drag = (e: PointerEvent<SVGSVGElement>) => {
      if (!alive || (e.type === 'pointermove' && e.buttons === 0 && e.pointerType === 'mouse')) return;
      const box = dial.current!.getBoundingClientRect();
      const x = ((e.clientX - box.left) / box.width) * DIAL.width - DIAL.x;
      const y = DIAL.y - ((e.clientY - box.top) / box.height) * DIAL.height;
      setAim({
        angle: Math.round((Math.atan2(Math.max(0, y), x) * 180) / Math.PI),
        power: clamp(Math.round((Math.hypot(x, y) / DIAL.reach) * MAX_POWER), MIN_POWER, MAX_POWER),
      });
    };

    const status =
      view.phase === 'done'
        ? view.won
          ? 'Last one standing!'
          : view.winnerName
            ? `${view.winnerName} wins.`
            : 'Nobody made it out!'
        : view.out !== null
          ? view.out === 'drowned'
            ? 'You drowned. Heckle from the couch.'
            : 'You are out. Heckle from the couch.'
          : canFire
            ? `Your turn: drag to aim · ${secondsLeft(view.deadline, now())}`
            : view.myTurn
              ? 'Watch the TV!'
              : `${view.turnName}'s turn. Line up your next shot.`;
    const gear = gearOf(view.seat);
    const reach = (aim.power / MAX_POWER) * DIAL.reach;
    const tip = { x: DIAL.x + Math.cos(rad(aim.angle)) * reach, y: DIAL.y - Math.sin(rad(aim.angle)) * reach };

    return (
      <div className="bb-pad">
        <p className={canFire ? 'bb-pad__status bb-pad__status--go' : 'bb-pad__status'} data-testid="bb-pad-status">
          {status}
        </p>
        <p className="bb-pad__facts">
          <span>
            Health <b>{view.hp}</b>
          </span>
          <span>{windLabel(view.wind)}</span>
        </p>
        <svg
          ref={dial}
          className={alive ? 'bb-dial' : 'bb-dial bb-dial--off'}
          viewBox={`0 0 ${DIAL.width} ${DIAL.height}`}
          role="slider"
          aria-label="Aim: drag to set angle and power"
          aria-valuetext={`Angle ${aim.angle} degrees, power ${aim.power}`}
          data-testid="bb-dial"
          tabIndex={alive ? 0 : -1}
          onKeyDown={(e) => {
            const step = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
            if (!alive || !step) return;
            e.preventDefault();
            setAim({ angle: clamp(aim.angle + step[0]!, 0, 180), power: clamp(aim.power + step[1]!, MIN_POWER, MAX_POWER) });
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag(e);
          }}
          onPointerMove={drag}
        >
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <path
              key={f}
              className="bb-dial__ring"
              d={`M${DIAL.x - DIAL.reach * f} ${DIAL.y} A${DIAL.reach * f} ${DIAL.reach * f} 0 0 1 ${DIAL.x + DIAL.reach * f} ${DIAL.y}`}
            />
          ))}
          <foreignObject x={DIAL.x - DIAL.me / 2} y={DIAL.y + 14 - DIAL.me} width={DIAL.me} height={DIAL.me}>
            <AvatarSprite className="bb-dial__me" avatar={me.avatar} action={canFire ? 'ready' : alive ? 'idle' : 'down'} play />
          </foreignObject>
          <g transform={`translate(${DIAL.x + (aim.angle > 90 ? -1 : 1) * (gear.launcher ? 12 : 24)} ${DIAL.y - 5})`}>
            <Held gear={gear} aim={aim.angle} fired={null} now={0} scale={DIAL.me / 44} />
          </g>
          <line className="bb-dial__arrow" x1={DIAL.x} y1={DIAL.y} x2={tip.x} y2={tip.y} />
          <circle className="bb-dial__tip" cx={tip.x} cy={tip.y} r={9} />
        </svg>
        <p className="bb-pad__aim" data-testid="bb-pad-aim">
          Angle <b>{aim.angle}°</b> · Power <b>{aim.power}</b>
        </p>
        <button
          className="bb-fire"
          disabled={!canFire}
          onClick={() => {
            sent.current = aim;
            send({ ...aim, fire: true });
            navigator.vibrate?.(20);
          }}
        >
          Fire!
        </button>
      </div>
    );
  },
};
