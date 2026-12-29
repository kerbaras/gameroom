import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '../../shared/game-sdk';
import { useTicker } from '../../client/clock';
import type { memoryMatch } from './logic';
import { sprite } from './art';
import './memory-match.css';

type TvView = ReturnType<typeof memoryMatch.tvView>;
type PadView = ReturnType<typeof memoryMatch.padView>;
type Input = { card: number };

const ROWS = 4;
const PAD_COLUMNS = 4;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

function Face({ face }: { face: string }) {
  const src = sprite(face);
  return src ? <img className="mm-card__sprite" src={src} alt="" /> : <span className="mm-card__emoji">{face}</span>;
}

function TvCard({ number, face, owner }: { number: number; face: string | null; owner: string | undefined }) {
  // The face stays painted while the card turns back over.
  const shown = useRef(face);
  if (face) shown.current = face;
  const back = sprite('back');
  return (
    <li
      className={`mm-card${face ? ' mm-card--up' : ''}${owner ? ' mm-card--won' : ''}`}
      style={owner ? ({ '--owner': owner } as CSSProperties) : undefined}
    >
      <div className="mm-card__flip">
        <div className="mm-card__back" style={back ? { backgroundImage: `url(${back})` } : undefined}>
          <span className="mm-card__number">{number}</span>
        </div>
        <div className="mm-card__front" aria-hidden={!face}>{shown.current && <Face face={shown.current} />}</div>
      </div>
    </li>
  );
}

export const memoryMatchUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const byId = new Map(players.map((p) => [p.id, p]));
    const current = view.turn === null ? undefined : byId.get(view.turn);
    const seconds = secondsLeft(view.deadline, now());
    return (
      <div className="mm" style={{ '--player': current?.color } as CSSProperties}>
        <ol
          className={`mm__board${view.phase === 'miss' ? ' mm__board--miss' : ''}`}
          style={{ '--columns': view.cards.length / ROWS } as CSSProperties}
        >
          {view.cards.map((card, i) => (
            <TvCard key={i} number={i + 1} face={card.face} owner={card.owner ? byId.get(card.owner)?.color : undefined} />
          ))}
        </ol>
        <aside className="mm__side">
          <h2 className="mm__title">Memory Match</h2>
          <div className="mm__turn">
            <p className="mm__status" data-testid="mm-status">
              {view.phase === 'done' ? (
                'All pairs found!'
              ) : (
                <>
                  <b>
                    {current?.glyph} {current?.name}
                  </b>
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
          <ul className="mm__scores">
            {players
              .filter((p) => p.id in view.scores)
              .map((p) => (
                <li
                  key={p.id}
                  className={p.id === view.turn ? 'mm__score mm__score--turn' : 'mm__score'}
                  style={{ '--player': p.color } as CSSProperties}
                >
                  <span className="mm__name">
                    {p.glyph} {p.name}
                  </span>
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
    const status =
      view.phase === 'done'
        ? 'All pairs found!'
        : view.phase === 'miss'
          ? view.myTurn
            ? 'No match. Remember them!'
            : `${view.turnName} missed. Remember them!`
          : view.myTurn
            ? `Your turn: flip a card · ${secondsLeft(view.deadline, now())}`
            : `${view.turnName}'s turn. Watch the TV.`;

    return (
      <div className="mm-pad">
        <p className={canFlip ? 'mm-pad__status mm-pad__status--go' : 'mm-pad__status'} data-testid="mm-pad-status">
          {status}
        </p>
        <div className="mm-pad__board" style={{ '--columns': PAD_COLUMNS } as CSSProperties}>
          {view.cards.map((card, i) => (
            <button
              key={i}
              className={`mm-key${card.face ? ' mm-key--up' : ''}${card.owner ? ' mm-key--won' : ''}${tapped === i ? ' mm-key--tapped' : ''}`}
              disabled={!canFlip || card.face !== null}
              aria-label={card.face ? `Card ${i + 1}: ${card.face}` : `Card ${i + 1}`}
              onClick={() => {
                setTapped(i);
                send({ card: i });
                navigator.vibrate?.(8);
              }}
            >
              {card.face ?? i + 1}
            </button>
          ))}
        </div>
        <p className="mm-pad__score">
          Your pairs: <b>{view.score}</b>
        </p>
      </div>
    );
  },
};
