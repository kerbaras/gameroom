import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { useTicker } from '@tapup/engine/client/clock';
import type { hotSeatPolls } from './logic';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import './hot-seat-polls.css';

type TvView = ReturnType<typeof hotSeatPolls.tvView>;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

const list = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

const player = (color: string) => ({ '--player': color }) as CSSProperties;

/** A player's name on their podium, never cut: one too wide for it is set smaller until it fits. */
function PodiumName({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      // Glyph widths round to whole pixels, so text does not shrink exactly with its size: measure again.
      let scale = 1;
      for (let pass = 0; pass < 3; pass++) {
        el.style.setProperty('--fit', String(scale));
        if (el.scrollWidth <= el.clientWidth) break;
        scale *= el.clientWidth / el.scrollWidth;
      }
    };
    // The podium's room follows its seat, which is sized by the TV and the number of players; the name's width follows its font.
    const watcher = new ResizeObserver(fit);
    watcher.observe(el.parentElement!);
    document.fonts.addEventListener('loadingdone', fit);
    return () => {
      watcher.disconnect();
      document.fonts.removeEventListener('loadingdone', fit);
    };
  }, [name]);
  return (
    <span className="hs-seat__name" ref={ref}>
      {name}
    </span>
  );
}

export const hotSeatPollsUi: GameUi<never, TvView> = {
  Tv({ view, now }) {
    useTicker(250);
    const playing = view.stage;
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
                  <PodiumName name={p.name} />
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
};
