import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import type { Action } from '@tapup/engine/avatar';
import type { Cue, Effect } from '@tapup/engine/sprites';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { CueSprite, EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { Potato } from './art';
import { DIRS, NTH, type Dir, type hotPotatoQuiz } from './logic';
import './hot-potato-quiz.css';

type TvView = ReturnType<typeof hotPotatoQuiz.tvView>;

const CUES: Record<Dir, Cue> = { left: 'swipeLeft', up: 'swipeUp', right: 'swipeRight' };
const ARROWS: Record<Dir, string> = { left: '←', up: '↑', right: '→' };

const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);

function clipOf(view: TvView, id: string): Action {
  const { reveal } = view;
  if (view.phase === 'done') return Math.max(...Object.values(view.scores)) === view.scores[id] ? 'win' : 'idle';
  if (reveal) {
    if (reveal.how === 'boom' && reveal.holder === id) return 'stun';
    if (view.holder === id && reveal.how !== 'boom') return 'carry';
    if ((reveal.gains[id] ?? 0) > 0) return 'cheer';
    return reveal.picks[id] ? 'refuse' : 'idle';
  }
  if (view.holder === id) return view.phase === 'toss' ? 'throw' : 'carry';
  return view.answered.includes(id) ? 'nod' : 'idle';
}

function call(view: TvView, name: (id: string | null) => string): string {
  const { reveal } = view;
  const holder = name(view.holder);
  if (reveal) {
    if (reveal.how === 'boom') return `Kaboom, ${reveal.holderName}! ${holder} is next`;
    if (reveal.how === 'lost') return `We lost ${reveal.holderName}! ${holder} is next`;
    return `${holder} catches it!`;
  }
  switch (view.phase) {
    case 'ready':
      return `${holder} starts with the potato`;
    case 'read':
      return `${holder} is about to shout`;
    case 'toss':
      return `${holder} throws it!`;
    case 'swell':
      return 'It’s going to blow!';
    case 'done':
      return 'The potato has gone cold';
    default:
      return view.shown < DIRS.length ? `Listen to ${holder}!` : `Swipe now! ${holder} can throw`;
  }
}

const PUFF_MS = 900;
/** A one-shot effect puffed again and again. It runs on its own clock, as reduced motion ends a one-shot at once. */
function Puffs({ name, className }: { name: Effect; className: string }) {
  const [puff, setPuff] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setPuff((n) => n + 1), PUFF_MS);
    return () => clearInterval(timer);
  }, []);
  return <EffectSprite key={puff} name={name} className={className} />;
}

/** Each step down in size when a call does not fit, and the smallest it gets. */
const CALL_STEP = 0.92;
const CALL_MIN_SCALE = 0.5;

/** The call above the question. Two lines hold any call in letters; wider names, as in emoji, shrink it until two lines do. */
function Call({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      let scale = 1;
      el.style.setProperty('--hpq-fit', '1');
      while (el.scrollHeight > el.clientHeight && scale > CALL_MIN_SCALE) {
        scale *= CALL_STEP;
        el.style.setProperty('--hpq-fit', String(scale));
      }
    };
    fit();
    // Refit when the pill itself changes size: the TV resized, or the font arrived.
    const watcher = new ResizeObserver(fit);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [text]);
  return (
    <p className="hpq__call" data-testid="hpq-call" ref={ref}>
      {text}
    </p>
  );
}

export const hotPotatoQuizUi: GameUi<never, TvView> = {
  Tv({ view, players }) {
    const { reveal } = view;
    const byId = new Map(players.map((p) => [p.id, p]));
    const seated = view.seats.map((id) => byId.get(id)).filter((p): p is Player => !!p);
    const name = (id: string | null) => byId.get(id ?? '')?.name ?? 'Someone';
    const slot = (id: string | null) => (view.seats.indexOf(id ?? '') + 0.5) / view.seats.length;
    const boom = reveal?.how === 'boom' ? reveal.holder : null;

    return (
      <div className="hpq" data-phase={view.phase} data-heat={view.heat} style={{ '--hpq-n': Math.max(3, view.seats.length) } as CSSProperties}>
        <div className="hpq__sky" aria-hidden />
        <div className="hpq__glow" aria-hidden />
        <p className="hpq__title">Hot Potato Quiz</p>
        <Call text={call(view, name)} />
        {view.round > 0 && (
          <p className="hpq__round">
            {view.round} / {view.rounds}
          </p>
        )}

        <div className="hpq__card">
          <p className="hpq__question" data-testid="hpq-question">
            {view.phase === 'ready' ? 'Only one phone shows the answers. Listen, then swipe!' : view.phase === 'done' ? 'Good shouting, everyone!' : view.question}
          </p>
        </div>

        {view.phase !== 'done' && (
          <ol className="hpq__slots">
            {DIRS.map((dir, i) => {
              const state = reveal ? (dir === reveal.answer ? 'right' : 'wrong') : i < view.shown ? (i === view.shown - 1 ? 'now' : 'on') : 'off';
              return (
                <li key={dir} className="hpq__slot" data-testid="hpq-slot" data-state={state}>
                  {reveal ? (
                    <b>{reveal.choices[i]}</b>
                  ) : (
                    <>
                      <CueSprite name={CUES[dir]} className="hpq__cue" />
                      <b>{NTH[dir]} shout</b>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        )}

        <div className="hpq__ground" aria-hidden />
        <div className="hpq__row">
          {seated.map((p) => {
            const pick = reveal?.picks[p.id];
            const gain = reveal?.gains[p.id] ?? 0;
            return (
              <div
                key={p.id}
                className="hpq__seat"
                data-testid="hpq-seat"
                data-holder={view.holder === p.id}
                data-answered={view.answered.includes(p.id)}
                style={{ '--player': p.color } as CSSProperties}
              >
                {pick && (
                  <span className="hpq__pick" data-right={pick === reveal?.answer}>
                    {ARROWS[pick]}
                  </span>
                )}
                {!reveal && view.answered.includes(p.id) && <span className="hpq__pick">✓</span>}
                <span className="hpq__fig">
                  <AvatarSprite avatar={p.avatar} action={clipOf(view, p.id)} play label={p.name} />
                  {boom === p.id && <EffectSprite name="stun" className="hpq__stun" />}
                  {gain > 0 && <EffectSprite key={view.round} name="confetti" className="hpq__cheer" />}
                </span>
                <span className="hpq__name">
                  <b>{p.name}</b>
                </span>
                <span className="hpq__score">
                  <PropSprite name="coin" play={gain > 0} className="hpq__coin" />
                  {view.scores[p.id] ?? 0}
                  {gain !== 0 && <em data-lost={gain < 0}>{signed(gain)}</em>}
                </span>
              </div>
            );
          })}
          {view.holder && !boom && (
            <div className="hpq__potato" data-testid="hpq-potato" style={{ '--hpq-x': slot(view.holder) } as CSSProperties}>
              {view.heat > 0 && <Puffs name="smoke" className="hpq__steam" />}
              {(view.heat === 2 || view.phase === 'swell') && <Puffs name="spark" className="hpq__steam" />}
              <Potato heat={view.phase === 'swell' ? 2 : view.heat} />
            </div>
          )}
          {boom && (
            <div className="hpq__blast" style={{ '--hpq-x': slot(boom) } as CSSProperties}>
              <EffectSprite name="burst" />
              <EffectSprite name="impact" />
              <span>Kaboom!</span>
            </div>
          )}
        </div>
      </div>
    );
  },
};
