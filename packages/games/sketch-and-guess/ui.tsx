import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { inlineSizeContainer } from '@tapup/engine/client/container';
import { Drawing } from '@tapup/engine/client/drawing';
import { useTicker } from '@tapup/engine/client/clock';
import { useFit } from '@tapup/engine/client/fit';
import { EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import { CHOOSE_MS, DRAW_MS, type sketchAndGuess } from './logic';
import './sketch-and-guess.css';

type TvView = ReturnType<typeof sketchAndGuess.tvView>;

/** The low kit fixtures around the players and the trees at the screen's edges, each with where its foot is across it, in percent. */
const SCENERY = [
  ['spruce', 1], ['flower', 56], ['bush', 62], ['flower', 71], ['flower', 80], ['bush', 87], ['spruce', 99.5],
] as const;

/** This screen's clock can run a little behind the server's, so a phase that has just begun is held to its own length. */
const secondsLeft = (until: number, now: number, atMost: number) => Math.max(0, Math.ceil(Math.min(until - now, atMost) / 1000));

function Status({ name, color, does }: { name: string; color?: string; does: string }) {
  return (
    <p className="sg__status" data-testid="sg-status" ref={useFit<HTMLParagraphElement>(name + does)}>
      {name && <b style={{ color }}>{name}</b>}
      {does}
    </p>
  );
}

function Name({ name, color }: { name: string; color: string }) {
  return (
    <span className="sg__name" style={{ color }} ref={useFit<HTMLSpanElement>(name)}>
      {name}
    </span>
  );
}

/**
 * Keeps the feed as tall as the whole rows of guesses its parent has room for. Put the ref on the feed; `empty` says
 * there is no guess to measure a row by yet.
 */
function useWholeRows(empty: boolean) {
  const ref = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    const feed = ref.current;
    const room = feed?.parentElement;
    if (!feed || !room || empty) return;
    const fit = () => {
      // The oldest guess leaves the feed as new ones come: measure whichever is first now.
      const guess = feed.firstElementChild;
      if (!(guess instanceof HTMLElement)) return;
      const gap = parseFloat(getComputedStyle(feed).rowGap) || 0;
      const rows = Math.floor((room.clientHeight + gap) / (guess.offsetHeight + gap));
      feed.style.maxHeight = `${Math.max(0, rows * (guess.offsetHeight + gap) - gap)}px`;
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(room);
    return () => watcher.disconnect();
  }, [empty]);
  return ref;
}

function Guess({ item, by }: { item: TvView['feed'][number]; by?: Player }) {
  const says = item.kind === 'solved' ? ' got it!' : item.kind === 'close' ? ' is so close!' : `: ${item.text}`;
  return (
    <li className={`sg__guess sg__guess--${item.kind}`}>
      {by && <AvatarSprite className="sg__speaker" avatar={by.avatar} action={item.kind === 'solved' ? 'cheer' : 'idle'} frame={1} />}
      <span className="sg__bubble" ref={useFit<HTMLSpanElement>(by?.name + says)}>
        <b style={{ color: by?.color }}>{by?.name}</b>
        {says}
      </span>
    </li>
  );
}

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

export const sketchAndGuessUi: GameUi<TvView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const feed = useWholeRows(view.feed.length === 0);
    const byId = new Map(players.map((p) => [p.id, p]));
    const drawer = byId.get(view.drawer);
    const left = secondsLeft(view.deadline, now(), view.phase === 'choose' ? CHOOSE_MS : DRAW_MS);
    const cast = players.filter((p) => p.id in view.scores);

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
          <i className="sg__fixture sg__fixture--oak" />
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
          {view.phase === 'reveal' ? (
            <Status name="" does="The word was" />
          ) : (
            <Status name={view.drawerName} color={drawer?.color} does={view.phase === 'choose' ? ' is picking a word' : ' is drawing'} />
          )}
          <p className={view.phase === 'reveal' ? 'sg__word sg__word--shown' : 'sg__word'} data-testid="sg-word">
            {view.phase === 'choose' ? 'Guessers, get your thumbs ready!' : <Word mask={view.mask} />}
          </p>
          <div className="sg__talk">
            <ol className="sg__feed" ref={feed}>
              {view.feed.map((item) => (
                <Guess key={item.n} item={item} by={byId.get(item.by)} />
              ))}
            </ol>
          </div>
          <ul className={cast.length > 4 ? 'sg__cast sg__cast--crowd' : 'sg__cast'} style={{ '--players': cast.length } as CSSProperties}>
            {cast.map((p, at) => {
              const drawing = p.id === view.drawer;
              const gained = view.gained[p.id] ?? 0;
              const solved = gained > 0 && !drawing;
              const action: Action =
                view.phase === 'reveal' ? (gained ? 'win' : 'lose')
                : drawing ? (view.phase === 'choose' ? 'look' : 'ready')
                : solved ? 'cheer' : 'idle';
              return (
                <li key={p.id} ref={inlineSizeContainer} className="sg__actor" style={{ '--at': at } as CSSProperties} data-testid="sg-actor" data-action={action}>
                  {gained > 0 && <i className={solved ? 'sg__gain sg__gain--solved' : 'sg__gain'}>+{gained}</i>}
                  {solved && <PropSprite name="heart" play className="sg__heart" />}
                  {drawing && view.phase === 'draw' && p.connected && <i className="sg__pencil" />}
                  {bursts.live
                    .filter((burst) => burst.at === p.id)
                    .map(({ id, name }) => (
                      <EffectSprite key={id} name={name} className="sg__burst" onDone={() => bursts.end(id)} />
                    ))}
                  <AvatarSprite className="sg__body" avatar={p.avatar} action={action} play label={p.name} />
                  <div className="sg__label">
                    <b className="sg__points">{view.scores[p.id]}</b>
                    <Name name={p.name} color={p.color} />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    );
  },
};
