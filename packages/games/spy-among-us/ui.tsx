import type { CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import type { spyAmongUs } from './logic';
import './spy-among-us.css';

type TvView = ReturnType<typeof spyAmongUs.tvView>;

const secondsLeft = (deadline: number, now: number) => Math.max(0, Math.ceil((deadline - now) / 1000));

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

export const spyAmongUsUi: GameUi<never, TvView> = {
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
                <p className="spy__name">{p.name}</p>
                <p className="spy__score">
                  {p.score}
                  {view.phase === 'reveal' && p.gain > 0 ? <b data-testid="spy-gain">+{p.gain}</b> : null}
                </p>
              </li>
            );
          })}
        </ul>
      </div>
    );
  },
};
