import type { CSSProperties } from 'react';
import type { SwipeDir } from '@tapup/engine';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { Die } from '@tapup/engine/client/die';
import { EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import type { Effect } from '@tapup/engine/sprites';
import { WILD, countFace, dialText, secondsLeft, turnDial, type Bid, type DialAhead, type liarsDice } from './logic';
import './liars-dice.css';

type TvView = ReturnType<typeof liarsDice.tvView>;

function BidTag({ bid }: { bid: Bid }) {
  return (
    <span className="ld-bid" data-testid="ld-bid" aria-label={`${bid.qty} times ${bid.face}`}>
      <b>{bid.qty}</b>
      <span aria-hidden>×</span>
      <Die value={bid.face} />
    </span>
  );
}

const counts = (die: number, face: number) => die === face || die === WILD;

/**
 * A player on the TV: the avatar they built, standing beside their name. A player who has left the room keeps the name
 * they played under and has no avatar. `fx` plays a kit effect over the avatar once, as the player comes on.
 */
function Mate({ player, name, action, fx }: { player: Player | undefined; name: string; action: Action; fx?: Effect }) {
  return (
    <span className="ld-mate" style={{ '--player': player?.color } as CSSProperties}>
      {player && <AvatarSprite className="ld-mate__avatar" avatar={player.avatar} action={action} play />}
      {player && fx && (
        <span className="ld-mate__fx">
          <EffectSprite name={fx} />
        </span>
      )}
      <b>{name}</b>
    </span>
  );
}

export const liarsDiceUi: GameUi<TvView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const byId = new Map(players.map((p) => [p.id, p]));
    const name = (id: string) => byId.get(id)?.name ?? view.names[id] ?? 'Someone';
    const mate = (id: string, action: Action, fx?: Effect) => <Mate player={byId.get(id)} name={name(id)} action={action} fx={fx} />;
    const { reveal, bid } = view;
    const total = view.players.reduce((n, p) => n + p.dice, 0);

    return (
      <div className="ld">
        <header className="ld__sign">
          <h1>Liar's Dice</h1>
          <p className="ld__round">
            Round {view.round} · {total} dice in play
          </p>
          <i className="ld__fixture ld__fixture--lantern" aria-hidden />
          <i className="ld__fixture ld__fixture--lantern ld__fixture--far" aria-hidden />
        </header>
        <section className="ld__stage" data-phase={view.phase}>
          {reveal ? (
            <>
              <p className="ld__who">
                {mate(reveal.challenger, 'refuse', 'alert')}
                <span className="ld__call">
                  calls <em>Liar!</em>
                  <PropSprite name="bell" play className="ld__bell" />
                </span>
              </p>
              <BidTag bid={reveal.bid} />
              <p className="ld__count" data-testid="ld-count">
                There {reveal.count === 1 ? 'is' : 'are'} <b>{reveal.count}</b>
              </p>
              <p className="ld__verdict" data-testid="ld-verdict">
                {mate(reveal.loser, 'lose', 'shock')} {reveal.final ? 'is out of dice!' : 'loses a die'}
              </p>
            </>
          ) : bid ? (
            <>
              <p className="ld__who ld__who--bid">
                {mate(bid.by, 'nod')} bids
              </p>
              <BidTag bid={bid} />
            </>
          ) : (
            <p className="ld__who ld__who--open">New roll! Peek at your dice.</p>
          )}
          {view.turn !== null && (
            <p className="ld__turn" data-testid="ld-turn">
              <span className="ld__actor">
                {mate(view.turn, 'look')}
                {bid && ':'}
              </span>
              {bid ? 'raise it or call Liar!' : 'opens the bidding'} · {secondsLeft(view.deadline, now())}
            </p>
          )}
          {/* The chest the table plays for. When a bluff is caught it was a mimic all along. */}
          {reveal && reveal.loser === reveal.bidder ? (
            <i className="ld__mimic" data-testid="ld-mimic" aria-hidden />
          ) : (
            <span className="ld__loot" aria-hidden>
              <PropSprite name="chest" />
              <PropSprite name="coin" play className="ld__coin" />
            </span>
          )}
        </section>

        <ul className="ld__rows" data-roomy={view.players.length <= 4} data-full={view.players.length > 7} data-tally={!!reveal}>
          {view.players.map((p) => {
            const shown = reveal?.dice[p.id];
            const player = byId.get(p.id);
            const action: Action = reveal?.loser === p.id ? 'lose' : p.id === view.turn ? 'ready' : 'idle';
            return (
              <li
                key={p.id}
                className={p.id === view.turn ? 'ld__row ld__row--turn' : 'ld__row'}
                style={{ '--player': player?.color } as CSSProperties}
                data-testid="ld-row"
              >
                <span className="ld__seat">
                  {player && <AvatarSprite avatar={player.avatar} action={action} play />}
                </span>
                <span className="ld__name">{name(p.id)}</span>
                <span className="ld__dice">
                  {shown
                    ? shown.map((d, i) => <Die key={i} value={d} hit={counts(d, reveal.bid.face)} />)
                    : Array.from({ length: p.dice }, (_, i) => <Die key={i} />)}
                </span>
                {reveal && (
                  <span className="ld__tally">
                    {reveal.loser === p.id ? <em>−1 die</em> : shown ? countFace(shown, reveal.bid.face) : ''}
                  </span>
                )}
              </li>
            );
          })}
          <li className="ld__rule">
            A bid counts everyone's dice · <Die value={WILD} /> is wild
          </li>
        </ul>
      </div>
    );
  },

  ahead(view, control, value) {
    if (!view.ahead) return view;
    // The bid is made: the dial no longer turns.
    if (control !== 'dial') return { ...view, ahead: undefined };
    const { dial, over, total } = view.ahead as DialAhead;
    const next = turnDial(dial, value as SwipeDir, over, total);
    return { ...view, ...dialText(next), ahead: { dial: next, over, total } };
  },
};
