import { useEffect, useState, type CSSProperties } from 'react';
import type { GameUi } from '../../shared/game-sdk';
import { useTicker } from '../../client/clock';
import { GestureSurface, type SwipeDir } from '../../client/gestures';
import type { hotSeatPolls } from './logic';
import { character } from './art';
import './hot-seat-polls.css';

type TvView = ReturnType<typeof hotSeatPolls.tvView>;
type PadView = ReturnType<typeof hotSeatPolls.padView>;
type Input = { vote: string };

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

const list = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

const player = (color: string) => ({ '--player': color }) as CSSProperties;

export const hotSeatPollsUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const playing = players.filter((p) => p.id in view.scores);
    const tally = view.tally;
    const left = secondsLeft(view.deadline, now());

    return (
      <div className="hs" data-phase={view.phase} style={{ '--seats': playing.length } as CSSProperties}>
        <div className="hs__scenery" aria-hidden>
          <i className="hs__cloud hs__cloud--a" />
          <i className="hs__cloud hs__cloud--b" />
          <i className="hs__cloud hs__cloud--c" />
          <i className="hs__tree hs__tree--oak" />
          <i className="hs__tree hs__tree--pine" />
          <i className="hs__hills" />
          <i className="hs__floor" />
          <i className="hs__drape hs__drape--left" />
          <i className="hs__drape hs__drape--right" />
          <i className="hs__valance" />
        </div>

        <header className="hs__head">
          <p className="hs__round">
            Round {view.round}/{view.rounds}
          </p>
          <p className="hs__title">Hot Seat Polls</p>
          <p className="hs__clock" data-testid="hs-clock">
            {tally
              ? view.round === view.rounds
                ? 'Scores'
                : 'Next'
              : `${view.voted.length}/${playing.length} voted`}
            <b>{left}</b>
          </p>
        </header>

        <section className="hs__board">
          <p className="hs__lead">Who is most likely to…</p>
          <p className="hs__prompt" data-testid="hs-prompt">
            {view.prompt}?
          </p>
          {tally ? (
            <p className={view.seat.length > 0 ? 'hs__verdict hs__verdict--hot' : 'hs__verdict'} data-testid="hs-verdict">
              {view.seat.length > 0 ? (
                <>
                  <span>Hot seat</span>
                  <b>{list(view.seat.map((p) => p.name))}</b>
                </>
              ) : (
                <>
                  <span>Split room</span>
                  <b>No hot seat, no points</b>
                </>
              )}
            </p>
          ) : null}
        </section>

        <ol className="hs__stage">
          {playing.map((p, i) => {
            const hot = view.seat.some((s) => s.id === p.id);
            const voted = view.voted.includes(p.id);
            return (
              <li
                key={p.id}
                className={hot ? 'hs-seat hs-seat--hot' : 'hs-seat'}
                style={player(p.color)}
                data-testid="hs-row"
              >
                {tally ? (
                  <b className="hs-seat__votes">{tally[p.id] ?? 0}</b>
                ) : (
                  <span className={voted ? 'hs-seat__bubble hs-seat__bubble--in' : 'hs-seat__bubble'}>
                    {voted ? '✓' : '…'}
                  </span>
                )}
                <img
                  className="hs-seat__figure"
                  src={character(i, hot ? 'cheer' : tally || voted ? 'idle' : 'think')}
                  alt=""
                  draggable={false}
                />
                <span className="hs-seat__podium">
                  <span className="hs-seat__name">{p.name}</span>
                  <span className="hs-seat__score" data-testid="hs-score">
                    {view.scores[p.id]} pt
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    );
  },

  Pad({ view, me, send, now }) {
    useTicker(250);
    const count = view.choices.length;
    // The card on show. Everyone starts on the player after themselves, so the room does not all start on one name.
    const [shown, setShown] = useState(() => view.choices.findIndex((c) => c.id === me.id) + 1);
    // The vote just cast, shown as locked until the server's view carries it.
    const [cast, setCast] = useState<string | null>(null);
    useEffect(() => setCast(null), [view.round, view.pick]);
    const pick = view.pick ?? cast;
    const locked = pick !== null;
    const card = (locked ? view.choices.find((c) => c.id === pick) : undefined) ?? view.choices[((shown % count) + count) % count];
    const nameOf = (id: string) => (id === me.id ? 'You' : (view.choices.find((c) => c.id === id)?.name ?? 'Someone'));
    const seated = view.seat.map((p) => (p.id === me.id ? 'You' : p.name));
    const youOnly = seated.length === 1 && seated[0] === 'You';

    const vote = () => {
      if (locked || !card) return;
      setCast(card.id);
      send({ vote: card.id });
      navigator.vibrate?.(12);
    };
    const swipe = (dir: SwipeDir) => {
      if (dir === 'up') vote();
      else if (dir === 'left') setShown((i) => i + 1);
      else if (dir === 'right') setShown((i) => i - 1);
    };

    return (
      <div className="hs-pad">
        <p className="hs-pad__round">
          Round {view.round} of {view.rounds} · Your points: <b>{view.score}</b>
        </p>
        <p className="hs-pad__prompt">
          <span>Most likely to…</span>
          {view.prompt}?
        </p>

        {view.phase === 'reveal' ? (
          <div className="hs-pad__result" data-testid="hs-pad-result">
            <p className="hs-pad__verdict">
              {seated.length === 0 ? 'The room is split' : `${list(seated)} ${seated.length > 1 || youOnly ? 'are' : 'is'} in the hot seat`}
            </p>
            <p className={view.scored ? 'hs-pad__gain hs-pad__gain--yes' : 'hs-pad__gain'}>
              {view.scored
                ? '+1 · You read the room'
                : view.pick === null
                  ? 'You did not vote'
                  : `No point · You picked ${view.pick === me.id ? 'yourself' : nameOf(view.pick)}`}
            </p>
          </div>
        ) : (
          card && (
            <>
              <GestureSurface
                className={locked ? 'hs-card hs-card--locked' : 'hs-card'}
                data-testid="hs-card"
                aria-label={`${card.id === me.id ? 'Me' : card.name}. Swipe left or right to change player, swipe up to vote.`}
                disabled={locked}
                onSwipe={swipe}
              >
                <p className="hs-card__hint">{locked ? 'Vote locked in' : '↑ Swipe up to vote'}</p>
                <p className="hs-card__glyph">{card.glyph}</p>
                <p className="hs-card__name">{card.id === me.id ? 'Me' : card.name}</p>
                <p className="hs-card__dots" aria-hidden>
                  {view.choices.map((c) => (
                    <i key={c.id} className={c.id === card.id ? 'on' : undefined} />
                  ))}
                </p>
                <p className="hs-card__hint">{locked ? ' ' : '← Swipe to change player →'}</p>
              </GestureSurface>
              {!locked && (
                <button className="hs-pad__vote" onClick={vote}>
                  Vote for {card.id === me.id ? 'me' : card.name}
                </button>
              )}
              <p className="hs-pad__status" data-testid="hs-pad-status">
                {!locked
                  ? `Pick someone · ${secondsLeft(view.deadline, now())}`
                  : view.waitingFor > 0
                    ? `Waiting for ${view.waitingFor} more…`
                    : 'Everyone is in.'}
              </p>
            </>
          )
        )}
      </div>
    );
  },
};
