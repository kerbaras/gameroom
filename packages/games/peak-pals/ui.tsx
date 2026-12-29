import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Action } from '../../engine/avatar';
import type { GameUi } from '../../engine/game-sdk';
import { AvatarSprite } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface } from '../../engine/client/gestures';
import { COLS, LEVELS, PARSED, ROWS } from './levels';
import { CRATE_PUSHERS, type peakPals } from './logic';
import { TERRAIN, terrainPiece } from './tiles';
import './peak-pals.css';

type TvView = ReturnType<typeof peakPals.tvView>;
type PadView = ReturnType<typeof peakPals.padView>;
type Dir = -1 | 0 | 1;
type Input = { dir: Dir; at: number; jumps: number };

const ART = import.meta.glob<string>('./art/*.png', { eager: true, import: 'default' });
const art = (name: string) => ART[`./art/${name}.png`]!;

const BACKDROPS = ['color_hills', 'color_desert', 'color_mushrooms', 'fade_hills'];
/** A message the server has not shown back after this long is sent again. */
const RESEND_MS = 500;
const FLAG_MS = 260;
/** The apex of the jump clip: a pal holds it for as long as it is rising. */
const JUMP_APEX = 3;

const vars = (v: Record<string, string | number>) => v as CSSProperties;
const at = (x: number, y: number) => vars({ '--x': x, '--y': y });
const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** The part of a level that never moves. */
function Scenery({ level }: { level: number }) {
  const map = PARSED[level]!;
  return (
    <>
      {map.solid.flatMap((row, y) =>
        row.map((solid, x) =>
          solid ? <img key={`${x},${y}`} className="pp__tile" style={at(x, y)} src={art(`terrain_${TERRAIN[level]}_${terrainPiece(map, x, y)}`)} alt="" /> : null,
        ),
      )}
      {map.water.map(([x, y]) => (
        <img key={`w${x},${y}`} className="pp__tile pp__tile--water" style={at(x, y)} src={art('water_top')} alt="" />
      ))}
    </>
  );
}

export const peakPalsUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(FLAG_MS);
    const t = now();
    const map = PARSED[view.level]!;
    const scenery = useMemo(() => <Scenery level={view.level} />, [view.level]);
    const pals = players.filter((p) => p.id in view.pals);
    const coins = pals.reduce((sum, p) => sum + view.pals[p.id]!.coins, 0);
    // The view says a pal is in the air, not which way it is going: that is read off its last height.
    const air = useRef<Record<string, { y: number; falling: boolean }>>({});
    for (const [id, { y }] of Object.entries(view.pals)) {
      const was = air.current[id];
      air.current[id] = { y, falling: was && y !== was.y ? y > was.y : !!was?.falling };
    }

    return (
      <div className={`pp pp--level-${view.level}`} style={vars({ '--cols': COLS, '--rows': ROWS, '--backdrop': `url("${art(`background_${BACKDROPS[view.level]}`)}")` })}>
        <div className="pp__backdrop" />
        {/* Keyed by level, so nothing slides across the screen from where it was on the last one. */}
        <div className="pp__world" key={view.level} data-testid="pp-world" data-level={view.level}>
          {scenery}
          <img className="pp__tile" style={at(map.door[0], map.door[1] - 1)} src={art(view.doorOpen ? 'door_open_top' : 'door_closed_top')} alt="" />
          <img className="pp__tile" style={at(map.door[0], map.door[1])} src={art(view.doorOpen ? 'door_open' : 'door_closed')} alt="" data-testid="pp-door" data-open={view.doorOpen} />
          {map.gates.map(([x, y]) => (
            <img key={`g${x},${y}`} className={`pp__tile pp__gate${view.gateOpen ? ' pp__gate--open' : ''}`} style={at(x, y)} src={art('block_red')} alt="" />
          ))}
          {map.plates.map(([x, y]) => (
            <img key={`p${x},${y}`} className="pp__tile" style={at(x, y)} src={art(view.gateOpen ? 'switch_red_pressed' : 'switch_red')} alt="" />
          ))}
          {view.coins.map((i) => (
            <img key={`c${i}`} className="pp__tile pp__coin" style={at(map.coins[i]![0], map.coins[i]![1])} src={art('coin_gold')} alt="" />
          ))}
          {!view.holder && !view.doorOpen && <img className="pp__tile pp__key" style={at(map.key[0], map.key[1])} src={art('key_yellow')} alt="" />}
          {view.crate && (
            <div className="pp__body pp__crate" style={at(view.crate[0], view.crate[1])}>
              <img src={art('block_planks')} alt="" />
              <span className={`pp__need${view.pushing ? ' pp__need--trying' : ''}`}>
                {Math.min(view.pushing, CRATE_PUSHERS)}/{CRATE_PUSHERS}
              </span>
            </div>
          )}
          {pals.map((p) => {
            const pal = view.pals[p.id]!;
            if (pal.pose === 'inside') return null;
            const carrying = view.holder === p.id;
            const action: Action =
              pal.pose === 'walk'
                ? pal.facing > 0 ? (carrying ? 'carryRun' : 'runRight') : carrying ? 'carryLeft' : 'runLeft'
                : pal.pose === 'jump' ? (air.current[p.id]!.falling ? 'fall' : 'jump')
                : carrying ? 'carry' : 'idle';
            // With a friend overhead the name tag drops to the chest, where it does not hide them.
            const under = Object.values(view.pals).some((o) => o.pose !== 'inside' && Math.abs(o.x - pal.x) < 0.7 && pal.y - o.y > 0.5 && pal.y - o.y < 1.4);
            return (
              <div key={p.id} className="pp__body pp__pal" data-testid="pp-pal" data-pose={pal.pose} data-under={under || undefined} style={{ ...at(pal.x, pal.y), ...vars({ '--player': p.color }) }}>
                {carrying && <img className="pp__held" src={art('key_yellow')} alt="" />}
                <AvatarSprite className="pp__sprite" avatar={p.avatar} action={action} play={action !== 'jump'} frame={JUMP_APEX} label={p.name} />
                <span className="pp__tag">{p.glyph}</span>
              </div>
            );
          })}
        </div>

        <header className="pp__hud">
          <div className="pp__level">
            <strong>
              {view.level + 1}/{LEVELS.length} {LEVELS[view.level]!.name}
            </strong>
            <span>{LEVELS[view.level]!.hint}</span>
          </div>
          <span className="pp__coins">
            <img src={art('hud_coin')} alt="" /> {coins}
          </span>
          <span className="pp__clock">{clock(view.endsAt - t)}</span>
        </header>
        <ul className="pp__door-list">
          {pals.map((p) => (
            <li key={p.id} className={view.pals[p.id]!.pose === 'inside' ? 'pp__in' : ''} style={vars({ '--player': p.color })}>
              {p.glyph} {p.name}
            </li>
          ))}
        </ul>

        {view.phase === 'clear' && (
          <div className="pp__banner" data-testid="pp-clear">
            <img src={art(Math.floor(t / FLAG_MS) % 2 ? 'flag_red_a' : 'flag_red_b')} alt="" />
            <p>{view.summit ? 'Summit!' : 'Everyone made it!'}</p>
            <span>{view.summit ? 'You climbed the whole peak together.' : `Next up: ${LEVELS[view.level + 1]!.name}`}</span>
          </div>
        )}
      </div>
    );
  },

  Pad({ view, me, send, now }) {
    // The phone keeps what its player is doing and repeats it until the server shows it back.
    const [dir, setDir] = useState<Dir>(0);
    const state = useRef({ dir: 0 as Dir, at: now(), jumps: view.jumps, sentAt: 0, view, send });
    Object.assign(state.current, { view, send });
    state.current.jumps = Math.max(state.current.jumps, view.jumps);

    const tell = () => {
      const s = state.current;
      s.sentAt = performance.now();
      s.send({ dir: s.dir, at: s.at, jumps: s.jumps });
    };
    const walk = (to: Dir) => {
      if (state.current.dir === to) return;
      Object.assign(state.current, { dir: to, at: now() });
      setDir(to);
      tell();
    };
    const jump = () => {
      navigator.vibrate?.(8);
      state.current.jumps++;
      tell();
    };

    useEffect(() => {
      const id = window.setInterval(() => {
        const s = state.current;
        const shown = s.view.dir === s.dir && s.view.jumps >= s.jumps;
        if (!shown && performance.now() - s.sentAt >= RESEND_MS) tell();
      }, RESEND_MS / 2);
      return () => clearInterval(id);
    }, []);

    const status = view.phase === 'clear'
      ? 'Everyone made it!'
      : view.inside
        ? 'You made it! Jump to hop back out if a friend needs you.'
        : view.hasKey
          ? 'You have the key. Open the door!'
          : view.doorOpen
            ? 'The door is open. Get in!'
            : view.keyTaken
              ? 'A friend has the key. Head for the door.'
              : LEVELS[view.level]!.hint;

    return (
      <div
        className="pp-pad"
        style={vars({ '--player': me.color })}
        // The gesture kit's arrow keys are swipes; here they are held to walk, and Up or Space jumps.
        onKeyDownCapture={(e) => {
          const to = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : null;
          if (to === null && e.key !== 'ArrowUp' && e.key !== ' ') return;
          e.preventDefault();
          e.stopPropagation();
          if (e.repeat) return;
          if (to === null) jump();
          else walk(to);
        }}
        onKeyUpCapture={(e) => {
          if ((e.key === 'ArrowLeft' && state.current.dir === -1) || (e.key === 'ArrowRight' && state.current.dir === 1)) walk(0);
        }}
      >
        <p className="pp-pad__status" data-testid="pp-status">
          <strong>
            {view.level + 1}/{LEVELS.length} {LEVELS[view.level]!.name}
          </strong>
          {status}
        </p>
        <div className="pp-pad__controls">
          <GestureSurface
            className="pp-pad__walk"
            aria-label="Hold the left or right half to walk, swipe up to jump"
            data-state={view.inside ? 'inside' : dir < 0 ? 'left' : dir > 0 ? 'right' : 'still'}
            onPress={(press) => walk(press.x < 0.5 ? -1 : 1)}
            onSwipe={(swipe) => {
              if (swipe === 'up') jump();
              else if (swipe !== 'down') walk(swipe === 'left' ? -1 : 1);
            }}
            onRelease={() => walk(0)}
          >
            <span className={`pp-pad__half${dir < 0 ? ' pp-pad__half--on' : ''}`}>◀</span>
            <span className={`pp-pad__half${dir > 0 ? ' pp-pad__half--on' : ''}`}>▶</span>
          </GestureSurface>
          <button
            type="button"
            className="pp-pad__jump"
            // The jump goes out when the thumb lands, not when it lifts.
            onPointerDown={jump}
            onClick={(e) => {
              if (e.detail === 0) jump();
            }}
          >
            Jump
          </button>
        </div>
      </div>
    );
  },
};
