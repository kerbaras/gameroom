import { useEffect, useState, type CSSProperties, type PointerEvent } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface, type SwipeDir } from '@tapup/engine/client/gestures';
import type { spyAmongUs } from './logic';
import './spy-among-us.css';

type TvView = ReturnType<typeof spyAmongUs.tvView>;
type PadView = ReturnType<typeof spyAmongUs.padView>;
type Input = Parameters<typeof spyAmongUs.onInput>[3];

const secondsLeft = (deadline: number, now: number) => Math.max(0, Math.ceil((deadline - now) / 1000));
const wrap = (i: number, n: number) => ((i % n) + n) % n;

/** What a player's avatar does on the TV. */
function actionOf(view: TvView, id: string): Action {
  if (view.phase === 'deal') return view.players.find((p) => p.id === id)?.seen ? 'nod' : 'look';
  if (view.phase === 'clues') return view.speaker === id ? 'wave' : 'idle';
  if (view.phase === 'vote') return view.players.find((p) => p.id === id)?.voted ? 'ready' : 'look';
  if (view.phase === 'guess') return view.spy === id ? 'stun' : 'idle';
  if (view.spy === id) return view.caught && view.guess !== view.word ? 'lose' : 'win';
  return view.caught ? 'dance' : 'refuse';
}

function headline(view: TvView, name: (id: string | null) => string): { title: string; sub: string } {
  switch (view.phase) {
    case 'deal':
      return { title: `Topic: ${view.topic}`, sub: 'Hold your phone to peek at your card. One of you is the spy!' };
    case 'clues':
      return { title: `${name(view.speaker)}, say one clue!`, sub: 'Out loud, one word. Prove you know the secret word without handing it to the spy.' };
    case 'vote':
      return { title: 'Who is the spy?', sub: 'Vote on your phone' };
    case 'guess':
      return { title: `${name(view.spy)} is the spy!`, sub: 'Caught! One guess at the secret word…' };
    case 'reveal':
      return {
        title: view.caught ? `${name(view.spy)} was the spy!` : `${name(view.spy)} got away!`,
        sub: !view.caught
          ? 'The spy fooled the room'
          : view.guess === view.word
            ? 'Caught, but the spy named the word'
            : view.guess
              ? `Caught, and guessed “${view.guess}”`
              : 'Caught, with no guess',
      };
  }
}

/**
 * Runs `act` when a finger lifts while still on the button. A browser can swallow the click of a tap that comes
 * right after a swipe, so the buttons answer the lift as well as the click; sliding off still cancels.
 */
const lifted = (act: () => void) => (e: PointerEvent<HTMLButtonElement>) => {
  const box = e.currentTarget.getBoundingClientRect();
  if (e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom) act();
};

export const spyAmongUsUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const byId = new Map(players.map((p) => [p.id, p]));
    const name = (id: string | null) => view.players.find((p) => p.id === id)?.name ?? byId.get(id ?? '')?.name ?? 'Someone';
    const { title, sub } = headline(view, name);
    const ready = view.players.filter((p) => (view.phase === 'deal' ? p.seen : p.voted)).length;
    const votersOf = (id: string) => view.players.filter((p) => view.votes?.[p.id] === id);

    return (
      <div className="spy" data-phase={view.phase} data-caught={view.caught ?? undefined} style={{ '--spy-n': view.players.length } as CSSProperties}>
        <div className="spy__sky" aria-hidden />
        <div className="spy__deck" aria-hidden />
        <i className="spy__lamp spy__lamp--left" aria-hidden />
        <i className="spy__lamp spy__lamp--right" aria-hidden />

        <header className="spy__head">
          <p className="spy__pill">
            Round {view.round}/{view.rounds}
          </p>
          <p className="spy__title" aria-hidden>
            Spy Among Us
          </p>
          <p className="spy__pill spy__pill--clock">
            {view.phase === 'deal' || view.phase === 'vote' ? `${ready}/${view.players.length} in` : 'Time'}
            <b>{secondsLeft(view.deadline, now())}</b>
          </p>
        </header>

        <section className="spy__board" key={view.phase + view.round + (view.speaker ?? '')}>
          {view.phase !== 'deal' && view.phase !== 'reveal' && <p className="spy__topic">Topic: {view.topic}</p>}
          <h1 data-testid="spy-call">{title}</h1>
          {view.word ? (
            <p className="spy__word" data-testid="spy-word">
              The word was <b>{view.word}</b>
            </p>
          ) : null}
          <p className="spy__sub">{sub}</p>
          {view.phase === 'guess' && (
            <ul className="spy__options">
              {view.options.map((word) => (
                <li key={word}>{word}</li>
              ))}
            </ul>
          )}
        </section>

        <ul className="spy__row">
          {view.players.map((p) => {
            const spy = view.spy === p.id;
            const voters = votersOf(p.id);
            return (
              <li
                key={p.id}
                className="spy__seat"
                data-testid="spy-seat"
                data-speaking={view.speaker === p.id || undefined}
                data-spy={spy || undefined}
                data-done={(view.phase === 'deal' ? p.seen : view.phase === 'clues' ? p.spoke : view.phase === 'vote' ? p.voted : false) || undefined}
                style={{ '--spy-color': p.color } as CSSProperties}
              >
                <div className="spy__above">
                  {view.phase === 'reveal' && voters.length > 0 && (
                    <p className="spy__votes" aria-label={`${voters.length} votes`}>
                      {voters.map((v) => (
                        <AvatarSprite key={v.id} className="spy__voter" avatar={v.avatar} label={v.name} />
                      ))}
                    </p>
                  )}
                  {spy && <i className={`spy__fx spy__fx--${view.phase === 'guess' ? 'alert' : view.caught ? 'confetti' : 'smoke'}`} aria-hidden />}
                  {view.speaker === p.id && <i className="spy__bubble" aria-hidden />}
                </div>
                <AvatarSprite className="spy__avatar" avatar={p.avatar} action={actionOf(view, p.id)} play label={p.name} />
                <p className="spy__name">
                  {p.name}
                  {view.phase === 'reveal' && p.gain > 0 ? <b> +{p.gain}</b> : null}
                </p>
                <p className="spy__score">{p.score}</p>
              </li>
            );
          })}
        </ul>
      </div>
    );
  },

  Pad({ view, me, send, now }) {
    useTicker(250);
    const [peek, setPeek] = useState(false);
    // The turn this phone has already ended, and the vote or guess it has already sent, shown at once on a slow link.
    const [said, setSaid] = useState(-1);
    const [sent, setSent] = useState<{ step: string; value: string } | null>(null);
    const [shown, setShown] = useState(0);
    const step = `${view.round}:${view.phase}`;
    const cast = sent?.step === step ? sent.value : null;
    const setCast = (value: string) => setSent({ step, value });
    useEffect(() => setShown(0), [step]);
    useEffect(() => setSaid(-1), [step]);
    // A redeal (the spy left) replays the round's phases: what this phone sent before it no longer counts.
    useEffect(() => {
      if (view.phase === 'deal') setSent(null);
    }, [view.phase]);
    // Votes for a player who left are handed back by the server: forget the one this phone sent.
    useEffect(() => {
      if (view.phase === 'vote' && view.pick === null && view.suspects.every((p) => p.id !== sent?.value)) setSent(null);
    }, [view.pick, view.suspects.length]);

    const spy = view.role === 'spy';
    const myTurn = view.phase === 'clues' && view.speaker === me.id && said !== view.turn;
    const speaker = view.suspects.find((p) => p.id === view.speaker);
    const left = secondsLeft(view.deadline, now());

    const look = (on: boolean) => {
      setPeek(on);
      if (on && !view.seen && view.phase === 'deal') send({ act: 'seen' });
    };
    const done = () => {
      if (!myTurn) return;
      setSaid(view.turn);
      send({ act: 'said', turn: view.turn });
      navigator.vibrate?.(12);
    };

    const head = (
      <p className="spy-pad__round">
        Round {view.round} of {view.rounds} · Your points: <b>{view.score}</b>
      </p>
    );

    if (view.phase === 'deal' || view.phase === 'clues') {
      return (
        <div className="spy-pad">
          {head}
          <GestureSurface
            className="spy-card"
            data-testid="spy-card"
            data-state={peek ? 'open' : 'shut'}
            aria-label={`Your secret card. Press and hold to peek.${myTurn ? ' Swipe up when you have said your clue.' : ''}`}
            onPress={() => look(true)}
            onRelease={() => look(false)}
            onSwipe={(dir) => dir === 'up' && done()}
          >
            {peek ? (
              <>
                <p className="spy-card__label">{spy ? 'You are the' : 'The secret word is'}</p>
                <p className="spy-card__word" data-testid="spy-secret">
                  {spy ? 'SPY' : view.word}
                </p>
                <p className="spy-card__label">{spy ? `Topic: ${view.topic}. Blend in!` : `Topic: ${view.topic}`}</p>
              </>
            ) : (
              <>
                <i className="spy-card__cue" aria-hidden />
                <p className="spy-card__word spy-card__word--shut">Top secret</p>
                <p className="spy-card__label">Press and hold to peek</p>
              </>
            )}
          </GestureSurface>
          {myTurn && (
            <button className="spy-pad__go" onPointerUp={lifted(done)} onClick={done}>
              I said my clue
            </button>
          )}
          <p className="spy-pad__status" data-testid="spy-pad-status">
            {view.phase === 'deal'
              ? view.seen
                ? 'Waiting for the others to peek…'
                : `Peek at your card · ${left}`
              : myTurn
                ? `Your turn! Say one clue out loud · ${left}`
                : view.speaker === me.id
                  ? 'Nice one.'
                  : `${speaker?.name ?? 'Someone'} is giving a clue. Listen…`}
          </p>
        </div>
      );
    }

    if (view.phase === 'vote' || (view.phase === 'guess' && spy)) {
      const voting = view.phase === 'vote';
      const count = voting ? view.suspects.length : view.options.length;
      const pick = voting ? (view.pick ?? cast) : cast;
      const locked = pick !== null;
      const at = wrap(shown, Math.max(1, count));
      const suspect = voting ? ((locked ? view.suspects.find((p) => p.id === pick) : undefined) ?? view.suspects[at]) : undefined;
      const word = voting ? undefined : (pick ?? view.options[at]);
      const label = suspect?.name ?? word ?? '';
      const lock = () => {
        if (locked) return;
        if (suspect) {
          setCast(suspect.id);
          send({ act: 'vote', id: suspect.id });
        } else if (word) {
          setCast(word);
          send({ act: 'guess', word });
        } else return;
        navigator.vibrate?.(12);
      };
      const swipe = (dir: SwipeDir) => {
        if (dir === 'up') lock();
        else if (dir === 'left') setShown((i) => i + 1);
        else if (dir === 'right') setShown((i) => i - 1);
      };
      return (
        <div className="spy-pad">
          {head}
          <p className="spy-pad__prompt">{voting ? 'Who is the spy?' : 'Caught! What was the word?'}</p>
          <GestureSurface
            className={locked ? 'spy-pick spy-pick--locked' : 'spy-pick'}
            data-testid="spy-pick"
            aria-label={`${label}. Swipe left or right to change, swipe up to ${voting ? 'vote' : 'guess'}.`}
            disabled={locked}
            onSwipe={swipe}
          >
            <p className="spy-pick__hint">
              {locked ? (voting ? 'Vote locked in' : 'Guess locked in') : <i className="spy-pick__cue" aria-hidden />}
            </p>
            {suspect && <AvatarSprite className="spy-pick__avatar" avatar={suspect.avatar} action={locked ? 'stun' : 'idle'} play label={suspect.name} />}
            <p className={suspect ? 'spy-pick__name' : 'spy-pick__name spy-pick__name--word'}>{label}</p>
            <p className="spy-pick__dots" aria-hidden>
              {Array.from({ length: count }, (_, i) => (
                <i key={i} className={i === at ? 'on' : undefined} />
              ))}
            </p>
            <p className="spy-pick__hint">{locked ? ' ' : '← Swipe to change →'}</p>
          </GestureSurface>
          {!locked && (
            <button className="spy-pad__go" onPointerUp={lifted(lock)} onClick={lock}>
              {voting ? `Accuse ${label}` : `Guess ${label}`}
            </button>
          )}
          <p className="spy-pad__status" data-testid="spy-pad-status">
            {!locked
              ? `${voting ? 'Pick the spy' : 'One guess'} · ${left}`
              : voting && view.waitingFor > 0
                ? `Waiting for ${view.waitingFor} more…`
                : 'Watch the TV!'}
          </p>
        </div>
      );
    }

    const spyName = view.spy === me.id ? 'You' : (view.suspects.find((p) => p.id === view.spy)?.name ?? 'Someone');
    return (
      <div className="spy-pad">
        {head}
        <div className="spy-pad__result" data-testid="spy-pad-result">
          {view.phase === 'guess' ? (
            <>
              <p className="spy-pad__verdict">{spyName} is the spy!</p>
              <p className="spy-pad__gain">They get one guess at the word. Watch the TV.</p>
            </>
          ) : (
            <>
              <p className="spy-pad__verdict">
                {spyName} {spy ? 'were' : 'was'} the spy{view.caught ? '' : ' and got away'}
              </p>
              <p className="spy-pad__secret">
                The word was <b>{view.word}</b>
              </p>
              <p className={view.gain > 0 ? 'spy-pad__gain spy-pad__gain--yes' : 'spy-pad__gain'}>
                {view.gain > 0
                  ? `+${view.gain} · ${spy ? (view.caught ? 'You named the word' : 'Nobody caught you') : 'You spotted the spy'}`
                  : spy
                    ? 'No points · They caught you'
                    : view.pick === null
                      ? 'You did not vote'
                      : `No points · You accused ${view.suspects.find((p) => p.id === view.pick)?.name ?? 'someone'}`}
              </p>
            </>
          )}
        </div>
      </div>
    );
  },
};
