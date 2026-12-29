import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi, Player } from '../../engine/game-sdk';
import { AvatarSprite } from '../../engine/client/avatar';
import { useTicker } from '../../engine/client/clock';
import { GestureSurface, type SwipeDir } from '../../engine/client/gestures';
import { ROWS, type memoryMatch } from './logic';
import { sprite } from './art';
import './memory-match.css';

type TvView = ReturnType<typeof memoryMatch.tvView>;
type PadView = ReturnType<typeof memoryMatch.padView>;
type Input = { card: number } | { cursor: number };

const STEP: Record<SwipeDir, [column: number, row: number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/** How long the player in turn cheers on the TV after finding a pair. */
const CHEER_MS = 1600;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

function Face({ face }: { face: string }) {
  const src = sprite(face);
  return src ? <img className="mm-card__sprite" src={src} alt={face} /> : <span className="mm-card__emoji">{face}</span>;
}

function TvCard({ number, face, owner, pointer, cheering }: {
  number: number;
  face: string | null;
  /** Whoever matched this card. */
  owner: Player | undefined;
  /** The player in turn, when their phone points at this card. */
  pointer: Player | undefined;
  cheering: boolean;
}) {
  // The face stays painted while the card turns back over.
  const shown = useRef(face);
  if (face) shown.current = face;
  const back = sprite('back');
  return (
    <li
      className={`mm-card${face ? ' mm-card--up' : ''}${owner ? ' mm-card--won' : ''}${pointer ? ' mm-card--cursor' : ''}`}
      data-testid={pointer ? 'mm-cursor' : undefined}
      style={owner ? ({ '--owner': owner.color } as CSSProperties) : undefined}
    >
      <div className="mm-card__flip">
        <div className="mm-card__back" style={back ? { backgroundImage: `url(${back})` } : undefined}>
          <span className="mm-card__number">{number}</span>
        </div>
        <div className="mm-card__front" aria-hidden={!face}>
          {shown.current && <Face face={shown.current} />}
          {owner && <AvatarSprite className="mm-card__owner" avatar={owner.avatar} label={owner.name} />}
        </div>
      </div>
      {pointer && (
        <AvatarSprite className="mm-card__pointer" avatar={pointer.avatar} action={cheering ? 'cheer' : 'look'} play label={pointer.name} />
      )}
    </li>
  );
}

export const memoryMatchUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const byId = new Map(players.map((p) => [p.id, p]));
    const current = view.turn === null ? undefined : byId.get(view.turn);
    const seconds = secondsLeft(view.deadline, now());

    const found = view.cards.filter((card) => card.owner).length;
    const [cheering, setCheering] = useState(false);
    useEffect(() => {
      if (!found) return;
      setCheering(true);
      const timer = window.setTimeout(() => setCheering(false), CHEER_MS);
      return () => window.clearTimeout(timer);
    }, [found]);

    const seated = players.filter((p) => p.id in view.scores);
    const best = Math.max(...seated.map((p) => view.scores[p.id]!));
    return (
      <div className="mm" style={{ '--player': current?.color } as CSSProperties}>
        <ol
          className={`mm__board${view.phase === 'miss' ? ' mm__board--miss' : ''}`}
          style={{ '--columns': view.cards.length / ROWS } as CSSProperties}
        >
          {view.cards.map((card, i) => (
            <TvCard key={i} number={i + 1} face={card.face} owner={card.owner ? byId.get(card.owner) : undefined}
              pointer={view.cursor === i ? current : undefined} cheering={cheering}
            />
          ))}
        </ol>
        <aside className="mm__side">
          <h2 className="mm__title">Memory Match</h2>
          <div className={`mm__turn${view.phase === 'done' ? ' mm__turn--done' : ''}`}>
            {current && (
              <AvatarSprite
                className="mm__player" avatar={current.avatar} play label={current.name}
                action={view.phase === 'miss' ? 'lose' : cheering ? 'cheer' : 'idle'}
              />
            )}
            {view.phase === 'done' && (
              <div className="mm__winners">
                {seated.filter((p) => view.scores[p.id] === best).map((p) => (
                  <AvatarSprite key={p.id} className="mm__player" avatar={p.avatar} action="win" play label={p.name} />
                ))}
              </div>
            )}
            <p className="mm__status" data-testid="mm-status">
              {view.phase === 'done' ? (
                'All pairs found!'
              ) : (
                <>
                  <b>{current?.name}</b>
                  {view.phase === 'miss' ? 'missed. Remember these!' : 'flip a card'}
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
                <span className="mm__name">{p.name}</span>
                <b>{view.scores[p.id]}</b>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker(250);
    // The card just tapped, lit until the server's view shows it.
    const [tapped, setTapped] = useState<number | null>(null);
    useEffect(() => setTapped(null), [view]);

    const canFlip = view.myTurn && view.phase === 'pick';
    // The card a tap would flip. Swipes move it one card at a time and stop at the edges.
    const [cursor, setCursor] = useState(view.cursor);
    const columns = view.cards.length / ROWS;
    const move = (dir: SwipeDir) => {
      const column = (cursor % columns) + STEP[dir][0];
      const next = cursor + STEP[dir][0] + STEP[dir][1] * columns;
      if (column < 0 || column >= columns || next < 0 || next >= view.cards.length) return;
      setCursor(next);
      send({ cursor: next });
      navigator.vibrate?.(5);
    };
    const flip = () => {
      if (!canFlip || view.cards[cursor]?.face !== null) return;
      setTapped(cursor);
      send({ card: cursor });
      navigator.vibrate?.(8);
    };
    const status =
      view.phase === 'done'
        ? 'All pairs found!'
        : view.phase === 'miss'
          ? view.myTurn
            ? 'No match. Remember them!'
            : `${view.turnName} missed. Remember them!`
          : view.myTurn
            ? `Your turn: swipe to a card, tap to flip · ${secondsLeft(view.deadline, now())}`
            : `${view.turnName}'s turn. Watch the TV.`;

    return (
      <div className="mm-pad">
        <p className={canFlip ? 'mm-pad__status mm-pad__status--go' : 'mm-pad__status'} data-testid="mm-pad-status">
          {status}
        </p>
        <GestureSurface
          className="mm-pad__board"
          style={{ '--columns': columns } as CSSProperties}
          aria-label={`Card ${cursor + 1} selected. Swipe to move, tap to flip.`}
          onSwipe={move}
          onTap={flip}
        >
          {view.cards.map((card, i) => (
            <span
              key={i}
              className={`mm-key${canFlip && card.face === null ? '' : ' mm-key--off'}${card.face ? ' mm-key--up' : ''}${card.owner ? ' mm-key--won' : ''}${tapped === i ? ' mm-key--tapped' : ''}${cursor === i ? ' mm-key--cursor' : ''}`}
              data-testid="mm-key"
            >
              {card.face ?? i + 1}
            </span>
          ))}
        </GestureSurface>
        <p className="mm-pad__score">
          Your pairs: <b>{view.score}</b>
        </p>
      </div>
    );
  },
};
