import { useEffect, useState, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface, type SwipeDir } from '@tapup/engine/client/gestures';
import type { hotSeatPolls } from './logic';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { CueSprite, EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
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
    // The trophy stands on the podium of whoever leads alone.
    const best = Math.max(0, ...playing.map((p) => view.scores[p.id] ?? 0));
    const leads = playing.filter((p) => view.scores[p.id] === best).length === 1;

    return (
      <div className="hs" data-phase={view.phase} style={{ '--seats': playing.length } as CSSProperties}>
        <div className="hs__scenery" aria-hidden>
          {/* The buoys float beside the seats while the row leaves them room. */}
          {playing.length <= 4 ? (
            <>
              <i className="hs__buoy hs__buoy--left" />
              <i className="hs__buoy hs__buoy--right" />
            </>
          ) : null}
          <i className="hs__pier" />
          <i className="hs__lamp hs__lamp--left" />
          <i className="hs__lamp hs__lamp--right" />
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
            <PropSprite name="bell" className="hs__bell" play={!tally && left <= 5} />
            <b>{left}</b>
          </p>
        </header>

        <section className="hs__board">
          <p className="hs__lead">Who is most likely to…</p>
          <p className="hs__prompt" data-testid="hs-prompt">
            {view.prompt}?
          </p>
          {tally ? null : <p className="hs__how">Swipe ← → to choose, swipe ↑ to vote</p>}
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
          {playing.map((p) => {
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
                <AvatarSprite
                  className="hs-seat__figure"
                  avatar={p.avatar}
                  action={hot ? 'cheer' : tally || voted ? 'idle' : 'look'}
                  play
                  label={p.name}
                />
                {hot ? (
                  <span className="hs-seat__fx">
                    <EffectSprite name="confetti" />
                    <EffectSprite name="star" />
                  </span>
                ) : tally && !tally[p.id] ? (
                  <span className="hs-seat__fx hs-seat__fx--doze">
                    <EffectSprite name="sleep" />
                  </span>
                ) : null}
                <span className="hs-seat__podium">
                  {leads && view.scores[p.id] === best ? <PropSprite name="trophy" className="hs-seat__trophy" play={hot} /> : null}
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

  Pad({ view, me, send }) {
    const count = view.choices.length;
    // The card on show. Everyone starts on the player after themselves, so the room does not all start on one name.
    const [shown, setShown] = useState(() => view.choices.findIndex((c) => c.id === me.id) + 1);
    // The vote just cast, shown as locked until the server's view carries it.
    const [cast, setCast] = useState<string | null>(null);
    useEffect(() => setCast(null), [view.round, view.pick]);
    const pick = view.pick ?? cast;
    const locked = pick !== null;
    const card = (locked ? view.choices.find((c) => c.id === pick) : undefined) ?? view.choices[((shown % count) + count) % count];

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
      else return;
      if (dir !== 'up') navigator.vibrate?.(6);
    };

    const cardName = card ? (card.id === me.id ? 'Me' : card.name) : '';

    // The question, the clock and how to vote are on the TV; the phone only shows whose card is up.
    return (
      <div
        className="hs-pad"
        // A finger votes only by swiping up, so a touch that falls short of a swipe never locks a vote in.
        // Enter, Space and a screen reader's activation have no swipe, so they vote from here.
        onClick={(e) => e.detail === 0 && vote()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !e.repeat && vote()}
      >
        {view.phase === 'reveal' ? (
          <p
            className={view.scored ? 'hs-pad__result hs-pad__result--yes' : 'hs-pad__result'}
            data-testid="hs-pad-result"
            aria-label={view.scored ? 'Plus one point' : view.pick === null ? 'You did not vote' : 'No point'}
          >
            {view.scored ? (
              <span className="hs-pad__fx" aria-hidden>
                <EffectSprite name="confetti" />
              </span>
            ) : null}
            {view.scored ? '+1' : '0'}
          </p>
        ) : (
          card && (
            <GestureSurface
              className="hs-card"
              data-testid="hs-card"
              data-state={locked ? 'locked' : 'open'}
              aria-label={
                locked ? `Voted for ${cardName}` : `${cardName}. Swipe left or right to change player, swipe up to vote, or activate.`
              }
              disabled={locked}
              onSwipe={swipe}
            >
              {locked ? <i className="hs-card__mark" aria-hidden /> : <CueSprite name="swipeUp" className="hs-card__cue" />}
              <AvatarSprite className="hs-card__avatar" avatar={card.avatar} action={locked ? 'cheer' : 'idle'} play label={card.name} />
              <p className="hs-card__name">{cardName}</p>
              <p className="hs-card__dots" aria-hidden>
                {view.choices.map((c) => (
                  <i key={c.id} className={c.id === card.id ? 'on' : undefined} />
                ))}
              </p>
            </GestureSurface>
          )
        )}
      </div>
    );
  },
};
