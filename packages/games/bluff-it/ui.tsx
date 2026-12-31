import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ControlInput, PhoneView } from '@tapup/engine';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import type { Effect } from '@tapup/engine/sprites';
import { REVEAL_STEP_MS, VOTE_MS, WRITE_MS, type bluffIt } from './logic';
import './bluff-it.css';

type TvView = ReturnType<typeof bluffIt.tvView>;

const list = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' and $1');
const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
/** The last seconds of a timer, when the clock turns red and its bell rings. */
const LOW_SECONDS = 10;
/** The boardwalk's fixtures (rows of `art/fixtures.png`) and how far across the screen each stands, in percent. */
const FIXTURES: Array<[string, number]> = [
  ['lamp', 4], ['bush', 12], ['lantern', 19], ['flower', 26],
  ['flower', 74], ['lantern', 81], ['bush', 88], ['lamp', 96],
];

/** `ms` is how long the phase lasts: a TV whose clock runs a moment behind the server's never shows more than that. */
function Clock({ deadline, ms, now }: { deadline: number; ms: number; now: () => number }) {
  const left = Math.min(secondsLeft(deadline, now()), ms / 1000);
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

/** The smallest the name plates get before a name is cut short: 1vw of text on a full stage, to stay readable from the couch. */
const PLATE_MIN_SCALE = 0.72;

/**
 * The stage's name plates stand side by side. When the names are too long for that, the scores move under the names;
 * if that is not enough the plates all shrink together, and only then is a name cut short.
 */
function useFittedPlates(plates: string) {
  const ref = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const stage = ref.current;
    if (!stage) return;
    const names = [...stage.querySelectorAll<HTMLElement>('.bi-seat__name')];
    const cut = () => names.some((name) => name.scrollWidth > name.clientWidth);
    const fit = () => {
      let scale = 1;
      stage.style.setProperty('--bi-plate', '1');
      stage.classList.remove('bi__stage--stacked');
      if (cut()) stage.classList.add('bi__stage--stacked');
      while (scale > PLATE_MIN_SCALE && cut()) {
        scale = Math.max(PLATE_MIN_SCALE, scale * CARD_STEP);
        stage.style.setProperty('--bi-plate', String(scale));
      }
    };
    const watcher = new ResizeObserver(fit);
    watcher.observe(stage);
    document.fonts.addEventListener('loadingdone', fit);
    return () => {
      watcher.disconnect();
      document.fonts.removeEventListener('loadingdone', fit);
    };
  }, [plates]);
  return ref;
}

export const bluffItUi: GameUi<TvView> = {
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
    const shownScore = (id: string) => (view.scores[id] ?? 0) - (allOut ? 0 : (view.gains[id] ?? 0));
    const stage = useFittedPlates(playing.map((p) => (revealing ? `${p.name} ${shownScore(p.id)}` : p.name)).join());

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
              <Clock deadline={view.deadline} ms={view.phase === 'write' ? WRITE_MS : VOTE_MS} now={now} />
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
              // A liar who has left since keeps the credit, without a character to stand beside it.
              const liars = [...option.authors.map((id) => byId.get(id)?.name ?? '?'), ...option.gone];
              return (
                <OptionCard
                  key={i}
                  className={`bi-option${open ? (option.truth ? ' bi-option--truth' : ' bi-option--lie') : ''}`}
                  crowd={open ? [option.text, ...liars, ...option.voters.map((id) => byId.get(id)?.name ?? id)].join() : option.text}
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
                      {!option.truth && <b>{liars.length ? `${list(liars)}'s lie` : 'Our lie'}</b>}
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

        <ul ref={stage} className="bi__stage">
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
                  {revealing && <b>{shownScore(p.id)}</b>}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  },
};
