import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { CueSprite, EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import type { Effect } from '@tapup/engine/sprites';
import { FACES, WILD, countFace, lowestRaise, raises, type Bid, type liarsDice } from './logic';
import './liars-dice.css';

type TvView = ReturnType<typeof liarsDice.tvView>;
type PadView = ReturnType<typeof liarsDice.padView>;
type Input = { type: 'bid'; seq: number; qty: number; face: number } | { type: 'liar'; seq: number };

/** Which of the nine cells of a die face hold a pip. */
const PIPS: Record<number, readonly number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/** A die sized by its font size. Without a value it is face down. */
function Die({ value, hit }: { value?: number; hit?: boolean }) {
  if (value === undefined) return <span className="ld-die ld-die--down" aria-label="Hidden die" />;
  return (
    <span
      className={hit ? 'ld-die ld-die--hit' : 'ld-die'}
      role="img"
      aria-label={`${value}`}
      data-face={value}
      style={{ '--face': value } as CSSProperties}
    >
      {Array.from({ length: 9 }, (_, cell) => (
        <i key={cell} className={PIPS[value]!.includes(cell) ? 'ld-pip' : undefined} />
      ))}
    </span>
  );
}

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

const DIRS = ['up', 'down', 'left', 'right'] as const;
type Dir = (typeof DIRS)[number];
const SWIPES = { up: 'swipeUp', down: 'swipeDown', left: 'swipeLeft', right: 'swipeRight' } as const;
const KEYS: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
/** Finger travel that makes one step, so a long drag steps several times. */
const SWIPE_PX = 36;
/** Finger travel past which a touch is no longer a tap, so a swipe too short to step the dial does not bid. */
const TAP_PX = 10;

/**
 * Reports a step each time a finger on the element travels `SWIPE_PX` along its main axis, and a tap when it lifts
 * without having travelled. The touch is claimed outright, so the browser neither scrolls nor swallows the tap that
 * follows a quick flick.
 */
function useSwipe(onSwipe: (dir: Dir) => void, onTap: () => void): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef({ onSwipe, onTap });
  latest.current = { onSwipe, onTap };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let from: { x: number; y: number } | null = null;
    let tap: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      from = tap = { x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      if (!from) return;
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) >= TAP_PX) tap = null;
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
      from = { x: e.clientX, y: e.clientY };
      latest.current.onSwipe(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
    };
    const cancel = () => void (from = null);
    const up = () => {
      if (from && tap) latest.current.onTap();
      from = null;
    };
    const claim = (e: TouchEvent) => e.preventDefault();

    const off = new AbortController();
    const opts = { signal: off.signal, passive: false };
    el.addEventListener('pointerdown', down, opts);
    el.addEventListener('pointermove', move, opts);
    el.addEventListener('pointerup', up, opts);
    el.addEventListener('pointercancel', cancel, opts);
    el.addEventListener('touchstart', claim, opts);
    el.addEventListener('touchmove', claim, opts);
    return () => off.abort();
  }, []);
  return ref;
}

/**
 * The bid being built: swipe it up or down for how many dice, left or right for the face, and tap it to make the bid.
 * Arrow keys and Enter or Space do the same. Bidding here leaves Liar! as the game's only button.
 */
function Dial({ pick, to, onSwipe, onBid }: { pick: Bid; to: (dir: Dir) => Bid | null; onSwipe: (dir: Dir) => void; onBid: () => void }) {
  const ref = useSwipe(onSwipe, onBid);
  return (
    <div
      ref={ref}
      className="ld-dial"
      role="group"
      tabIndex={0}
      aria-label={`Your bid: ${pick.qty} times ${pick.face}. Swipe up or down for how many dice, left or right for the face. Tap to bid.`}
      data-testid="ld-dial"
      onClick={(e) => {
        // A screen reader activates the dial with a click that no pointer made; a finger's click is already a tap.
        if (e.detail === 0) onBid();
      }}
      onKeyDown={(e) => {
        const dir = KEYS[e.key];
        if (dir) onSwipe(dir);
        else if (e.key === 'Enter' || e.key === ' ') onBid();
      }}
    >
      {DIRS.map((dir) => (
        <span key={dir} className={`ld-dial__hint ld-dial__hint--${dir}`} data-off={to(dir) === null} aria-hidden>
          <CueSprite name={SWIPES[dir]} />
        </span>
      ))}
      <BidTag bid={pick} />
      <span className="ld-dial__help">
        Swipe ↕ how many · ↔ which face
        <b>Tap to bid</b>
      </span>
    </div>
  );
}

export const liarsDiceUi: GameUi<Input, TvView, PadView> = {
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
              {mate(view.turn, 'look')}
              {bid ? ': raise it or call Liar!' : ' opens the bidding'} · {secondsLeft(view.deadline, now())}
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

        <ul className="ld__rows" data-roomy={view.players.length <= 4}>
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

  Pad({ view, me, send, now }) {
    useTicker(250);
    const { reveal, bid } = view;
    const myTurn = view.turn === me.id;
    const lowest = lowestRaise(bid, view.total);
    const [pick, setPick] = useState<Bid | null>(lowest);
    // Set once this turn's choice is on its way, so a second tap cannot follow it.
    const [sent, setSent] = useState(false);
    useEffect(() => {
      setPick(lowestRaise(bid, view.total));
      setSent(false);
    }, [view.seq]);

    const who = (id: string) => (id === me.id ? 'You' : (view.names[id] ?? 'Someone'));
    const act = (input: Input) => {
      setSent(true);
      send(input);
      navigator.vibrate?.(8);
    };
    const canBid = (b: Bid) => b.qty >= 1 && b.qty <= view.total && raises(b, bid);
    /** The bid one swipe away: up and down change how many dice, right and left the face. Null when there is none that way. */
    const swiped = (dir: Dir): Bid | null => {
      if (!pick) return null;
      if (dir === 'left' || dir === 'right') {
        const next = { qty: pick.qty, face: pick.face + (dir === 'right' ? 1 : -1) };
        return FACES.includes(next.face as (typeof FACES)[number]) && canBid(next) ? next : null;
      }
      const qty = pick.qty + (dir === 'up' ? 1 : -1);
      // Keep the face when it still makes a raise; otherwise take the lowest face that does.
      const face = [pick.face, ...FACES].find((f) => canBid({ qty, face: f }));
      return face === undefined ? null : { qty, face };
    };
    const swipe = (dir: Dir) => {
      const next = sent ? null : swiped(dir);
      if (!next) return;
      setPick(next);
      navigator.vibrate?.(5);
    };

    const status = reveal
      ? `${who(reveal.challenger)} called Liar!`
      : myTurn
        ? `Your turn · ${secondsLeft(view.deadline, now())}`
        : `${who(view.turn ?? '')} is thinking. Watch the TV.`;

    return (
      <div className="ld-pad">
        <p className={myTurn ? 'ld-pad__status ld-pad__status--go' : 'ld-pad__status'} data-testid="ld-pad-status">
          {status}
        </p>

        <section className="ld-pad__cup">
          <p className="ld-pad__label">Your dice · keep them secret</p>
          <p className="ld-pad__dice" data-testid="ld-pad-dice">
            {view.mine.map((d, i) => (
              <Die key={i} value={d} hit={reveal ? counts(d, reveal.bid.face) : false} />
            ))}
          </p>
          <p className="ld-pad__label">
            <Die value={WILD} /> is wild · {view.total} dice in play
          </p>
        </section>

        {reveal ? (
          <section className="ld-pad__result" data-testid="ld-pad-result">
            <p>
              {who(reveal.bidder)} bid <BidTag bid={reveal.bid} />
            </p>
            <p>
              There {reveal.count === 1 ? 'is' : 'are'} <b>{reveal.count}</b>
            </p>
            <p className={reveal.loser === me.id ? 'ld-pad__verdict ld-pad__verdict--me' : 'ld-pad__verdict'}>
              {who(reveal.loser)} {reveal.final ? (reveal.loser === me.id ? 'are' : 'is') + ' out of dice!' : reveal.loser === me.id ? 'lose a die' : 'loses a die'}
            </p>
          </section>
        ) : (
          <>
            <p className="ld-pad__last">
              {bid ? (
                <>
                  {who(bid.by)} bid <BidTag bid={bid} />
                </>
              ) : myTurn ? (
                'You open the bidding'
              ) : (
                'No bid yet'
              )}
            </p>
            {myTurn && (
              <section className="ld-pad__controls">
                {pick && (
                  <Dial pick={pick} to={swiped} onSwipe={swipe} onBid={() => !sent && act({ type: 'bid', seq: view.seq, ...pick })} />
                )}
                {bid && (
                  <button className="big ld-pad__liar" disabled={sent} onClick={() => act({ type: 'liar', seq: view.seq })}>
                    Liar!
                  </button>
                )}
              </section>
            )}
          </>
        )}
      </div>
    );
  },
};
