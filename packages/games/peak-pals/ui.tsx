import { useEffect, useRef, type CSSProperties } from 'react';
import type { Effect } from '@tapup/engine/sprites';
import type { GameUi } from '@tapup/engine/game-sdk';
import { useTicker } from '@tapup/engine/client/clock';
import { sizeContainer } from '@tapup/engine/client/container';
import { EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { useStage } from '@tapup/engine/client/stage';
import { COLS, LEVELS, PARSED, ROWS, chapterOf } from './levels';
import { CRATE_PUSHERS, type peakPals } from './logic';
import { THEMES } from './kit';
import { createScene, isUnder, type Air } from './scene';
import './peak-pals.css';

type TvView = ReturnType<typeof peakPals.tvView>;

/** More tiles than a pal moves between two views, however fast it falls. */
const PUT = 1.5;

const vars = (v: Record<string, string | number>) => v as CSSProperties;
const at = (x: number, y: number) => vars({ '--x': x, '--y': y });
const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const peakPalsUi: GameUi<TvView> = {
  Tv({ view, players, now }) {
    useTicker(500);
    const t = now();
    const map = PARSED[view.level]!;
    const theme = THEMES[view.level]!;
    const chapter = chapterOf(view.level);
    const pals = players.filter((p) => p.id in view.pals);
    // The team's coins: those of whoever left stay in the count.
    const coins = Object.values(view.pals).reduce((sum, pal) => sum + pal.coins, view.gone ?? 0);
    // The level's hint is how to get the key: once somebody has it, or the door is open, the line says what is next.
    // A shut gate still stands between somebody and the door, so there the level's own hint stays.
    const holder = players.find((p) => p.id === view.holder);
    const shut = map.gates.length > 0 && !view.gateOpen;
    const hint = shut ? LEVELS[view.level]!.hint : view.doorOpen ? 'The door is open. Everyone walk in!' : holder ? `${holder.name} has the key. Take it to the door!` : LEVELS[view.level]!.hint;
    // The view says a pal is in the air, not which way it is going: that is read off its last height.
    const air = useRef<Record<string, Air & { x: number; y: number }>>({});
    // Read once per view: the TV also draws between views, and that must not undo what the last one showed.
    const read = useRef<TvView | null>(null);
    for (const [id, { x, y }] of read.current === view ? [] : Object.entries(view.pals)) {
      const was = air.current[id];
      // Further than a step can take them, a pal was put back from the water: they are there at once, not slid there.
      air.current[id] = { x, y, falling: was && y !== was.y ? y > was.y : !!was?.falling, put: !!was && Math.hypot(x - was.x, y - was.y) > PUT };
    }
    read.current = view;

    // What just happened is read off the last view, and shown with the kit's effects where it happened.
    const scene = useRef<ReturnType<typeof createScene> | null>(null);
    const last = useRef(view);
    useEffect(() => {
      const was = last.current;
      last.current = view;
      if (was.level !== view.level) return;
      const play = (name: Effect, x: number, y: number, size?: number) => scene.current?.play(name, x, y, size);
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

    // The stage draws every frame from whatever the newest view and player list are.
    const latest = useRef({ view, players });
    latest.current = { view, players };
    const stage = useStage((made) => {
      const drawn = (scene.current = createScene(made));
      return () => drawn.draw(latest.current.view, latest.current.players, air.current, performance.now());
    });

    return (
      <div ref={sizeContainer} className={`pp pp--${theme.backdrop}`} style={vars({ '--cols': COLS, '--rows': ROWS })}>
        <div ref={stage} className="pp__stage" />
        {/* What the stage draws, for whoever reads the page rather than looks at it: where each pal stands and what is open, held or pressed. */}
        <div className="pp__world" data-testid="pp-world" data-level={view.level}>
          <span className="pp__door" data-testid="pp-door" data-open={view.doorOpen} />
          {map.plates.map(([x, y], i) => (
            <span key={`p${x},${y}`} data-testid="pp-plate" data-pressed={view.pressed.includes(i)} />
          ))}
          {!view.holder && !view.doorOpen && <span className="pp__key" />}
          {pals.map((p) => {
            const pal = view.pals[p.id]!;
            if (pal.pose === 'inside') return null;
            return (
              <div key={p.id} className="pp__body pp__pal" data-testid="pp-pal" data-pose={pal.pose} data-under={isUnder(view, pal) || undefined} data-away={pal.away || undefined} data-put={air.current[p.id]!.put || undefined} data-avatar={`${p.avatar.animal}.${p.avatar.color}.${p.avatar.outfit}.${p.avatar.accessory}`} style={at(pal.x, pal.y)}>
                <span className="pp__sprite" />
                <span className="pp__tag">{p.glyph}</span>
              </div>
            );
          })}
        </div>

        <header className="pp__hud">
          <div className="pp__level">
            <strong>
              {view.level - chapter.from + 1}/{chapter.count} {LEVELS[view.level]!.name}
            </strong>
            <span data-testid="pp-hint">{hint}</span>
          </div>
          <span className="pp__coins">
            <PropSprite name="coin" /> {coins}
          </span>
          <span className="pp__clock">{clock(view.endsAt - t)}</span>
        </header>
        {view.crate && (
          <p className="pp__say" role="status" data-testid="pp-crate">
            Crate: {Math.min(view.pushing, CRATE_PUSHERS)} of {CRATE_PUSHERS} pushing
          </p>
        )}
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
