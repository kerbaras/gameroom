import { useEffect, useRef } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { Drawing } from '@tapup/engine/client/drawing';
import { useTicker } from '@tapup/engine/client/clock';
import { EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import type { sketchAndGuess } from './logic';
import './sketch-and-guess.css';

type TvView = ReturnType<typeof sketchAndGuess.tvView>;

/** The kit fixtures that stand in the grass, each with where its foot is across the screen, in percent. */
const SCENERY = [
  ['spruce', 1], ['oak', 49.5], ['flower', 56], ['bush', 62], ['flower', 71], ['flower', 80], ['bush', 87], ['oak', 94], ['spruce', 99.5],
] as const;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

function Word({ mask }: { mask: string }) {
  return (
    <span className="sg-word" aria-label={mask.replace(/_/g, ' blank ')}>
      {[...mask].map((ch, i) => (
        <span key={i} className={ch === ' ' ? 'sg-word__gap' : 'sg-word__slot'}>
          {ch === '_' ? '' : ch}
        </span>
      ))}
    </span>
  );
}

export const sketchAndGuessUi: GameUi<never, TvView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const byId = new Map(players.map((p) => [p.id, p]));
    const drawer = byId.get(view.drawer);
    const left = secondsLeft(view.deadline, now());

    // Confetti goes off over a guesser the moment their guess is right.
    const bursts = useEffects<string>();
    const solvers = view.phase === 'choose' ? [] : Object.keys(view.gained).filter((id) => id !== view.drawer);
    const seen = useRef<string[]>(solvers);
    useEffect(() => {
      for (const id of solvers) if (!seen.current.includes(id)) bursts.start('confetti', id);
      seen.current = solvers;
    }, [solvers.join()]);

    return (
      <div className="sg">
        <div className="sg__scenery" aria-hidden="true">
          <i className="sg__fixture sg__fixture--cloud" />
          <i className="sg__fixture sg__fixture--cloud" />
          {SCENERY.map(([name, left]) => (
            <i key={left} className={`sg__fixture sg__fixture--${name}`} style={{ left: `${left}%` }} />
          ))}
          <i className="sg__ground" />
        </div>
        <div className="sg__board">
          <div className="sg__paper">
            <Drawing strokes={view.strokes} />
            {view.phase === 'choose' && <p className="sg__blank">?</p>}
          </div>
        </div>
        <div className="sg__side">
          <header className="sg__head">
            <p className="sg__turn">
              <PropSprite name="flag" play className="sg__flag" />
              Turn {view.turn} of {view.turn + view.turnsLeft}
            </p>
            {view.phase !== 'reveal' && (
              <p className={left <= 10 && view.phase === 'draw' ? 'sg__clock sg__clock--late' : 'sg__clock'}>{left}</p>
            )}
          </header>
          <p className="sg__status" data-testid="sg-status">
            {view.phase === 'reveal' ? (
              'The word was'
            ) : (
              <>
                <b style={{ color: drawer?.color }}>{view.drawerName}</b>
                {view.phase === 'choose' ? ' is picking a word' : ' is drawing'}
              </>
            )}
          </p>
          <p className={view.phase === 'reveal' ? 'sg__word sg__word--shown' : 'sg__word'} data-testid="sg-word">
            {view.phase === 'choose' ? 'Guessers, get your thumbs ready!' : <Word mask={view.mask} />}
          </p>
          <ol className="sg__feed">
            {view.feed.map((item) => {
              const by = byId.get(item.by);
              return (
                <li key={item.n} className={`sg__guess sg__guess--${item.kind}`}>
                  {by && <AvatarSprite className="sg__speaker" avatar={by.avatar} action={item.kind === 'solved' ? 'cheer' : 'idle'} frame={1} />}
                  <span className="sg__bubble">
                    <b style={{ color: by?.color }}>{by?.name}</b>
                    {item.kind === 'solved' ? ' got it!' : item.kind === 'close' ? ' is so close!' : `: ${item.text}`}
                  </span>
                </li>
              );
            })}
          </ol>
          <ul className="sg__cast">
            {players
              .filter((p) => p.id in view.scores)
              .map((p) => {
                const drawing = p.id === view.drawer;
                const scored = (view.gained[p.id] ?? 0) > 0;
                const role = drawing ? ' sg__actor--drawer' : scored ? ' sg__actor--solved' : '';
                const action: Action =
                  view.phase === 'reveal' ? (scored ? 'win' : 'lose')
                  : drawing ? (view.phase === 'choose' ? 'look' : 'ready')
                  : scored ? 'cheer' : 'idle';
                return (
                  <li key={p.id} className={`sg__actor${role}`} data-testid="sg-actor" data-action={action}>
                    {view.gained[p.id] !== undefined && <i className="sg__gain">+{view.gained[p.id]}</i>}
                    {scored && !drawing && <PropSprite name="heart" play className="sg__heart" />}
                    {bursts.live
                      .filter((burst) => burst.at === p.id)
                      .map(({ id, name }) => (
                        <EffectSprite key={id} name={name} className="sg__burst" onDone={() => bursts.end(id)} />
                      ))}
                    <AvatarSprite className="sg__body" avatar={p.avatar} action={action} play label={p.name} />
                    <span className="sg__name" style={{ color: p.color }}>
                      {p.name}
                    </span>
                    <b className="sg__points">{view.scores[p.id]}</b>
                  </li>
                );
              })}
          </ul>
        </div>
      </div>
    );
  },
};
