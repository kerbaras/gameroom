import { memo, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { CueSprite, EffectSprite } from '@tapup/engine/client/sprites';
import type { Action } from '@tapup/engine/avatar';
import { CardArt, CardBack } from './art';
import { FIXTURES, GROUND, SHORE, WISPS, variantAt } from './kit';
import { MAX_CLUE, type daydream } from './logic';
import './daydream.css';

type TvView = ReturnType<typeof daydream.tvView>;
type PadView = ReturnType<typeof daydream.padView>;
type Input =
  | { type: 'clue'; card: number; clue: string }
  | { type: 'play'; cards: number[] }
  | { type: 'vote'; card: number };

/** How far a finger must travel before a drag counts as a swipe, in px. */
const SWIPE_PX = 44;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

function listNames(ids: string[], names: Record<string, string>): string {
  const list = ids.map((id) => names[id] ?? '?');
  return list.length <= 3 ? list.join(', ') : `${list.slice(0, 3).join(', ')} +${list.length - 3}`;
}

/** The clue as it was typed, or who to listen to when it was said out loud; on the TV the storyteller stands beside it. */
function Clue({ view, teller }: { view: Pick<TvView, 'clue' | 'teller' | 'names'>; teller?: Player }) {
  if (view.clue === null) return null;
  if (view.clue !== '') return <>“{view.clue}”</>;
  return (
    <>
      {teller && <AvatarSprite className="dd__teller" avatar={teller.avatar} action="wave" play label="" />}
      Listen to {view.names[view.teller] ?? 'the storyteller'}
    </>
  );
}

/**
 * One big card at a time: swipe sideways to browse, flick up to send the card to the TV,
 * flick down to take it back. Arrow keys do the same.
 */
function Deck({
  cards,
  first = 0,
  badge,
  onUp,
  onDown,
}: {
  cards: number[];
  /** Index of the card shown first. */
  first?: number;
  badge?: (card: number, index: number) => string | null;
  onUp?: (card: number) => void;
  onDown?: (card: number) => void;
}) {
  const [index, setIndex] = useState(first);
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const at = Math.min(index, cards.length - 1);
  const current = cards[at];

  const move = (by: number) => setIndex(Math.max(0, Math.min(cards.length - 1, at + by)));
  const up = () => current !== undefined && onUp?.(current);
  const down = () => current !== undefined && onDown?.(current);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY };
    setDrag({ dx: 0, dy: 0 });
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (start.current) setDrag({ dx: e.clientX - start.current.x, dy: e.clientY - start.current.y });
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const dx = e.clientX - start.current.x;
    const dy = e.clientY - start.current.y;
    start.current = null;
    setDrag(null);
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
    if (Math.abs(dx) > Math.abs(dy)) move(dx < 0 ? 1 : -1);
    else if (dy < 0) up();
    else down();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') move(-1);
    else if (e.key === 'ArrowRight') move(1);
    else if (e.key === 'ArrowUp') up();
    else if (e.key === 'ArrowDown') down();
  };

  return (
    <>
      <div
        className={drag ? 'dd-deck dd-deck--drag' : 'dd-deck'}
        data-testid="dd-deck"
        data-card={current}
        role="listbox"
        aria-label="Cards"
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          start.current = null;
          setDrag(null);
        }}
        onKeyDown={onKeyDown}
      >
        {cards.map((card, i) => {
          const offset = i - at;
          if (Math.abs(offset) > 1) return null;
          const label = badge?.(card, i) ?? null;
          const dx = drag?.dx ?? 0;
          const dy = offset === 0 ? (drag?.dy ?? 0) : 0;
          return (
            <div
              key={card}
              className={offset === 0 ? 'dd-deck__card dd-deck__card--front' : 'dd-deck__card'}
              role="option"
              aria-selected={offset === 0}
              style={{ transform: `translate(calc(-50% + ${offset * 84}% + ${dx}px), calc(-50% + ${dy}px)) scale(${offset === 0 ? 1 : 0.84})` }}
            >
              <CardArt card={card} />
              {label && <span className="dd-deck__badge">{label}</span>}
            </div>
          );
        })}
      </div>
      <p className="dd-dots" aria-hidden="true">
        {cards.map((card, i) => (
          <span key={card} className={i === at ? 'dd-dots__dot dd-dots__dot--on' : 'dd-dots__dot'} />
        ))}
      </p>
    </>
  );
}

function Minis({ cards }: { cards: number[] }) {
  return (
    <div className="dd-minis">
      {cards.map((card) => (
        <div key={card} className="dd-minis__card">
          <CardArt card={card} />
        </div>
      ))}
    </div>
  );
}

/**
 * The stage, all of it from the Sunset Club sprite kit: its night scenery, a shore of its moon tiles for the cast to
 * stand on, its fixtures swaying along the shore and its wisps drifting over the water.
 */
const Scene = memo(function Scene() {
  return (
    <div className="dd__scene" aria-hidden="true">
      {WISPS.map((wisp, i) => (
        <i key={i} className="dd__wisp" style={{ left: `${wisp.x}vw`, bottom: `${wisp.y}vw`, animationDelay: `${wisp.delay}s, ${wisp.delay * 3}s` }} />
      ))}
      <div className="dd__ground">
        {Array.from({ length: GROUND.rows * GROUND.cols }, (_, i) => {
          const x = i % GROUND.cols;
          const y = Math.floor(i / GROUND.cols);
          return <i key={i} style={{ backgroundPosition: `${(variantAt(x, y) / 3) * 100}% ${y === 0 ? 0 : 100}%` }} />;
        })}
      </div>
      {SHORE.map(({ name, x, scale = 1, delay = 0 }, i) => (
        <i
          key={i}
          className="dd__fixture"
          style={{ '--row': FIXTURES.indexOf(name), '--x': `${x}vw`, '--scale': scale, animationDelay: `${delay}s` } as CSSProperties}
        />
      ))}
    </div>
  );
});

/** What a player's avatar does at the foot of the stage: think while the room waits on them, then take the result. */
function castAction(view: TvView, id: string): Action {
  if (view.phase === 'reveal') return (view.gained[id] ?? 0) > 0 ? 'cheer' : 'lose';
  return view.waiting.includes(id) ? 'look' : 'idle';
}

function tvHeadline(view: TvView, teller: Player | undefined, seconds: number): { title: ReactNode; sub: ReactNode } {
  const name = teller?.name ?? 'The storyteller';
  const waiting = view.waiting.length ? ` Waiting for ${listNames(view.waiting, view.names)}.` : '';
  switch (view.phase) {
    case 'clue':
      return {
        title: (
          <>
            <b>
              {teller && <AvatarSprite className="dd__teller" avatar={teller.avatar} action="wave" play label="" />}
              {name}
            </b>{' '}
            is the storyteller
          </>
        ),
        sub: `Choose a card on your phone and give it a clue · ${seconds}`,
      };
    case 'pick':
      return {
        title: <Clue view={view} teller={teller} />,
        sub: `Everyone else: flick up ${view.need === 1 ? 'the card that fits' : `${view.need} cards that fit`} the clue · ${seconds}.${waiting}`,
      };
    case 'vote':
      return { title: <Clue view={view} teller={teller} />, sub: `Which card is ${name}'s? Vote on your phone · ${seconds}.${waiting}` };
    case 'reveal': {
      const story = view.lineup.findIndex((l) => l.card === view.storyCard);
      const found = view.lineup[story]?.voters.length ?? 0;
      const guessers = Object.keys(view.scores).length - 1;
      const verdict = found === 0 ? 'Nobody found it' : found === guessers ? 'Everybody found it' : `${found} of ${guessers} found it`;
      return { title: <Clue view={view} teller={teller} />, sub: `${name}'s card was number ${story + 1}. ${verdict}.` };
    }
    case 'skip':
      return {
        title: view.skipped === 'left' ? 'The storyteller left' : `${name} ran out of time`,
        sub: 'Next storyteller coming up',
      };
  }
}

export const daydreamUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const byId = new Map(players.map((p) => [p.id, p]));
    const teller = byId.get(view.teller);
    const { title, sub } = tvHeadline(view, teller, secondsLeft(view.deadline, now()));
    const backs = view.phase === 'clue' ? 1 : view.down;

    return (
      <div className="dd" style={{ '--player': teller?.color } as CSSProperties}>
        <Scene />
        <header className="dd__head">
          <p className="dd__round">
            Round {view.round} of {view.rounds}
          </p>
          <p className={(view.clue?.length ?? 0) > 24 ? 'dd__title dd__title--long' : 'dd__title'} data-testid="dd-title">
            {title}
          </p>
          <p className="dd__sub" data-testid="dd-sub">
            {sub}
          </p>
        </header>

        <ol className={`dd__table${view.phase === 'reveal' ? ' dd__table--reveal' : ''}${view.lineup.length > 5 ? ' dd__table--many' : ''}`}>
          {Array.from({ length: backs }, (_, i) => (
            <li key={`back-${i}`} className="dd-slot dd-slot--back">
              <div className="dd-slot__card">
                <CardBack />
              </div>
            </li>
          ))}
          {view.lineup.map((entry, i) => {
            const owner = entry.owner === null ? undefined : byId.get(entry.owner);
            const isStory = entry.card === view.storyCard;
            return (
              <li
                key={entry.card}
                className={`dd-slot${isStory ? ' dd-slot--story' : ''}`}
                style={{ '--owner': owner?.color } as CSSProperties}
                data-testid="dd-slot"
              >
                {isStory && view.phase === 'reveal' && <EffectSprite name="star" className="dd-slot__star" />}
                <div className="dd-slot__card">
                  <CardArt card={entry.card} />
                  <span className="dd-slot__number">{i + 1}</span>
                  {entry.voters.length > 0 && (
                    <span className="dd-slot__votes">
                      {entry.voters.map((id) => {
                        const voter = byId.get(id);
                        return (
                          voter && (
                            <i key={id} data-testid="dd-voter" style={{ '--player': voter.color } as CSSProperties}>
                              <AvatarSprite avatar={voter.avatar} label={voter.name} />
                            </i>
                          )
                        );
                      })}
                    </span>
                  )}
                </div>
                {view.phase === 'reveal' && (
                  <p className="dd-slot__owner" data-testid="dd-owner">
                    {owner && <AvatarSprite avatar={owner.avatar} label="" />}
                    <span>{view.names[entry.owner ?? ''] ?? 'Left'}</span>
                  </p>
                )}
              </li>
            );
          })}
        </ol>

        <ul className={players.length > 5 ? 'dd__cast dd__cast--many' : 'dd__cast'}>
          {players
            .filter((p) => p.id in view.scores)
            .map((p) => {
              const gained = view.phase === 'reveal' ? (view.gained[p.id] ?? 0) : 0;
              const thinking = view.waiting.includes(p.id);
              return (
                <li
                  key={p.id}
                  className={p.id === view.teller ? 'dd__player dd__player--teller' : 'dd__player'}
                  style={{ '--player': p.color } as CSSProperties}
                  data-testid="dd-player"
                  data-action={castAction(view, p.id)}
                >
                  {gained > 0 && <em className="dd__gain">+{gained}</em>}
                  {thinking && <i className="dd__thinking" aria-hidden="true" />}
                  <AvatarSprite className="dd__avatar" avatar={p.avatar} action={castAction(view, p.id)} play label="" />
                  <p className="dd__plate">
                    <span>{p.name}</span> <b>{view.scores[p.id]}</b>
                  </p>
                </li>
              );
            })}
        </ul>
      </div>
    );
  },

  Pad({ view, me, send, now }) {
    useTicker(250);
    const [staged, setStaged] = useState<number[]>([]);
    const [clue, setClue] = useState('');
    useEffect(() => {
      setStaged([]);
      setClue('');
    }, [view.round, view.phase]);

    const isTeller = view.teller === me.id;
    const tellerName = view.names[view.teller] ?? 'The storyteller';
    const seconds = secondsLeft(view.deadline, now());
    const waitingFor = view.waiting.length;
    const buzz = () => navigator.vibrate?.(10);

    let status: ReactNode;
    let body: ReactNode = null;
    let hint: string | null = null;
    let go = false;

    if (view.phase === 'clue' && isTeller) {
      go = true;
      status = `You are the storyteller · ${seconds}`;
      hint = 'Swipe to choose a card, then flick it up';
      body = (
        <>
          <input
            className="dd-pad__clue-input"
            value={clue}
            maxLength={MAX_CLUE}
            onChange={(e) => setClue(e.target.value)}
            placeholder="Type a clue or say it"
            aria-label="Your clue"
            enterKeyHint="done"
            autoComplete="off"
          />
          <Deck
            key="tell"
            cards={view.hand}
            onUp={(card) => {
              buzz();
              send({ type: 'clue', card, clue });
            }}
          />
        </>
      );
    } else if (view.phase === 'clue') {
      status = `${tellerName} is dreaming up a clue…`;
      hint = 'Swipe to look through your hand';
      body = <Deck key="browse" cards={view.hand} />;
    } else if (view.phase === 'pick' && !isTeller && view.played.length === 0) {
      go = true;
      status = `Bluff: which card fits? · ${seconds}`;
      hint =
        view.need === 1
          ? 'Swipe to choose, flick up to play it'
          : `Flick up ${view.need} cards (${staged.length} of ${view.need}), flick down to take one back`;
      body = (
        <Deck
          key="pick"
          cards={view.hand}
          badge={(card) => (staged.includes(card) ? 'Picked' : null)}
          onUp={(card) => {
            if (staged.includes(card)) return;
            buzz();
            const cards = [...staged, card];
            if (cards.length < view.need) setStaged(cards);
            else send({ type: 'play', cards });
          }}
          onDown={(card) => setStaged(staged.filter((c) => c !== card))}
        />
      );
    } else if (view.phase === 'pick') {
      status = isTeller ? 'Your card is in.' : 'Played!';
      hint = `Waiting for ${waitingFor} more…`;
      body = <Minis cards={view.played} />;
    } else if (view.phase === 'vote' && !isTeller && view.vote === null) {
      go = true;
      status = `Which card is ${tellerName}'s? · ${seconds}`;
      hint = 'Swipe to choose, flick up to vote';
      body = (
        <Deck
          key="vote"
          cards={view.lineup.map((l) => l.card)}
          first={Math.max(0, view.lineup.findIndex((l) => !view.played.includes(l.card)))}
          badge={(card, i) => (view.played.includes(card) ? `${i + 1} · yours` : `${i + 1}`)}
          onUp={(card) => {
            if (view.played.includes(card)) return;
            buzz();
            send({ type: 'vote', card });
          }}
        />
      );
    } else if (view.phase === 'vote') {
      status = isTeller ? 'They are voting. Keep a straight face.' : 'Voted!';
      hint = waitingFor ? `Waiting for ${waitingFor} more…` : null;
      body = <Minis cards={isTeller ? view.played : [view.vote!]} />;
    } else if (view.phase === 'reveal') {
      const gained = view.gained[me.id] ?? 0;
      const found = view.lineup.find((l) => l.card === view.storyCard)?.voters.length ?? 0;
      const fellFor = view.lineup.find((l) => l.card === view.vote)?.owner;
      status = isTeller
        ? `${found} of ${Object.keys(view.scores).length - 1} found your card`
        : view.vote === null
          ? `You did not vote. This was ${tellerName}'s card.`
          : view.vote === view.storyCard
            ? `You found ${tellerName}'s card!`
            : `You fell for ${view.names[fellFor ?? ''] ?? 'a decoy'}'s card. This was ${tellerName}'s.`;
      body = (
        <>
          <Minis cards={view.storyCard === null ? [] : [view.storyCard]} />
          <p className="dd-pad__gain" data-testid="dd-gain">
            +{gained}
          </p>
        </>
      );
    } else {
      status = view.skipped === 'left' ? 'The storyteller left.' : `${isTeller ? 'You' : tellerName} ran out of time.`;
      hint = 'Next storyteller coming up';
    }

    return (
      <div className="dd-pad">
        <p className={go ? 'dd-pad__status dd-pad__status--go' : 'dd-pad__status'} data-testid="dd-pad-status">
          {status}
        </p>
        {view.clue !== null && (
          <p className="dd-pad__clue">
            <Clue view={view} />
          </p>
        )}
        {body}
        {hint && (
          <p className="dd-pad__hint">
            {go && <CueSprite name="swipeUp" className="dd-pad__cue" />}
            {hint}
          </p>
        )}
        <p className="dd-pad__score">
          Round {view.round} of {view.rounds} · Your points: <b>{view.scores[me.id] ?? 0}</b>
        </p>
      </div>
    );
  },
};
