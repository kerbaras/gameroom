import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface, type SwipeDir } from '@tapup/engine/client/gestures';
import { CueSprite, EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { ROWS, step, type memoryMatch } from './logic';
import { Face } from './face';
import './memory-match.css';

type TvView = ReturnType<typeof memoryMatch.tvView>;
type PadView = ReturnType<typeof memoryMatch.padView>;
type Input = { card: number } | { cursor: number };

/** How long a pair that was just found, and the player who found it, celebrate on the TV. */
const CHEER_MS = 1600;
/** Where the confetti bursts over the finished board, in % of its width and height. */
const CONFETTI = [[14, 30], [38, 62], [62, 26], [86, 58]] as const;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

function TvCard({ number, face, owner, pointer, fresh, missed }: {
  number: number;
  face: string | null;
  /** Whoever matched this card. */
  owner: Player | undefined;
  /** The player in turn, when their phone points at this card. */
  pointer: Player | undefined;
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
      className={`mm-card${face ? ' mm-card--up' : ''}${owner ? ' mm-card--won' : ''}${pointer ? ' mm-card--cursor' : ''}`}
      data-testid={pointer ? 'mm-cursor' : undefined}
      style={owner ? ({ '--owner': owner.color } as CSSProperties) : undefined}
    >
      <div className="mm-card__flip">
        <div className="mm-card__back">
          <PropSprite name="gem" className="mm-card__gem" />
          <span className="mm-card__number">{number}</span>
        </div>
        <div className="mm-card__front" aria-hidden={!face}>
          {shown.current && (
            <Face face={shown.current} clip={fresh ? 'cheer' : missed ? 'refuse' : 'idle'} play={fresh || (face !== null && !owner)} />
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
      {pointer && (
        <AvatarSprite className="mm-card__pointer" avatar={pointer.avatar} action={fresh ? 'cheer' : 'look'} play label={pointer.name} />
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
    return (
      <div className="mm" style={{ '--player': current?.color } as CSSProperties}>
        <ol
          className={`mm__board${view.phase === 'miss' ? ' mm__board--miss' : ''}`}
          style={{ '--columns': view.cards.length / ROWS } as CSSProperties}
        >
          {view.cards.map((card, i) => (
            <TvCard key={i} number={i + 1} face={card.face} owner={card.owner ? byId.get(card.owner) : undefined}
              pointer={view.cursor === i ? current : undefined} fresh={fresh.includes(i)}
              missed={view.phase === 'miss' && !card.owner}
            />
          ))}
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
                  {view.phase === 'miss' ? 'missed. Remember these!' : 'swipe, then tap to flip'}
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

  Pad({ view, send }) {
    const canFlip = view.myTurn && view.phase === 'pick';
    // The card a tap would flip. It moves here first, so a slow link never makes a swipe feel lost;
    // the TV shows where it is.
    const [cursor, setCursor] = useState(view.cursor);
    // A buzz says "your turn", so nobody has to watch the phone for it.
    useEffect(() => {
      if (canFlip) navigator.vibrate?.([30, 60, 30]);
    }, [canFlip]);

    const move = (dir: SwipeDir) => {
      const next = step(view.open, cursor, dir);
      if (next === cursor) return;
      setCursor(next);
      send({ cursor: next });
      navigator.vibrate?.(5);
    };
    const flip = () => {
      if (!view.open[cursor]) return;
      send({ card: cursor });
      navigator.vibrate?.(8);
    };
    const [title, hint] =
      view.phase === 'done'
        ? ['All pairs found!', '']
        : view.phase === 'miss'
          ? ['No match', 'Remember them!']
          : view.myTurn
            ? ['Your turn', 'Swipe to a card, tap to flip']
            : [`${view.turnName}'s turn`, 'Watch the TV'];

    return (
      <GestureSurface
        className="mm-pad"
        data-state={canFlip ? 'go' : 'wait'}
        aria-label={canFlip ? 'Swipe to a card, tap to flip' : title}
        disabled={!canFlip}
        onSwipe={move}
        onTap={flip}
      >
        <span className="mm-pad__title">{title}</span>
        {canFlip && (
          <span className="mm-pad__cues">
            <CueSprite name="swipeRight" />
            <CueSprite name="tap" />
          </span>
        )}
        <span className="mm-pad__hint">{hint}</span>
      </GestureSurface>
    );
  },
};
