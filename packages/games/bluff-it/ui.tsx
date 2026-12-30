import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { CueSprite, EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import type { Effect } from '@tapup/engine/sprites';
import { FOOL_POINTS, LIE_MAX, REVEAL_STEP_MS, TRUTH_POINTS, type bluffIt } from './logic';
import './bluff-it.css';

type TvView = ReturnType<typeof bluffIt.tvView>;
type PadView = ReturnType<typeof bluffIt.padView>;
type Input = { lie: string } | { vote: number };

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
/** How far a finger must travel sideways to count as a swipe. */
const SWIPE_PX = 40;
const list = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' and $1');
/** The last seconds of a timer, when the clock turns red and its bell rings. */
const LOW_SECONDS = 10;
/** The boardwalk's fixtures (rows of `art/fixtures.png`) and how far across the screen each stands, in percent. */
const FIXTURES: Array<[string, number]> = [
  ['lamp', 4], ['bush', 12], ['lantern', 19], ['flower', 26],
  ['flower', 74], ['lantern', 81], ['bush', 88], ['lamp', 96],
];

function Clock({ deadline, now }: { deadline: number; now: () => number }) {
  const left = secondsLeft(deadline, now());
  return <span className={left <= LOW_SECONDS ? 'bi-clock bi-clock--low' : 'bi-clock'}>{left}</span>;
}

/** A reaction above a player's head. The kit's one-shots (a heart, an alert) are played again for as long as it shows. */
function Reaction({ name }: { name: Effect }) {
  const [round, setRound] = useState(0);
  return <EffectSprite key={round} name={name} onDone={() => setRound(round + 1)} className="bi-seat__emote" />;
}

/** A player on an answer card: their character standing beside their name, in their colour. */
function Chip({ player }: { player: Player | undefined }) {
  if (!player) return null;
  return (
    <span className="bi-chip" style={{ '--player': player.color } as CSSProperties} data-testid="bi-voter">
      <AvatarSprite avatar={player.avatar} className="bi-chip__face" />
      {player.name}
    </span>
  );
}

/** Each step down in size when a card's contents do not fit, and the smallest they get. */
const CARD_STEP = 0.94;
const CARD_MIN_SCALE = 0.4;

/**
 * An answer card on the TV. The grid gives every card the same box, so one that many players wrote or picked
 * (a line of authors, a chip per voter) shrinks its contents until they fit inside it.
 */
function OptionCard({ className, crowd, children }: { className: string; crowd: string; children: ReactNode }) {
  const ref = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    const card = ref.current;
    const contents = card?.firstElementChild;
    if (!card || !(contents instanceof HTMLElement)) return;
    const fit = () => {
      const { paddingTop, paddingBottom } = getComputedStyle(card);
      const room = card.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom);
      let scale = 1;
      card.style.setProperty('--bi-fit', '1');
      card.style.removeProperty('--credit-floor');
      while (contents.offsetHeight > room && scale > CARD_MIN_SCALE) {
        scale *= CARD_STEP;
        card.style.setProperty('--bi-fit', String(scale));
      }
      // The credits hold at their floor (see bluff-it.css) while the answer shrinks; a crowd of voters gives it up last.
      let floor = parseFloat(getComputedStyle(card).getPropertyValue('--credit-floor'));
      while (contents.offsetHeight > room && floor > scale) {
        floor *= CARD_STEP;
        card.style.setProperty('--credit-floor', String(floor));
      }
    };
    // Refit when the card itself changes size: the TV resized, or another row of cards arrived.
    const watcher = new ResizeObserver(fit);
    watcher.observe(card);
    document.fonts.addEventListener('loadingdone', fit);
    return () => {
      watcher.disconnect();
      document.fonts.removeEventListener('loadingdone', fit);
    };
  }, [crowd]);
  return (
    <li ref={ref} className={className} data-testid="bi-option">
      <span className="bi-option__fit">{children}</span>
    </li>
  );
}

/** One answer card at a time: swipe left or right (or use the arrow keys) to move through them. */
function Deck(props: { count: number; index: number; locked: boolean; onIndex: (i: number) => void; children: string }) {
  const { count, index, locked, onIndex } = props;
  const [drag, setDrag] = useState<{ from: number; dx: number } | null>(null);
  const move = (by: number) => {
    const next = Math.min(count - 1, Math.max(0, index + by));
    if (!locked && next !== index) onIndex(next);
  };
  const drop = () => {
    if (drag && Math.abs(drag.dx) >= SWIPE_PX) move(drag.dx < 0 ? 1 : -1);
    setDrag(null);
  };
  return (
    <div
      className={locked ? 'bi-deck bi-deck--locked' : 'bi-deck'}
      data-testid="bi-deck"
      tabIndex={0}
      aria-roledescription="carousel"
      aria-label={`Answer ${index + 1} of ${count}: ${props.children}`}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') move(1);
        else if (e.key === 'ArrowLeft') move(-1);
      }}
      onPointerDown={(e) => {
        if (locked) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ from: e.clientX, dx: 0 });
      }}
      onPointerMove={(e) => drag && setDrag({ from: drag.from, dx: e.clientX - drag.from })}
      onPointerUp={drop}
      onPointerCancel={() => setDrag(null)}
    >
      <p
        key={index}
        className={drag ? 'bi-deck__card bi-deck__card--held' : 'bi-deck__card'}
        style={{ '--dx': `${drag?.dx ?? 0}px` } as CSSProperties}
      >
        {props.children}
      </p>
      <p className="bi-deck__dots" aria-hidden>
        {Array.from({ length: count }, (_, i) => (
          <span key={i} className={i === index ? 'bi-deck__dot bi-deck__dot--on' : 'bi-deck__dot'} />
        ))}
      </p>
    </div>
  );
}

export const bluffItUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const byId = new Map(players.map((p) => [p.id, p]));
    const playing = players.filter((p) => p.id in view.scores);
    const revealing = view.phase === 'reveal';
    // Lies are uncovered one by one in board order, the truth last.
    const order = view.options.map((_, i) => i).sort((a, b) => Number(view.options[a]!.truth) - Number(view.options[b]!.truth));
    const uncovered = revealing ? Math.floor((now() - view.revealAt) / REVEAL_STEP_MS) : 0;
    const allOut = revealing && uncovered >= order.length;
    // A third row of cards needs smaller cards; that, or a stage of seven or eight, needs a smaller banner and stage.
    const dense = view.options.length > 6;
    const packed = dense || playing.length > 6;
    const late = !revealing && secondsLeft(view.deadline, now()) <= LOW_SECONDS;

    return (
      <div className={`bi bi--${view.phase}${dense ? ' bi--dense' : ''}${packed ? ' bi--packed' : ''}`}>
        <p className="bi__meta">
          <span className="bi__logo">Bluff It</span>
          <span className="bi__round">
            Round {view.round} of {view.rounds}
          </span>
          {!revealing && (
            <span className="bi__timer">
              <PropSprite name="bell" play={late} className="bi__bell" />
              <Clock deadline={view.deadline} now={now} />
            </span>
          )}
        </p>
        <h2 className="bi__question" data-testid="bi-question">
          {view.question}
        </h2>

        {view.phase === 'write' ? (
          <p className="bi__hint">Write a fake answer on your phone. Make it sound real!</p>
        ) : (
          <ol className="bi__options" style={{ '--columns': view.options.length > 4 ? 3 : 2 } as CSSProperties}>
            {view.options.map((option, i) => {
              const open = revealing && order.indexOf(i) < uncovered;
              return (
                <OptionCard
                  key={i}
                  className={`bi-option${open ? (option.truth ? ' bi-option--truth' : ' bi-option--lie') : ''}`}
                  crowd={open ? [option.text, ...option.authors, ...option.voters].map((id) => byId.get(id)?.name ?? id).join() : option.text}
                >
                  {open && option.truth && <PropSprite name="trophy" play className="bi-option__trophy" />}
                  <span className="bi-option__text">{option.text}</span>
                  {open && (
                    <span className="bi-option__who">
                      {option.authors.length > 0 && (
                        <span className="bi-option__liars" data-testid="bi-author">
                          {option.authors.map((id) => {
                            const liar = byId.get(id);
                            return liar && <AvatarSprite key={id} avatar={liar.avatar} className="bi-chip__face" />;
                          })}
                        </span>
                      )}
                      {!option.truth && (
                        <b>
                          {option.authors.length
                            ? `${list(option.authors.map((id) => byId.get(id)?.name ?? '?'))}'s lie`
                            : 'Our lie'}
                        </b>
                      )}
                      {option.voters.map((id) => (
                        <Chip key={id} player={byId.get(id)} />
                      ))}
                      {option.voters.length === 0 && <i>nobody picked it</i>}
                    </span>
                  )}
                </OptionCard>
              );
            })}
          </ol>
        )}
        {view.phase === 'vote' && <p className="bi__hint">Which one is true? Vote on your phone.</p>}

        <ul className="bi__stage">
          {FIXTURES.map(([name, at]) => (
            <li key={at} className={`bi-fixture bi-fixture--${name}`} style={{ left: `${at}%` }} aria-hidden />
          ))}
          {playing.map((p) => {
            const gain = allOut ? (view.gains[p.id] ?? 0) : 0;
            const done = !revealing && !view.waitingOn.includes(p.id);
            // Thinking until their answer is in, then waiting; once the round is scored, winners cheer and the rest sulk.
            const mood = allOut ? (gain > 0 ? 'win' : 'lose') : revealing || done ? 'idle' : 'look';
            // A star once their answer is in and an alert when time is short; a heart for points and a snooze for none.
            const reaction: Effect | null = allOut ? (gain > 0 ? 'heart' : 'sleep') : revealing ? null : done ? 'star' : late ? 'alert' : null;
            return (
              <li
                key={p.id}
                className={done ? 'bi-seat bi-seat--done' : 'bi-seat'}
                style={{ '--player': p.color } as CSSProperties}
                data-testid="bi-seat"
                data-done={done}
                data-mood={mood}
              >
                {gain > 0 && <em className="bi-seat__gain">+{gain}</em>}
                {reaction && <Reaction key={reaction} name={reaction} />}
                {gain > 0 && <EffectSprite name="confetti" className="bi-seat__confetti" />}
                <AvatarSprite avatar={p.avatar} action={mood} play label={p.name} className="bi-seat__body" />
                <span className="bi-seat__podium">
                  <span className="bi-seat__name">{p.name}</span>
                  {revealing && <b>{(view.scores[p.id] ?? 0) - (allOut ? 0 : (view.gains[p.id] ?? 0))}</b>}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker(250);
    const [draft, setDraft] = useState('');
    const [card, setCard] = useState(0);
    // True from the vote tap until the server's view confirms it.
    const [sent, setSent] = useState(false);
    useEffect(() => {
      setDraft('');
      setCard(0);
      setSent(false);
    }, [view.round]);

    const header = (
      <>
        <p className="bi-pad__meta">
          Round {view.round} of {view.rounds}
          {view.phase !== 'reveal' && <Clock deadline={view.deadline} now={now} />}
        </p>
        <p className="bi-pad__question">{view.question}</p>
      </>
    );
    const waiting = view.waiting > 0 ? `Waiting for ${view.waiting} more…` : 'Everyone is in!';

    if (view.phase === 'write') {
      if (view.lie !== null) {
        return (
          <div className="bi-pad">
            {header}
            <p className="bi-pad__sent" data-testid="bi-pad-sent">
              Your lie is in
              <b>{view.lie}</b>
            </p>
            <p className="bi-pad__note">{waiting}</p>
          </div>
        );
      }
      const lie = draft.trim();
      return (
        <form
          className="bi-pad"
          onSubmit={(e) => {
            e.preventDefault();
            if (!lie) return;
            send({ lie });
            setDraft('');
          }}
        >
          {header}
          <label className="bi-pad__label" htmlFor="bi-lie">
            Fill the blank with a lie
          </label>
          <input
            id="bi-lie"
            className="field"
            value={draft}
            onChange={(e) => setDraft(e.target.value.slice(0, LIE_MAX))}
            maxLength={LIE_MAX}
            autoComplete="off"
            autoCapitalize="characters"
            enterKeyHint="send"
            placeholder="Something believable"
          />
          {view.tooTrue && !lie && (
            <p className="alert" role="alert">
              That is the real answer! Write a lie instead.
            </p>
          )}
          <button className="big" disabled={!lie}>
            Send my lie
          </button>
        </form>
      );
    }

    if (view.phase === 'vote') {
      const voted = view.options.findIndex((o) => o.id === view.vote);
      const shown = voted >= 0 ? voted : Math.min(card, view.options.length - 1);
      const locked = voted >= 0 || sent;
      const option = view.options[shown]!;
      return (
        <div className="bi-pad">
          {header}
          <p className="bi-pad__label">
            {!locked && <CueSprite name={shown < view.options.length - 1 ? 'swipeLeft' : 'swipeRight'} className="bi-pad__cue" />}
            {locked ? `Locked in. ${waiting}` : 'Swipe through the answers. Which one is true?'}
          </p>
          <Deck count={view.options.length} index={shown} locked={locked} onIndex={setCard}>
            {option.text}
          </Deck>
          <button
            className="big"
            disabled={locked}
            onClick={() => {
              setSent(true);
              send({ vote: option.id });
              navigator.vibrate?.(8);
            }}
          >
            {locked ? 'Locked in' : 'This one is true'}
          </button>
        </div>
      );
    }

    const result = view.result!;
    if (now() < result.showAt) {
      return (
        <div className="bi-pad">
          {header}
          <p className="bi-pad__watch">Watch the TV…</p>
        </div>
      );
    }
    return (
      <div className="bi-pad" data-testid="bi-pad-result">
        {header}
        <p className="bi-pad__sent">
          The truth
          <b>{result.truth}</b>
        </p>
        {(result.foundTruth || result.fooled.length > 0) && (
          <PropSprite name={result.foundTruth ? 'trophy' : 'heart'} play className="bi-pad__prize" />
        )}
        <ul className="bi-pad__lines">
          {result.foundTruth && <li className="bi-pad__line--good">You found it! +{TRUTH_POINTS}</li>}
          {result.fellFor && (
            <li className="bi-pad__line--bad">
              You fell for {result.fellFor.length ? `${list(result.fellFor)}'s lie` : 'our lie'}.
            </li>
          )}
          {view.vote === null && <li>You did not vote.</li>}
          {result.fooled.length > 0 && (
            <li className="bi-pad__line--good">
              You fooled {list(result.fooled)}! +{result.fooled.length * FOOL_POINTS}
            </li>
          )}
        </ul>
        <p className="bi-pad__score">
          Score <b>{view.score}</b>
        </p>
      </div>
    );
  },
};
