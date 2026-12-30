import { useEffect, useState, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface, type SwipeDir } from '@tapup/engine/client/gestures';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { STEP, type auctionHouse } from './logic';
import './auction-house.css';

type TvView = ReturnType<typeof auctionHouse.tvView>;
type PadView = ReturnType<typeof auctionHouse.padView>;
type Input = { bid: number; lock: boolean };

/** The reveal plays in beats, each this long after the bidding closed: paddles up, the hammer, the real worth. */
const SOLD_AT = 2_500;
const WORTH_AT = 5_500;
type Beat = 'bid' | 'paddles' | 'sold' | 'worth';

function beatOf(view: { phase: 'bid' | 'reveal'; since: number }, now: number): Beat {
  if (view.phase === 'bid') return 'bid';
  const into = now - view.since;
  return into < SOLD_AT ? 'paddles' : into < WORTH_AT ? 'sold' : 'worth';
}

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
const player = (color: string) => ({ '--player': color }) as CSSProperties;

/** How a sale turned out for the buyer. */
function verdict(paid: number, worth: number): { kind: 'over' | 'bargain' | 'fair'; text: string } {
  if (paid > worth) return { kind: 'over', text: `Overpaid by $${paid - worth}` };
  if (paid < worth) return { kind: 'bargain', text: `A bargain: $${worth - paid} up` };
  return { kind: 'fair', text: 'Paid a fair price' };
}

/** A lot from the sheet, animated; `art` is its row. */
function LotSprite({ art, className }: { art: number; className?: string }) {
  return <i className={className ? `ah-lot ${className}` : 'ah-lot'} style={{ '--row': art } as CSSProperties} aria-hidden />;
}

export const auctionHouseUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const bidders = players.filter((p) => p.id in view.cash);
    const beat = beatOf(view, now());
    const sale = view.sale;
    const winner = sale?.winner ? bidders.find((p) => p.id === sale.winner) : undefined;
    const outcome = sale && winner ? verdict(sale.paid, sale.worth) : null;
    const last = view.round === view.rounds;

    return (
      <div className="ah" data-beat={beat} style={{ '--bidders': bidders.length } as CSSProperties}>
        <header className="ah__head">
          <p className="ah__pill">
            Lot {view.round}/{view.rounds}
          </p>
          <p className="ah__title">Auction House</p>
          <p className="ah__pill ah__pill--clock" data-testid="ah-clock">
            {beat === 'bid' ? `${view.locked.length}/${bidders.length} locked in` : last ? 'Scores' : 'Next lot'}
            <b>{secondsLeft(view.deadline, now())}</b>
          </p>
        </header>

        <section className="ah__block">
          <div className="ah__plinth">
            <i className="ah__glow" aria-hidden />
            <LotSprite art={view.lot.art} className="ah__lot" />
            <i className="ah__hammer" aria-hidden />
            <i className="ah__stand" aria-hidden />
          </div>
          <div className="ah__card">
            <p className="ah__name" data-testid="ah-lot">
              {view.lot.name}
            </p>
            <p className="ah__pitch">{view.lot.pitch}</p>
            {beat === 'bid' || beat === 'paddles' || !sale ? (
              <p className="ah__range">
                Worth somewhere from <b>${view.lot.lo}</b> to <b>${view.lot.hi}</b>
              </p>
            ) : (
              <div className="ah__result" data-testid="ah-result">
                <p className="ah__sold">
                  {winner ? (
                    <>
                      Sold to <b>{winner.name}</b> for <b>${sale.paid}</b>
                    </>
                  ) : (
                    'No bids. Unsold.'
                  )}
                </p>
                {beat === 'worth' && (
                  <p className="ah__worth" data-testid="ah-worth">
                    Really worth <b>${sale.worth}</b>
                  </p>
                )}
                {beat === 'worth' && outcome && (
                  <p className={`ah__verdict ah__verdict--${outcome.kind}`} data-testid="ah-verdict">
                    {outcome.text}
                  </p>
                )}
              </div>
            )}
          </div>
        </section>

        <ol className="ah__floor">
          {bidders.map((p) => {
            const won = sale?.winner === p.id;
            const locked = view.locked.includes(p.id);
            const amount = view.bids?.[p.id] ?? 0;
            // The winner's total moves only when the TV shows what the lot was worth.
            const total =
              view.cash[p.id]! + view.loot[p.id]! + (won && sale && beat !== 'worth' ? sale.paid - sale.worth : 0);
            // The lot being revealed joins the winner's shelf with the hammer.
            const shelf = won && beat === 'paddles' ? view.won[p.id]!.slice(0, -1) : view.won[p.id]!;
            const settled = won && beat === 'worth' ? outcome?.kind : undefined;
            return (
              <li
                key={p.id}
                className={won && beat !== 'paddles' ? 'ah-bidder ah-bidder--won' : 'ah-bidder'}
                style={player(p.color)}
                data-testid="ah-bidder"
              >
                <span
                  className={`ah-paddle${view.bids ? ' ah-paddle--up' : locked ? ' ah-paddle--in' : ''}`}
                  data-testid="ah-paddle"
                >
                  {view.bids ? (amount > 0 ? `$${amount}` : 'Pass') : locked ? '✓' : '…'}
                </span>
                <span className="ah-bidder__figure">
                  {settled === 'bargain' && <i className="ah-bidder__confetti" aria-hidden />}
                  <AvatarSprite
                    className="ah-bidder__avatar"
                    avatar={p.avatar}
                    action={settled === 'over' ? 'lose' : settled ? 'win' : beat === 'bid' && !locked ? 'look' : 'idle'}
                    play
                    label={p.name}
                  />
                </span>
                <span className="ah-bidder__plate">
                  <span className="ah-bidder__name">{p.name}</span>
                  <span className="ah-bidder__total" data-testid="ah-total">
                    <i className="ah-coin" aria-hidden />${total}
                  </span>
                </span>
                <span className="ah-bidder__shelf" aria-label={`${shelf.length} lots won`}>
                  {shelf.map((art, i) => (
                    <LotSprite key={i} art={art} className="ah-bidder__item" />
                  ))}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker(250);
    const most = view.cash - (view.cash % STEP);
    // The bid on the paddle, moved here first so a swipe never waits for the server.
    const [draft, setDraft] = useState(view.bid);
    // Locked here on the swipe, until the server's view says so too.
    const [sent, setSent] = useState(false);
    useEffect(() => {
      setDraft(view.bid);
      setSent(false);
    }, [view.round, view.phase]);
    const locked = view.locked || sent;
    const bid = view.locked ? view.bid : Math.min(draft, most);
    const beat = beatOf(view, now());

    const move = (by: number) => {
      const next = Math.min(most, Math.max(0, bid + by));
      // A short buzz for each step and a long one at either end, so the bid can be counted without looking.
      navigator.vibrate?.(next === bid ? 60 : 10);
      if (next === bid) return;
      setDraft(next);
      send({ bid: next, lock: false });
    };
    const lock = () => {
      if (locked) return;
      setSent(true);
      send({ bid, lock: true });
      navigator.vibrate?.([20, 40, 20]);
    };
    const swipe = (dir: SwipeDir) => {
      if (dir === 'up') move(STEP);
      else if (dir === 'down') move(-STEP);
      else if (dir === 'right') lock();
    };

    if (!view.playing) return <p className="ah-pad__status">The auction is under way. You are in from the next game.</p>;

    const sale = view.sale;
    const outcome = sale?.winner ? verdict(sale.paid, sale.worth) : null;

    return (
      <div className="ah-pad">
        <p className="ah-pad__round">
          Lot {view.round} of {view.rounds} · Cash <b data-testid="ah-pad-cash">${view.cash + (sale?.mine && beat !== 'worth' ? sale.paid : 0)}</b>
        </p>
        <div className="ah-pad__lot">
          <LotSprite art={view.lot.art} className="ah-pad__sprite" />
          <p className="ah-pad__name">{view.lot.name}</p>
          {view.phase === 'bid' && (
            <p className="ah-pad__tip" data-testid="ah-pad-tip">
              Your secret tip: worth about <b>${view.tip}</b>
            </p>
          )}
        </div>

        {view.phase === 'reveal' ? (
          <div className="ah-pad__result" data-testid="ah-pad-result">
            {beat !== 'worth' || !sale ? (
              <p className="ah-pad__verdict">Eyes on the TV…</p>
            ) : (
              <>
                <p className="ah-pad__verdict">
                  {sale.winner === null
                    ? 'Nobody bid'
                    : sale.mine
                      ? `You bought it for $${sale.paid}`
                      : `Sold for $${sale.paid}`}
                </p>
                <p className="ah-pad__gain">
                  Really worth ${sale.worth}
                  {sale.mine && outcome ? ` · ${outcome.text}` : ''}
                </p>
              </>
            )}
          </div>
        ) : (
          <>
            <GestureSurface
              className={locked ? 'ah-pad__paddle ah-pad__paddle--locked' : 'ah-pad__paddle'}
              data-testid="ah-pad-paddle"
              aria-label={`Your bid: $${bid}. Swipe up to raise, down to lower, right to lock in.`}
              disabled={locked}
              onSwipe={swipe}
            >
              <p className="ah-pad__hint">{locked ? 'Locked in' : `↑ Raise $${STEP}`}</p>
              <p className="ah-pad__bid" data-testid="ah-pad-bid">
                {bid > 0 ? `$${bid}` : 'Pass'}
              </p>
              <p className="ah-pad__hint">{locked ? ' ' : `↓ Lower $${STEP} · Lock in →`}</p>
            </GestureSurface>
            {!locked && (
              <button className="ah-pad__lock" onClick={lock}>
                {bid > 0 ? `Lock in $${bid}` : 'Pass on this lot'}
              </button>
            )}
            <p className="ah-pad__status" data-testid="ah-pad-status">
              {!locked
                ? `Bidding closes in ${secondsLeft(view.deadline, now())}`
                : view.waitingFor > 0
                  ? `Waiting for ${view.waitingFor} more…`
                  : 'Everyone is in.'}
            </p>
          </>
        )}
      </div>
    );
  },
};
