import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { useFit } from '@tapup/engine/client/fit';
import { EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import type { memoryMatch } from './logic';
import { Face } from './face';
import './memory-match.css';

type TvView = ReturnType<typeof memoryMatch.tvView>;

/** How long a pair that was just found, and the player who found it, celebrate on the TV: one whole cheer of the kit's clip. */
const CHEER_MS = 1132;
/** Where the confetti bursts over the finished board, in % of its width and height. */
const CONFETTI = [[14, 30], [38, 62], [62, 26], [86, 58]] as const;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/** A player's name, in letters small enough for all of it to show in the room it has. */
function Name({ as: Tag, name, className }: { as: 'b' | 'span'; name: string; className?: string }) {
  return (
    <Tag className={className} ref={useFit<HTMLElement>(name)}>
      {name}
    </Tag>
  );
}

function TvCard({ number, face, won, owner, pointed, fresh, missed }: {
  number: number;
  face: string | null;
  /** Its pair was found. */
  won: boolean;
  /** Whoever found it, unless they left the room since. */
  owner: Player | undefined;
  /** The phone of the player in turn points at this card. */
  pointed: boolean;
  /** Its pair was found a moment ago. */
  fresh: boolean;
  /** It is one of two cards that did not match. */
  missed: boolean;
}) {
  // The face stays painted while the card turns back over.
  const shown = useRef(face);
  if (face) shown.current = face;
  return (
    <li
      className={`mm-card${face ? ' mm-card--up' : ''}${won ? ' mm-card--won' : ''}${fresh ? ' mm-card--fresh' : ''}${pointed ? ' mm-card--cursor' : ''}`}
      data-testid={pointed ? 'mm-cursor' : undefined} aria-current={pointed || undefined}
      style={owner ? ({ '--owner': owner.color } as CSSProperties) : undefined}
    >
      <div className="mm-card__flip">
        <div className="mm-card__back">
          <PropSprite name="gem" className="mm-card__gem" />
          <span className="mm-card__number">{number}</span>
        </div>
        <div className="mm-card__front" aria-hidden={!face}>
          {shown.current && (
            <Face face={shown.current} clip={fresh ? 'cheer' : missed ? 'refuse' : 'idle'} play={fresh || (face !== null && !won)} />
          )}
          {owner && <AvatarSprite className="mm-card__owner" avatar={owner.avatar} label={owner.name} />}
        </div>
      </div>
      {fresh && (
        <>
          <EffectSprite name="pop" className="mm-card__fx" />
          <EffectSprite name="star" className="mm-card__fx" />
        </>
      )}
    </li>
  );
}

export const memoryMatchUi: GameUi<never, TvView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const byId = new Map(players.map((p) => [p.id, p]));
    const current = view.turn === null ? undefined : byId.get(view.turn);
    const seconds = secondsLeft(view.deadline, now());

    // The cards of a pair found a moment ago. A TV that opens on a game under way celebrates nothing.
    const owners = view.cards.map((card) => card.owner);
    const known = useRef(owners);
    const found = owners.filter(Boolean).length;
    const [fresh, setFresh] = useState<number[]>([]);
    useEffect(() => {
      const pair = owners.flatMap((owner, i) => (owner && !known.current[i] ? [i] : []));
      known.current = owners;
      if (!pair.length) return;
      setFresh(pair);
      const timer = window.setTimeout(() => setFresh([]), CHEER_MS);
      return () => window.clearTimeout(timer);
    }, [found]);
    const cheering = fresh.length > 0;

    const seated = players.filter((p) => p.id in view.scores);
    const best = Math.max(...seated.map((p) => view.scores[p.id]!));
    const winners = seated.filter((p) => view.scores[p.id] === best);
    const columns = view.cards.length / view.rows;
    return (
      <div className="mm" style={{ '--player': current?.color } as CSSProperties}>
        <ol
          className={`mm__board${view.phase === 'miss' ? ' mm__board--miss' : ''}`}
          style={{ '--columns': columns, '--rows': view.rows } as CSSProperties}
        >
          {view.cards.map((card, i) => (
            <TvCard key={i} number={i + 1} face={card.face} won={card.owner !== null} owner={card.owner ? byId.get(card.owner) : undefined}
              pointed={view.cursor === i} fresh={fresh.includes(i)}
              missed={view.phase === 'miss' && !card.owner}
            />
          ))}
          {/* One sprite for the whole turn, so its clip plays on while it moves from card to card. */}
          {view.cursor !== null && current && (
            <li
              className="mm__pointer" aria-hidden
              style={{ '--column': view.cursor % columns, '--row': Math.floor(view.cursor / columns) } as CSSProperties}
            >
              <AvatarSprite avatar={current.avatar} action={fresh.includes(view.cursor) ? 'cheer' : 'look'} play label={current.name} />
            </li>
          )}
          {view.phase === 'done' &&
            CONFETTI.map(([left, top]) => (
              <li key={left} className="mm__confetti" style={{ left: `${left}%`, top: `${top}%` }} aria-hidden>
                <EffectSprite name="confetti" />
              </li>
            ))}
        </ol>
        <aside className="mm__side">
          <h2 className="mm__title">Memory Match</h2>
          <div className={`mm__turn${view.phase === 'done' ? ' mm__turn--done' : ''}`}>
            {current && (
              <AvatarSprite
                className="mm__player" avatar={current.avatar} play label={current.name}
                action={view.phase === 'miss' || view.phase === 'late' ? 'lose' : cheering ? 'cheer' : 'idle'}
              />
            )}
            {view.phase === 'done' && (
              <div className="mm__winners" style={{ '--winners': winners.length } as CSSProperties}>
                {winners.map((p) => (
                  <AvatarSprite key={p.id} className="mm__player" avatar={p.avatar} action="win" play label={p.name} />
                ))}
              </div>
            )}
            <p className="mm__status" data-testid="mm-status">
              {view.phase === 'done' ? (
                'All pairs found!'
              ) : (
                <>
                  <Name as="b" name={current?.name ?? ''} />
                  {view.phase === 'miss' ? 'missed. Remember these!' : view.phase === 'late' ? 'ran out of time!' : 'swipe, then tap to flip'}
                </>
              )}
            </p>
            {view.phase === 'pick' && (
              <p className={`mm__clock${seconds <= 5 ? ' mm__clock--low' : ''}`} data-testid="mm-clock">
                {seconds}
              </p>
            )}
          </div>
          <ul className="mm__scores" style={{ '--seats': seated.length } as CSSProperties}>
            {seated.map((p) => (
              <li
                key={p.id}
                className={p.id === view.turn ? 'mm__score mm__score--turn' : 'mm__score'}
                style={{ '--player': p.color } as CSSProperties}
                data-testid="mm-score"
              >
                <AvatarSprite className="mm__avatar" avatar={p.avatar} label={p.name} />
                <Name as="span" className="mm__name" name={p.name} />
                <b>{view.scores[p.id]}</b>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    );
  },
};
