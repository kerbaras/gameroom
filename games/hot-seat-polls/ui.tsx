import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import type { GameUi } from '../../shared/game-sdk';
import { useTicker } from '../../client/clock';
import type { hotSeatPolls } from './logic';
import { character, emote } from './art';
import './hot-seat-polls.css';

type TvView = ReturnType<typeof hotSeatPolls.tvView>;
type PadView = ReturnType<typeof hotSeatPolls.padView>;
type Input = { vote: string };

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

const list = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** A swipe needs this many px along its main axis; anything shorter is a tap or a slip. */
const SWIPE_PX = 40;

function swipeOf(dx: number, dy: number): 'left' | 'right' | 'up' | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return null;
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : null;
}

/**
 * Ref for the swipe card: keeps the browser from turning a swipe into its own gesture.
 * Chrome otherwise treats a quick swipe as a fling and swallows a tap on the vote button that follows it.
 */
function ownTouches(card: HTMLDivElement) {
  const stop = (e: TouchEvent) => e.preventDefault();
  card.addEventListener('touchstart', stop, { passive: false });
  return () => card.removeEventListener('touchstart', stop);
}

const player = (color: string) => ({ '--player': color }) as CSSProperties;

/** A slot for a piece of game art; shows `children` until the sprite is in `assets/`. */
function Sprite({ src, children }: { src: string | undefined; children: ReactNode }) {
  return src ? <img className="hs-sprite" src={src} alt="" draggable={false} /> : <>{children}</>;
}

export const hotSeatPollsUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const playing = players.filter((p) => p.id in view.scores);
    const tally = view.tally;
    const left = secondsLeft(view.deadline, now());

    return (
      <div className="hs" data-phase={view.phase}>
        <header className="hs__head">
          <p className="hs__round">
            Round {view.round}/{view.rounds}
          </p>
          <p className="hs__clock" data-testid="hs-clock">
            {tally
              ? view.round === view.rounds
                ? 'Final scores'
                : 'Next round'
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
            const votes = tally?.[p.id] ?? 0;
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
                  <b className="hs-seat__votes">{votes}</b>
                ) : (
                  <span className={voted ? 'hs-seat__bubble hs-seat__bubble--in' : 'hs-seat__bubble'}>
                    <Sprite src={emote(voted ? 'voted' : 'thinking')}>{voted ? '✓' : '…'}</Sprite>
                  </span>
                )}
                <span className="hs-seat__figure">
                  <Sprite src={character(i, hot ? 'cheer' : tally || voted ? 'idle' : 'think')}>
                    <span className="hs-seat__stand-in">{p.glyph}</span>
                  </Sprite>
                </span>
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
    const drag = useRef<{ x: number; y: number } | null>(null);
    const [offset, setOffset] = useState({ x: 0, y: 0 });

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
    const release = (e: PointerEvent<HTMLDivElement>) => {
      const from = drag.current;
      drag.current = null;
      setOffset({ x: 0, y: 0 });
      if (!from || locked) return;
      const swipe = swipeOf(e.clientX - from.x, e.clientY - from.y);
      if (swipe === 'up') vote();
      else if (swipe === 'left') setShown((i) => i + 1);
      else if (swipe === 'right') setShown((i) => i - 1);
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
              <div
                className={locked ? 'hs-card hs-card--locked' : 'hs-card'}
                style={{ '--player': card.color, '--dx': `${offset.x}px`, '--dy': `${Math.min(0, offset.y)}px` } as CSSProperties}
                ref={ownTouches}
                data-testid="hs-card"
                data-player={card.id}
                data-dragging={drag.current !== null}
                tabIndex={locked ? undefined : 0}
                onKeyDown={(e) => {
                  if (locked) return;
                  if (e.key === 'ArrowRight') setShown((i) => i + 1);
                  else if (e.key === 'ArrowLeft') setShown((i) => i - 1);
                  else if (e.key === 'ArrowUp' || e.key === 'Enter') vote();
                }}
                onPointerDown={(e) => {
                  if (locked) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = { x: e.clientX, y: e.clientY };
                }}
                onPointerMove={(e) => {
                  if (drag.current) setOffset({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y });
                }}
                onPointerUp={release}
                onPointerCancel={() => {
                  drag.current = null;
                  setOffset({ x: 0, y: 0 });
                }}
              >
                <p className="hs-card__hint">{locked ? 'Vote locked in' : '↑ Swipe up to vote'}</p>
                <p className="hs-card__glyph">{card.glyph}</p>
                <p className="hs-card__name">{card.id === me.id ? 'Me' : card.name}</p>
                <p className="hs-card__dots" aria-hidden>
                  {view.choices.map((c) => (
                    <i key={c.id} className={c.id === card.id ? 'on' : undefined} style={player(c.color)} />
                  ))}
                </p>
                <p className="hs-card__hint">{locked ? ' ' : '← Swipe to change player →'}</p>
              </div>
              {!locked && (
                <button className="hs-pad__vote" style={player(card.color)} onClick={vote}>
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
