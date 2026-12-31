import type { CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { COLS, ENDINGS, ROUNDS, ROWS, STRIKES, cell, xy, type GuardMap, type heist } from './logic';
import './heist.css';

type TvView = ReturnType<typeof heist.tvView>;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
const at = (c: number, extra?: CSSProperties) => ({ '--x': xy(c)[0], '--y': xy(c)[1], ...extra }) as CSSProperties;

/** The vault's floor and walls, the same on the TV and on the lookout's phone. */
function Floor({ plan }: { plan: string[] }) {
  const open = (x: number, y: number) => (plan[y]?.[x] ?? '#') !== '#';
  return (
    <>
      {plan.flatMap((row, y) =>
        [...row].map((_, x) => {
          if (open(x, y)) {
            // Which sides join more floor picks the tile, as the sprite kit's terrain sheet is laid out.
            const mask = (open(x, y - 1) ? 1 : 0) | (open(x + 1, y) ? 2 : 0) | (open(x, y + 1) ? 4 : 0) | (open(x - 1, y) ? 8 : 0);
            return <i key={cell(x, y)} className="hst__floor" style={at(cell(x, y), { '--tile': mask } as CSSProperties)} />;
          }
          return open(x, y + 1) ? <i key={cell(x, y)} className="hst__wall" style={at(cell(x, y))} /> : null;
        }),
      )}
    </>
  );
}

export const heistUi: GameUi<never, TvView> = {
  Tv({ view, players, now }) {
    useTicker(200);
    const t = now();
    const lookout = players.find((p) => p.id === view.lookout);
    const crew = players.filter((p) => p.id in view.thieves);
    const gateOpen = view.gems.length === 0;
    const jammed = view.phase === 'play' && t < view.jamUntil;
    const banner =
      view.phase === 'brief'
        ? `Vault ${view.round + 1}`
        : view.phase === 'recap'
          ? ENDINGS[view.outcome ?? 'time']
          : jammed
            ? 'Guards jammed!'
            : '';
    return (
      <div className={`hst hst--${view.phase}${jammed ? ' hst--jammed' : ''}`} data-testid="hst" data-phase={view.phase} data-round={view.round} data-look={view.look}>
        <header className="hst__hud">
          <span className="hst__chip" data-testid="hst-round">
            Vault {view.round + 1}/{ROUNDS}
          </span>
          {lookout && (
            <span className="hst__chip hst__chip--lookout" data-testid="hst-lookout" style={{ '--player': lookout.color } as CSSProperties}>
              <AvatarSprite className="hst__face" avatar={lookout.avatar} label="" />
              <span className="hst__name">{lookout.name}</span> sees the guards
            </span>
          )}
          <span className="hst__chip hst__chip--loot" data-testid="hst-loot">
            <i className="hst__gem hst__gem--icon" />
            {view.loot}
          </span>
          <span className="hst__chip hst__alarms" data-testid="hst-strikes" data-strikes={view.strikes} aria-label={`${view.strikes} of ${STRIKES} alarms`}>
            {Array.from({ length: STRIKES }, (_, i) => (
              <i key={i} className={`hst__alarm${i < view.strikes ? ' hst__alarm--on' : ''}`} />
            ))}
          </span>
          {view.phase === 'play' && (
            <span className="hst__chip hst__chip--clock" data-testid="hst-clock">
              {secondsLeft(view.phaseEndsAt, t)}
            </span>
          )}
        </header>

        <div className={`hst__vault hst__vault--${view.look}`} style={{ '--tick': `${view.tickMs}ms` } as CSSProperties}>
          <Floor plan={view.plan} />
          <i className="hst__stairs" style={at(view.plan.join('').indexOf('S'))} />
          <i
            className={`hst__portal${gateOpen ? ' hst__portal--open' : ''}`}
            data-testid="hst-exit"
            data-open={gateOpen}
            style={at(view.plan.join('').indexOf('X'))}
          />
          {view.guards.flatMap((g, i) => g.route.map((c) => <i key={`${i}.${c}`} className="hst__route" style={at(c)} />))}
          {view.gems.map((c) => (
            <i key={c} className="hst__gem" data-testid="hst-gem" style={at(c)} />
          ))}
          {view.guards.map((g, i) => (
            <i key={i} className={`hst__guard hst__guard--${g.dir}`} data-testid="hst-guard" style={at(g.at)}>
              {view.phase === 'play' && <i className="hst__alert" />}
            </i>
          ))}
          {crew.map((p) => {
            const k = view.thieves[p.id]!;
            // Thieves on one tile fan out, and their names stack so each one can be read.
            const here = crew.filter((q) => !view.thieves[q.id]!.out && view.thieves[q.id]!.at === k.at);
            const rank = Math.max(0, here.indexOf(p));
            // About two names fit under each row left below a tile; a taller stack goes up over the heads.
            const up = here.length > (ROWS - 1 - xy(k.at)[1]) * 2;
            return (
              <span
                key={p.id}
                className={`hst__thief${k.spotted ? ' hst__thief--spotted' : ''}${k.out ? ' hst__thief--out' : ''}${up ? ' hst__thief--up' : ''}`}
                data-testid="hst-thief"
                data-x={xy(k.at)[0]}
                data-y={xy(k.at)[1]}
                data-spotted={k.spotted}
                data-out={k.out}
                data-caught={k.caught}
                style={at(k.at, { '--player': p.color, '--lane': rank - (here.length - 1) / 2, '--rank': rank } as CSSProperties)}
              >
                <AvatarSprite key={k.caught} className="hst__body" avatar={p.avatar} label={p.name} action={k.spotted ? 'lose' : 'idle'} play />
                <span className="hst__tag">{p.name}</span>
              </span>
            );
          })}
          <i className="hst__dark" />
        </div>

        {banner && (
          <p key={banner} className="hst__banner" data-testid="hst-banner">
            {banner}
          </p>
        )}
        {view.phase === 'brief' && lookout && (
          <p className="hst__how">
            {lookout.name}: your phone shows the guards. Call the way!
            <br />
            Thieves: swipe to sneak, grab every gem, then reach the portal · {secondsLeft(view.phaseEndsAt, t)}
          </p>
        )}
      </div>
    );
  },

  Scene({ scene }: { scene: GuardMap }) {
    return (
      <div className="hst-pad">
        <div className={`hst__vault hst__vault--${scene.look} hst-pad__map`} data-testid="hst-map" style={{ '--tick': `${scene.tickMs}ms` } as CSSProperties}>
          <Floor plan={scene.plan} />
          {scene.guards.flatMap((g, i) => g.route.map((c) => <i key={`${i}.${c}`} className="hst__route" style={at(c)} />))}
          {scene.guards.flatMap((g, i) => g.sight.map((c) => <i key={`${i}.${c}`} className="hst__sight" style={at(c)} />))}
          {scene.guards.map((g, i) => (
            <i key={i} className={`hst__guard hst__guard--${g.dir}`} data-testid="hst-pad-guard" style={at(g.at)} />
          ))}
        </div>
      </div>
    );
  },
};
