import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { GameUi, Player } from '../../shared/game-sdk';
import { useTicker } from '../../client/clock';
import { HEIGHT, MAX_POWER, MIN_POWER, SAMPLE_MS, STEP, WIDTH, type burrowBlast } from './logic';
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

/** A mole in a hard hat with a turnip launcher, drawn around its feet at (0, 0), y down. */
function MoleArt({ color, aim, facing }: { color: string; aim: number; facing: 1 | -1 }) {
  return (
    <g>
      <line className="bb-mole__barrel" x1={0} y1={-4.5} x2={Math.cos(rad(aim)) * 8} y2={-4.5 - Math.sin(rad(aim)) * 8} />
      <ellipse className="bb-mole__body" cx={0} cy={-4} rx={4.6} ry={4.6} />
      <ellipse className="bb-mole__belly" cx={facing * 0.8} cy={-2.6} rx={2.8} ry={2.6} />
      <path d="M-4.9 -5.4 A4.9 4.9 0 0 1 4.9 -5.4 Z" fill={color} />
      <rect x={-5.6} y={-6.1} width={11.2} height={1.3} rx={0.65} fill={color} />
      <circle className="bb-mole__eye" cx={facing * 1.7} cy={-4} r={0.6} />
      <circle className="bb-mole__eye" cx={facing * 3.5} cy={-4} r={0.6} />
      <ellipse className="bb-mole__nose" cx={facing * 4.4} cy={-2.6} rx={1.3} ry={1} />
      <ellipse className="bb-mole__paw" cx={-2.4} cy={-0.2} rx={1.7} ry={0.8} />
      <ellipse className="bb-mole__paw" cx={2.4} cy={-0.2} rx={1.7} ry={0.8} />
    </g>
  );
}

function Scene({ view, players, now }: { view: TvView; players: Map<string, Player>; now: number }) {
  const ground = view.terrain.map((h, i) => `${i * STEP},${HEIGHT - h}`).join(' ');
  const flying = view.shot && now >= view.shot.t0 ? turnipAt(view.shot, now - view.shot.t0) : null;
  const hits = new Map(view.blast?.hits.map((h) => [h.id, h.damage]));
  return (
    <svg className="bb__scene" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="xMidYMid slice" data-testid="bb-scene">
      <defs>
        <linearGradient id="bb-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#141a44" />
          <stop offset="1" stopColor="#4a3a7a" />
        </linearGradient>
        <linearGradient id="bb-dirt" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7a4f33" />
          <stop offset="1" stopColor="#3b2416" />
        </linearGradient>
      </defs>
      <rect width={WIDTH} height={HEIGHT} fill="url(#bb-sky)" />
      <circle cx={262} cy={30} r={13} fill="#fff3c4" opacity={0.9} />
      <circle cx={257} cy={26} r={11} fill="#1b2150" />
      <polygon points={`0,${HEIGHT} ${ground} ${WIDTH},${HEIGHT}`} fill="url(#bb-dirt)" />
      <polyline className="bb__grass" points={ground} />

      {view.moles.map((m) => {
        const player = players.get(m.id);
        const color = player?.color ?? '#fff';
        const facing = m.x < WIDTH / 2 ? 1 : -1;
        const aiming = view.aim !== null && view.turn === m.id;
        const aim = aiming ? view.aim!.angle : facing === 1 ? 45 : 135;
        const top = HEIGHT - m.y;
        const damage = hits.get(m.id);
        if (m.out !== null) {
          return (
            <text key={m.id} className="bb__grave" x={m.x} y={Math.min(top, HEIGHT - view.water) - 1} fill={color}>
              {m.out === 'drowned' ? '💧' : '🪦'}
            </text>
          );
        }
        return (
          <g key={m.id} transform={`translate(${m.x} ${top})`} data-testid="bb-mole">
            {aiming && (
              <line
                className="bb__aim"
                stroke={color}
                x1={Math.cos(rad(aim)) * 10}
                y1={-4.5 - Math.sin(rad(aim)) * 10}
                x2={Math.cos(rad(aim)) * (10 + view.aim!.power * 0.28)}
                y2={-4.5 - Math.sin(rad(aim)) * (10 + view.aim!.power * 0.28)}
              />
            )}
            <MoleArt color={color} aim={aim} facing={facing} />
            <text className="bb__hp" y={-12} fill={color}>
              {player?.glyph} {m.hp}
            </text>
            {view.turn === m.id && view.phase === 'aim' && (
              <path className="bb__pointer" d="M-4 -27 L4 -27 L0 -21 Z" fill={color} />
            )}
            {damage !== undefined && (
              <text key={view.blast!.n} className="bb__damage" y={-20}>
                -{damage}
              </text>
            )}
          </g>
        );
      })}

      {flying && (
        <g transform={`translate(${flying.x} ${HEIGHT - flying.y})`} data-testid="bb-turnip">
          <path d="M0 -2.2 L-1.6 -4.6 M0 -2.2 L0 -5 M0 -2.2 L1.6 -4.6" className="bb__leaf" />
          <circle r={2.4} className="bb__turnip" />
        </g>
      )}
      {view.blast && view.blast.kind !== 'gone' && (
        <circle
          key={view.blast.n}
          className={`bb__blast bb__blast--${view.blast.kind}`}
          cx={view.blast.x}
          cy={HEIGHT - view.blast.y}
          r={view.blast.kind === 'boom' ? 20 : 9}
          data-testid="bb-blast"
        />
      )}
      <rect className="bb__water" y={HEIGHT - view.water} width={WIDTH} height={view.water} />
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
        <b style={{ color: winner.color }}>
          {winner.glyph} {winner.name}
        </b>{' '}
        is the last mole standing!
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
      <div className="bb" style={{ '--player': byId.get(view.turn ?? '')?.color } as CSSProperties}>
        <div className="bb__top">
          <p className="bb__status" data-testid="bb-status">
            {tvStatus(view, byId, t)}
          </p>
          <p className={view.flood ? 'bb__wind bb__wind--flood' : 'bb__wind'} data-testid="bb-wind">
            {view.flood ? 'Flood rising! · ' : ''}
            {windLabel(view.wind)}
          </p>
        </div>
        <Scene view={view} players={byId} now={t} />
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
