import { useEffect, useState, type CSSProperties } from 'react';
import type { GameUi } from '../../shared/game-sdk';
import { useTicker } from '../../client/clock';
import type { memoryMatch } from './logic';
import './memory-match.css';

type TvView = ReturnType<typeof memoryMatch.tvView>;
type PadView = ReturnType<typeof memoryMatch.padView>;
type Input = { card: number };

const ROWS = 4;
const PAD_COLUMNS = 4;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

export const memoryMatchUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const byId = new Map(players.map((p) => [p.id, p]));
    const current = view.turn === null ? undefined : byId.get(view.turn);
    const left = view.cards.filter((c) => c.owner === null).length / 2;
    return (
      <div className="mm" style={{ '--player': current?.color } as CSSProperties}>
        <p className="mm__status" data-testid="mm-status">
          {view.phase === 'done' ? (
            'All pairs found!'
          ) : (
            <>
              <b>
                {current?.glyph} {current?.name}
              </b>
              {view.phase === 'miss' ? ' missed. Remember these!' : `, flip a card · ${secondsLeft(view.deadline, now())}`}
            </>
          )}
        </p>
        <ol className="mm__board" style={{ '--columns': view.cards.length / ROWS } as CSSProperties}>
          {view.cards.map((card, i) => (
            <li
              key={i}
              className={`mm-card${card.face ? ' mm-card--up' : ''}${card.owner ? ' mm-card--won' : ''}`}
              style={card.owner ? ({ '--owner': byId.get(card.owner)?.color } as CSSProperties) : undefined}
            >
              {card.face ?? i + 1}
            </li>
          ))}
        </ol>
        <ul className="mm__scores">
          {players
            .filter((p) => p.id in view.scores)
            .map((p) => (
              <li
                key={p.id}
                className={p.id === view.turn ? 'mm__score mm__score--turn' : 'mm__score'}
                style={{ '--player': p.color } as CSSProperties}
              >
                {p.glyph} {p.name} <b>{view.scores[p.id]}</b>
              </li>
            ))}
          <li className="mm__score mm__score--left">{left} left</li>
        </ul>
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
