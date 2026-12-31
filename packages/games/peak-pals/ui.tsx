import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Action } from '@tapup/engine/avatar';
import type { Effect } from '@tapup/engine/sprites';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite, type Attachment } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import { COLS, LEVELS, PARSED, ROWS, chapterOf } from './levels';
import { CRATE_PUSHERS, type peakPals } from './logic';
import { FIXTURE, MARGIN, MATERIALS, SKY, THEMES, TILE, VARIANTS, dress, groundMask, solidAt, variantAt, waterAt, waterMask, type Material } from './kit';
import { FixtureSprite, LifeSprite, Painted, drawFixture, type Sheet } from './paint';
import './peak-pals.css';

type TvView = ReturnType<typeof peakPals.tvView>;

/** The apex of the jump clip: a pal holds it for as long as it is rising. */
const JUMP_APEX = 3;
/** More tiles than a pal moves between two views, however fast it falls. */
const PUT = 1.5;
/** The kit's backdrops, in its pixels. */
const BACKDROP = { w: 640, h: 352 };
/** The door's shutter rolls up over the gate fixture's eight frames. */
const SHUTTER_MS = 90;
const SHUTTER_OPEN = FIXTURE.frames - 1;

const vars = (v: Record<string, string | number>) => v as CSSProperties;
const at = (x: number, y: number) => vars({ '--x': x, '--y': y });
const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const SCENERY_SHEETS = ['terrain', 'fixtures'] as const;

/** The part of a level that never moves: its ground, its water and what the kit plants on them. */
function Scenery({ level }: { level: number }) {
  const map = PARSED[level]!;
  const theme = THEMES[level]!;
  const decor = useMemo(() => dress(map, theme), [map, theme]);
  return (
    <Painted
      className="pp__scenery"
      width={(COLS + 2 * MARGIN) * TILE}
      height={(ROWS + SKY) * TILE}
      sheets={SCENERY_SHEETS}
      version={level}
      paint={(ctx, { terrain, fixtures }) => {
        ctx.translate(MARGIN * TILE, SKY * TILE);
        const tile = (material: Material, mask: number, x: number, y: number) =>
          ctx.drawImage(terrain!, mask * TILE, (MATERIALS.indexOf(material) * VARIANTS + variantAt(x, y)) * TILE, TILE, TILE, x * TILE, y * TILE, TILE, TILE);
        for (const d of decor) if (d.behind) drawFixture(ctx, fixtures!, d.name, 0, d.x, d.y, d.scale);
        for (let y = -SKY; y < ROWS; y++) {
          for (let x = -MARGIN; x < COLS + MARGIN; x++) {
            if (solidAt(map, x, y)) tile(theme.material, groundMask(map, x, y), x, y);
            else if (waterAt(map, x, y)) tile('lagoon', waterMask(map, x, y), x, y);
          }
        }
        for (const d of decor) if (!d.behind) drawFixture(ctx, fixtures!, d.name, 0, d.x, d.y, d.scale);
      }}
    />
  );
}

/** The door: a shutter that rolls up when the key reaches it, onto the portal the pals leave by. */
function Door({ open, x, y }: { open: boolean; x: number; y: number }) {
  const [frame, setFrame] = useState(open ? SHUTTER_OPEN : 0);
  useEffect(() => {
    const to = open ? SHUTTER_OPEN : 0;
    if (frame === to) return;
    const id = window.setTimeout(() => setFrame(frame + Math.sign(to - frame)), SHUTTER_MS);
    return () => clearTimeout(id);
  }, [open, frame]);
  const rolledUp = frame === SHUTTER_OPEN;
  return <FixtureSprite className="pp__fixture pp__door" style={at(x + 0.5, y + 1)} name={rolledUp ? 'portal' : 'gate'} frame={rolledUp ? undefined : frame} data-testid="pp-door" data-open={open} />;
}

/** The key rides in both paws of whoever carries it. */
const HELD_KEY: Attachment[] = [{ prop: 'key', socket: 'grip' }];

/** Where a one-shot effect plays, in tiles, and how big it is next to a pal. */
interface Spot {
  x: number;
  y: number;
  size?: number;
}

export const peakPalsUi: GameUi<never, TvView> = {
  Tv({ view, players, now }) {
    useTicker(500);
    const t = now();
    const map = PARSED[view.level]!;
    const theme = THEMES[view.level]!;
    const chapter = chapterOf(view.level);
    const scenery = useMemo(() => <Scenery level={view.level} />, [view.level]);
    const backdrop = `backdrop_${theme.backdrop}` as Sheet;
    const pals = players.filter((p) => p.id in view.pals);
    const coins = pals.reduce((sum, p) => sum + view.pals[p.id]!.coins, 0);
    // The view says a pal is in the air, not which way it is going: that is read off its last height.
    const air = useRef<Record<string, { x: number; y: number; falling: boolean; put: boolean }>>({});
    // Read once per view: the TV also draws between views, and that must not undo what the last one showed.
    const read = useRef<TvView | null>(null);
    for (const [id, { x, y }] of read.current === view ? [] : Object.entries(view.pals)) {
      const was = air.current[id];
      // Further than a step can take them, a pal was put back from the water: they are there at once, not slid there.
      air.current[id] = { x, y, falling: was && y !== was.y ? y > was.y : !!was?.falling, put: !!was && Math.hypot(x - was.x, y - was.y) > PUT };
    }
    read.current = view;

    // What just happened is read off the last view, and shown with the kit's effects where it happened.
    const { live, start, end } = useEffects<Spot>();
    const last = useRef(view);
    useEffect(() => {
      const was = last.current;
      last.current = view;
      if (was.level !== view.level) return;
      const play = (name: Effect, x: number, y: number, size?: number) => start(name, { x, y, size });
      for (const [id, pal] of Object.entries(view.pals)) {
        const before = was.pals[id];
        if (!before) continue;
        if (before.pose !== 'jump' && pal.pose === 'jump') play('dust', before.x, before.y);
        if (before.pose === 'jump' && pal.pose !== 'jump' && pal.pose !== 'inside') play('landing', pal.x, pal.y);
        if (pal.pose !== 'inside' && before.pose !== 'inside' && Math.hypot(pal.x - before.x, pal.y - before.y) > PUT) play('pop', pal.x, pal.y - 0.45);
        if (before.pose !== 'inside' && pal.pose === 'inside') play('pop', map.door[0] + 0.5, map.door[1] + 0.6, 2.4);
      }
      for (const i of was.coins) if (!view.coins.includes(i)) play('spark', map.coins[i]![0] + 0.5, map.coins[i]![1] + 0.9);
      if (!was.holder && view.holder) play('burst', map.key[0] + 0.5, map.key[1] + 1);
      if (!was.doorOpen && view.doorOpen) play('shock', map.door[0] + 0.5, map.door[1] + 0.6, 3);
      if (was.gateOpen !== view.gateOpen) for (const [x, y] of map.gates) play('smoke', x + 0.5, y + 1);
    }, [view]);

    return (
      <div className={`pp pp--${theme.backdrop}`} style={vars({ '--cols': COLS, '--rows': ROWS, '--margin': MARGIN, '--over': SKY })}>
        <Painted className="pp__backdrop" width={BACKDROP.w} height={BACKDROP.h} sheets={[backdrop]} version={backdrop} paint={(ctx, sheets) => ctx.drawImage(sheets[backdrop]!, 0, 0)} />
        <div className="pp__sky" key={`sky${view.level}`}>
          {[0, 1, 2].map((i) => (
            <FixtureSprite key={i} className="pp__fixture pp__drift" style={vars({ '--y': 2.3 + i * 1.3, '--size': 0.9 + i * 0.35, '--lap': `${95 - i * 18}s`, '--from': `${-i * 31}s` })} name="cloud" frame={0} />
          ))}
          <div className="pp__flight">
            <LifeSprite className="pp__life pp__flyer" name={theme.flyer} />
          </div>
        </div>
        {/* Keyed by level, so nothing slides across the screen from where it was on the last one. */}
        <div className="pp__world" key={view.level} data-testid="pp-world" data-level={view.level}>
          {scenery}
          <FixtureSprite className="pp__fixture" style={at(map.spawn[0] + 0.5, map.spawn[1] + 1)} name="checkpoint" />
          <LifeSprite className="pp__life" style={at(map.door[0] + (map.door[0] + 2 < COLS ? 1.6 : -0.7), map.door[1] + 1)} name={theme.local} />
          <Door open={view.doorOpen} x={map.door[0]} y={map.door[1]} />
          {map.gates.map(([x, y]) => (
            <LifeSprite key={`g${x},${y}`} className={`pp__life pp__gate${view.gateOpen ? ' pp__gate--open' : ''}`} style={at(x + 0.5, y + 1)} name={theme.gate} />
          ))}
          {map.plates.map(([x, y], i) => (
            <FixtureSprite key={`p${x},${y}`} className="pp__fixture" style={at(x + 0.5, y + 1)} name="plate" frame={view.pressed.includes(i) ? FIXTURE.frames - 1 : 0} data-testid="pp-plate" data-pressed={view.pressed.includes(i)} />
          ))}
          {view.coins.map((i) => (
            <span key={`c${i}`} className="pp__prop pp__coin" style={at(map.coins[i]![0] + 0.5, map.coins[i]![1] + 0.5)}>
              <PropSprite name="coin" play />
            </span>
          ))}
          {!view.holder && !view.doorOpen && (
            <span className="pp__prop pp__key" style={at(map.key[0] + 0.5, map.key[1] + 0.5)}>
              <PropSprite name="key" play />
            </span>
          )}
          {view.crate && (
            <div className="pp__body pp__crate" style={at(view.crate[0], view.crate[1])}>
              <FixtureSprite className="pp__fixture" name="box" frame={0} />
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
              <div key={p.id} className="pp__body pp__pal" data-testid="pp-pal" data-pose={pal.pose} data-under={under || undefined} data-away={pal.away || undefined} data-put={air.current[p.id]!.put || undefined} style={{ ...at(pal.x, pal.y), ...vars({ '--player': p.color }) }}>
                <AvatarSprite className="pp__sprite" avatar={p.avatar} action={action} play={action !== 'jump'} frame={JUMP_APEX} label={p.name} attach={carrying ? HELD_KEY : undefined} />
                <span className="pp__tag">{p.glyph}</span>
              </div>
            );
          })}
          {live.map(({ id, name, at: spot }) => (
            <span key={id} className="pp__effect" style={{ ...at(spot.x, spot.y), ...vars({ '--size': spot.size ?? 1.5 }) }}>
              <EffectSprite name={name} onDone={() => end(id)} />
            </span>
          ))}
        </div>

        <header className="pp__hud">
          <div className="pp__level">
            <strong>
              {view.level - chapter.from + 1}/{chapter.count} {LEVELS[view.level]!.name}
            </strong>
            <span>{LEVELS[view.level]!.hint}</span>
          </div>
          <span className="pp__coins">
            <PropSprite name="coin" /> {coins}
          </span>
          <span className="pp__clock">{clock(view.endsAt - t)}</span>
        </header>
        <ul className="pp__door-list">
          {pals.map((p) => (
            <li key={p.id} className={view.pals[p.id]!.pose === 'inside' ? 'pp__in' : ''} data-away={view.pals[p.id]!.away || undefined} style={vars({ '--player': p.color })}>
              {p.glyph} {p.name}
            </li>
          ))}
        </ul>

        {view.phase === 'clear' && (
          <div className="pp__banner" data-testid="pp-clear">
            <EffectSprite className="pp__confetti pp__confetti--left" name="confetti" />
            <EffectSprite className="pp__confetti pp__confetti--right" name="confetti" />
            <PropSprite className="pp__prize" name={view.summit ? 'trophy' : 'flag'} play />
            <p>{view.summit ? 'Summit!' : 'Everyone made it!'}</p>
            <span>{view.summit ? 'You climbed the whole peak together.' : `Next up: ${LEVELS[view.level + 1]!.name}`}</span>
          </div>
        )}
      </div>
    );
  },
};
