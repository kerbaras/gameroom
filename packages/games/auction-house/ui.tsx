import type { CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { useTicker } from '@tapup/engine/client/clock';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { bidStep, bidText, verdict, type auctionHouse } from './logic';
import './auction-house.css';

type TvView = ReturnType<typeof auctionHouse.tvView>;

/** The hammer falls this long after the paddles go up. */
const SOLD_AT = 2_500;
type Beat = 'bid' | 'paddles' | 'sold' | 'worth';

function beatOf({ phase, since }: Pick<TvView, 'phase' | 'since'>, now: number): Beat {
  if (phase !== 'reveal') return phase;
  return now - since < SOLD_AT ? 'paddles' : 'sold';
}

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));
const player = (color: string) => ({ '--player': color }) as CSSProperties;

/** A lot from the sheet, animated; `art` is its row. */
function LotSprite({ art, className }: { art: number; className?: string }) {
  return <i className={className ? `ah-lot ${className}` : 'ah-lot'} style={{ '--row': art } as CSSProperties} aria-hidden />;
}

export const auctionHouseUi: GameUi<never, TvView> = {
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

  ahead(view, _control, dir) {
    if (!view.ahead || dir === 'left') return view;
    // Locked in: the bid no longer moves.
    if (dir !== 'up' && dir !== 'down') return { ...view, ahead: undefined };
    const { amount, cash } = view.ahead as { amount: number; cash: number };
    const next = bidStep(amount, dir, cash);
    return { ...view, big: bidText(next), ahead: { amount: next, cash } };
  },
};
