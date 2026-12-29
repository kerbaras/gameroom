import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { GameUi, Player } from '../../shared/game-sdk';
import { useTicker } from '../../client/clock';
import { HEIGHT, MAX_HP, MAX_POWER, MIN_POWER, SAMPLE_MS, STEP, WIDTH, type burrowBlast } from './logic';
import { sprite, spriteRun } from './sprites';
import './burrow-blast.css';

type TvView = ReturnType<typeof burrowBlast.tvView>;
type PadView = ReturnType<typeof burrowBlast.padView>;
type Input = { angle: number; power: number; fire: boolean };
type Aim = { angle: number; power: number };

/** The aim dial's own coordinates: the mole sits at (x, y) and full power reaches `reach` away. */
const DIAL = { width: 240, height: 150, x: 120, y: 128, reach: 112 };

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
const rad = (angle: number) => (angle * Math.PI) / 180;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function windLabel(wind: number): string {
  const strength = Math.round(Math.abs(wind) * 10);
  if (strength === 0) return 'No wind';
  return wind < 0 ? `◀ Wind ${strength}` : `Wind ${strength} ▶`;
}

/** Where the turnip is `t` ms into its flight, in world units. */
function turnipAt(shot: NonNullable<TvView['shot']>, t: number): { x: number; y: number } {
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
  const a = turnipAt(shot, Math.max(0, t - 40));
  const b = turnipAt(shot, t + 40);
  return (Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI;
}

/** A mole in a hard hat with a turnip launcher, drawn around its feet at (0, 0), y down. */
function MoleArt({ color, aim, facing, launcher = true }: { color: string; aim: number; facing: 1 | -1; launcher?: boolean }) {
  return (
    <g>
      {launcher && <line className="bb-mole__barrel" x1={0} y1={-4.5} x2={Math.cos(rad(aim)) * 8} y2={-4.5 - Math.sin(rad(aim)) * 8} />}
      <ellipse className="bb-mole__body" cx={0} cy={-4} rx={4.6} ry={4.6} />
      <ellipse className="bb-mole__belly" cx={facing * 0.8} cy={-2.6} rx={2.8} ry={2.6} />
      <path className="bb-mole__hat" d="M-4.9 -5.4 A4.9 4.9 0 0 1 4.9 -5.4 Z" fill={color} />
      <rect className="bb-mole__hat" x={-5.6} y={-6.1} width={11.2} height={1.3} rx={0.65} fill={color} />
      <circle className="bb-mole__eye" cx={facing * 1.7} cy={-4} r={0.6} />
      <circle className="bb-mole__eye" cx={facing * 3.5} cy={-4} r={0.6} />
      <ellipse className="bb-mole__nose" cx={facing * 4.4} cy={-2.6} rx={1.3} ry={1} />
      <ellipse className="bb-mole__paw" cx={-2.4} cy={-0.2} rx={1.7} ry={0.8} />
      <ellipse className="bb-mole__paw" cx={2.4} cy={-0.2} rx={1.7} ry={0.8} />
    </g>
  );
}

const CRITTERS = spriteRun('critter');
const EXPLOSION = spriteRun('explosion');
const ART = { background: sprite('background'), ground: sprite('ground'), water: sprite('water'), cannon: sprite('cannon'), shot: sprite('shot') };

/** A comic starburst with `spikes` points around (0, 0). */
function burst(spikes: number, outer: number, inner: number): string {
  return Array.from({ length: spikes * 2 }, (_, i) => {
    const r = i % 2 ? inner : outer;
    const a = (i * Math.PI) / spikes;
    return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`;
  }).join(' ');
}

const BURST = { outer: burst(12, 24, 14), inner: burst(10, 15, 8) };
const STARS = [
  [22, 14], [58, 30], [96, 10], [131, 24], [170, 8], [204, 20], [286, 12], [304, 34], [44, 50], [150, 44],
] as const;
const WAVES = Array.from({ length: WIDTH / 8 + 3 }, (_, i) => `Q${i * 8 - 12} -1.6 ${i * 8 - 8} 0 T${i * 8} 0`).join(' ');

/** The backdrop never changes, so it is drawn once: dusk sky, setting sun, far hills. */
function Backdrop() {
  return (
    <g>
      <rect width={WIDTH} height={HEIGHT} fill="url(#bb-sky)" />
      {STARS.map(([x, y], i) => (
        <path key={i} className="bb__star" style={{ animationDelay: `${i * -0.37}s` }} d={`M${x} ${y - 2} L${x + 0.6} ${y - 0.6} L${x + 2} ${y} L${x + 0.6} ${y + 0.6} L${x} ${y + 2} L${x - 0.6} ${y + 0.6} L${x - 2} ${y} L${x - 0.6} ${y - 0.6} Z`} />
      ))}
      <circle cx={236} cy={112} r={52} fill="#ffd166" opacity={0.18} />
      <circle cx={236} cy={112} r={40} fill="#ffd166" opacity={0.28} />
      <circle className="bb__sun" cx={236} cy={112} r={29} />
      <g className="bb__cloud">
        <path d="M30 62 h46 a7 7 0 0 0 0 -14 h-6 a10 10 0 0 0 -19 -4 a8 8 0 0 0 -14 4 h-7 a7 7 0 0 0 0 14 Z" />
        <path d="M176 40 h34 a5 5 0 0 0 0 -10 h-5 a8 8 0 0 0 -15 -3 a6 6 0 0 0 -10 3 h-4 a5 5 0 0 0 0 10 Z" />
      </g>
      <path className="bb__far" d="M0 128 C30 96 62 104 92 122 C120 138 150 92 190 106 C226 118 250 132 282 108 C298 98 312 104 320 110 V180 H0 Z" />
      <path className="bb__near" d="M0 142 C24 130 50 150 84 136 C116 122 140 148 176 140 C210 132 236 150 268 138 C292 130 308 138 320 134 V180 H0 Z" />
    </g>
  );
}

function Scene({ view, players, now }: { view: TvView; players: Map<string, Player>; now: number }) {
  const ground = view.terrain.map((h, i) => `${i * STEP},${HEIGHT - h}`).join(' ');
  const flown = view.shot ? now - view.shot.t0 : -1;
  const flying = view.shot && flown >= 0 ? turnipAt(view.shot, flown) : null;
  const hits = new Map(view.blast?.hits.map((h) => [h.id, h.damage]));
  const shake = view.blast?.kind === 'boom' ? 'bb__world bb__world--shake' : 'bb__world';
  return (
    <svg className="bb__scene" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} data-testid="bb-scene">
      <defs>
        <linearGradient id="bb-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#24105a" />
          <stop offset="0.38" stopColor="#7b2a8f" />
          <stop offset="0.62" stopColor="#ff5d6c" />
          <stop offset="0.8" stopColor="#ffb347" />
        </linearGradient>
        <linearGradient id="bb-deep" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.35" stopColor="#1a0b2e" stopOpacity="0" />
          <stop offset="1" stopColor="#1a0b2e" stopOpacity="0.6" />
        </linearGradient>
        {ART.water && (
          <pattern id="bb-sea" width="16" height="16" patternUnits="userSpaceOnUse">
            <image href={ART.water} width="16" height="16" />
          </pattern>
        )}
        {ART.ground && (
          <pattern id="bb-tile" width="16" height="16" patternUnits="userSpaceOnUse">
            <image href={ART.ground} width="16" height="16" />
          </pattern>
        )}
        <pattern id="bb-dirt" width="26" height="18" patternUnits="userSpaceOnUse">
          <rect width="26" height="18" fill="#8a4a25" />
          <path d="M0 6 Q6.5 3 13 6 T26 6 V11 Q19.5 8 13 11 T0 11 Z" fill="#74391c" />
          <ellipse cx="6" cy="14.5" rx="2.6" ry="1.5" fill="#5a2a14" />
          <ellipse cx="19" cy="2.2" rx="2" ry="1.2" fill="#a86434" />
          <circle cx="21" cy="14" r="0.9" fill="#a86434" />
        </pattern>
      </defs>
      {ART.background ? <image href={ART.background} width={WIDTH} height={HEIGHT} preserveAspectRatio="xMidYMid slice" /> : <Backdrop />}

      <g key={`world-${view.blast?.n}`} className={shake}>
        <polygon points={`0,${HEIGHT} ${ground} ${WIDTH},${HEIGHT}`} fill={ART.ground ? 'url(#bb-tile)' : 'url(#bb-dirt)'} />
        <polygon points={`0,${HEIGHT} ${ground} ${WIDTH},${HEIGHT}`} fill="url(#bb-deep)" />
        <polyline className="bb__turf bb__turf--ink" points={ground} />
        <polyline className="bb__turf" points={ground} />
        <polyline className="bb__turf bb__turf--shine" points={ground} transform="translate(0 -1)" />

        {view.moles.map((m) => {
          const critter = CRITTERS[m.seat % CRITTERS.length];
          const pivot = critter ? -7 : -4.5;
          const player = players.get(m.id);
          const color = player?.color ?? '#fff';
          const facing = m.x < WIDTH / 2 ? 1 : -1;
          const aiming = view.aim !== null && view.turn === m.id;
          const aim = aiming ? view.aim!.angle : facing === 1 ? 45 : 135;
          const top = HEIGHT - m.y;
          const damage = hits.get(m.id);
          if (m.out !== null) {
            return (
              <path
                key={m.id}
                className="bb__grave"
                transform={`translate(${m.x} ${Math.min(top, HEIGHT - view.water)})`}
                // A headstone for a knocked-out mole, a droplet for a drowned one.
                d={m.out === 'drowned' ? 'M0 -9 C4 -4 3.4 0 0 0 C-3.4 0 -4 -4 0 -9 Z' : 'M-3.5 0 V-5.5 A3.5 3.5 0 0 1 3.5 -5.5 V0 Z'}
                fill={color}
              />
            );
          }
          return (
            <g key={m.id} transform={`translate(${m.x} ${top})`} data-testid="bb-mole">
              {aiming &&
                [0.25, 0.5, 0.75, 1].map((f) => {
                  const reach = 11 + view.aim!.power * 0.3 * f;
                  return (
                    <circle key={f} className="bb__aim" fill={color} r={0.9 + f * 0.9} cx={Math.cos(rad(aim)) * reach} cy={-4.5 - Math.sin(rad(aim)) * reach} />
                  );
                })}
              {ART.cannon && <image href={ART.cannon} y={pivot - 1.75} width={11} height={3.5} transform={`rotate(${-aim} 0 ${pivot})`} />}
              {critter ? (
                <>
                  {!ART.cannon && <line className="bb-mole__barrel" y1={-7} x2={Math.cos(rad(aim)) * 11} y2={-7 - Math.sin(rad(aim)) * 11} />}
                  <circle className="bb__ring" cy={-7} r={7.6} fill={color} />
                  <image href={critter} x={-7} y={-14} width={14} height={14} />
                </>
              ) : (
                <MoleArt color={color} aim={aim} facing={facing} launcher={!ART.cannon} />
              )}
              <g transform={critter && 'translate(0 -4.5)'}>
                <text className="bb__hp" y={-15.5} fill={color}>
                  {player?.glyph} {m.hp}
                </text>
                <rect className="bb__bar" x={-8} y={-14} width={16} height={3} rx={1.5} />
                <rect x={-7.3} y={-13.3} width={(14.6 * m.hp) / MAX_HP} height={1.6} rx={0.8} fill={color} />
                {view.turn === m.id && view.phase === 'aim' && <path className="bb__pointer" d="M-4.5 -31 L4.5 -31 L0 -24.5 Z" fill={color} />}
                {damage !== undefined && (
                  <text key={view.blast!.n} className="bb__damage" y={-24}>
                    -{damage}
                  </text>
                )}
              </g>
            </g>
          );
        })}

        <g className="bb__water" style={{ transform: `translateY(${HEIGHT - view.water}px)` }}>
          <rect y={0} width={WIDTH} height={HEIGHT} style={ART.water ? { fill: 'url(#bb-sea)', opacity: 1 } : undefined} />
          <path className="bb__foam" d={`M-16 0 ${WAVES}`} />
        </g>
      </g>

      {flying &&
        [3, 2, 1].map((back) => {
          const at = turnipAt(view.shot!, Math.max(0, flown - back * 45));
          return <circle key={back} className="bb__trail" cx={at.x} cy={HEIGHT - at.y} r={2.2 - back * 0.5} />;
        })}
      {flying &&
        (ART.shot ? (
          <image
            href={ART.shot}
            x={-4.5}
            y={-3}
            width={9}
            height={6}
            transform={`translate(${flying.x} ${HEIGHT - flying.y}) rotate(${heading(view.shot!, flown)})`}
            data-testid="bb-turnip"
          />
        ) : (
          <g transform={`translate(${flying.x} ${HEIGHT - flying.y}) rotate(${flown * 0.5})`} data-testid="bb-turnip">
            <path d="M0 -2.6 L-2 -5.6 M0 -2.6 L0 -6.2 M0 -2.6 L2 -5.6" className="bb__leaf" />
            <path d="M-3 -1 A3 3 0 0 1 3 -1 C3 1.6 1 2.4 0 4 C-1 2.4 -3 1.6 -3 -1 Z" className="bb__turnip" />
          </g>
        ))}
      {view.blast?.kind === 'boom' && (
        <g key={view.blast.n} transform={`translate(${view.blast.x} ${HEIGHT - view.blast.y})`} data-testid="bb-blast">
          {EXPLOSION.length > 0 ? (
            EXPLOSION.map((frame, i) => (
              <image
                key={frame}
                className="bb__frame"
                href={frame}
                x={-26}
                y={-26}
                width={52}
                height={52}
                style={{ animationDuration: `${900 / EXPLOSION.length}ms`, animationDelay: `${(900 / EXPLOSION.length) * i}ms` }}
              />
            ))
          ) : (
            <g className="bb__blast">
              <polygon className="bb__burst" points={BURST.outer} />
              <polygon className="bb__burst bb__burst--hot" points={BURST.inner} />
              <circle r={4.5} fill="#fff" />
            </g>
          )}
        </g>
      )}
      {view.blast?.kind === 'splash' && (
        <g key={view.blast.n} transform={`translate(${view.blast.x} ${HEIGHT - view.blast.y})`} data-testid="bb-blast">
          <path className="bb__blast bb__splash" d="M-9 0 Q-8 -9 -3 -11 M0 0 V-14 M9 0 Q8 -9 3 -11" />
        </g>
      )}
    </svg>
  );
}

function tvStatus(view: TvView, players: Map<string, Player>, now: number) {
  const name = (id: string | null) => (id === null ? undefined : players.get(id));
  const current = name(view.turn);
  const who = (
    <b>
      {current?.glyph} {current?.name}
    </b>
  );
  if (view.phase === 'done') {
    const winner = name(view.winner);
    return winner ? (
      <>
        <b>
          {winner.glyph} {winner.name}
        </b>{' '}
        wins!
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
    useTicker(view.phase === 'flight' ? 33 : 250);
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
                    {p?.glyph} {p?.name} <b>{m.out ? 'out' : m.hp}</b>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    );
  },

  Pad({ view, send, now }) {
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
          ? 'Last mole standing!'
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
          <line className="bb-dial__arrow" x1={DIAL.x} y1={DIAL.y} x2={tip.x} y2={tip.y} />
          <circle className="bb-dial__tip" cx={tip.x} cy={tip.y} r={9} />
          <g transform={`translate(${DIAL.x} ${DIAL.y + 9}) scale(2.4)`}>
            <MoleArt color="var(--player)" aim={aim.angle} facing={aim.angle <= 90 ? 1 : -1} />
          </g>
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
