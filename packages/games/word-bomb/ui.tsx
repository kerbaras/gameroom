import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import type { Action } from '@tapup/engine/avatar';
import type { Effect } from '@tapup/engine/sprites';
import type { Reason, wordBomb } from './logic';
import './word-bomb.css';

type TvView = ReturnType<typeof wordBomb.tvView>;
type PadView = ReturnType<typeof wordBomb.padView>;
type Input = { turn: number; word: string } | { turn: number; typing: string };

/** How often the phone shares what is being typed with the TV. */
const TYPING_MS = 300;
/** An unanswered word is sent again this often, so one lost message does not cost a life. */
const RESEND_MS = 1_000;

const WHY: Record<Reason, string> = {
  short: 'Too short',
  missing: 'The letters are missing',
  unknown: 'Not in the dictionary',
  used: 'Already played',
};

type Pose = 'idle' | 'turn' | 'panic' | 'hit' | 'out' | 'win';
/** What a player's avatar does on the TV: braced while holding the bomb, shaking once the fuse is short. */
const CLIP: Record<Pose, Action> = { idle: 'idle', turn: 'ready', panic: 'shake', hit: 'stun', out: 'down', win: 'win' };

/** When each puff of smoke starts rising after the bomb bursts, left to right. */
const SMOKE = [300, 150, 450];

/** How much of the fuse is left, from 1 down to 0. */
const fuseLeft = (view: { deadline: number; fuseMs: number }, now: number) =>
  Math.min(1, Math.max(0, (view.deadline - now) / view.fuseMs));

function Fuse({ left, className }: { left: number; className: string }) {
  return (
    <div className={className} data-low={left < 0.3} data-testid="wb-fuse">
      <span style={{ width: `${left * 100}%` }} />
    </div>
  );
}

function Hearts({ lives, max }: { lives: number; max: number }) {
  return (
    <span className="wb-hearts" aria-label={`${lives} of ${max} lives`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className="wb-icon" data-lost={i >= lives}>
          <PropSprite name="heart" />
        </span>
      ))}
    </span>
  );
}

/** A one-shot effect from the kit played over and over, for as long as it is on screen. It is left out with reduced motion. */
function Repeat({ name, className, delay = 0, at }: { name: Effect; className?: string; delay?: number; at?: number }) {
  const [round, setRound] = useState(delay ? -1 : 0);
  // Read on every round, so turning reduced motion on mid game ends the replays instead of spinning through them.
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    if (!delay) return;
    const id = window.setTimeout(() => setRound(0), delay);
    return () => clearTimeout(id);
  }, [delay]);
  return still || round < 0 ? null : (
    <span className={className} data-at={at}>
      <EffectSprite key={round} name={name} onDone={() => setRound(round + 1)} />
    </span>
  );
}

/** A word with the asked letters lit up. */
function Lit({ word, prompt }: { word: string; prompt: string }): ReactNode {
  const at = word.indexOf(prompt);
  if (at < 0) return word;
  return (
    <>
      {word.slice(0, at)}
      <mark>{prompt}</mark>
      {word.slice(at + prompt.length)}
    </>
  );
}

export const wordBombUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(100);
    const byId = new Map(players.map((p) => [p.id, p]));
    const holder = byId.get(view.turn ?? view.boom?.playerId ?? '');
    const winner = byId.get(view.winner ?? '');
    const lastBy = byId.get(view.last?.playerId ?? '');
    const left = view.phase === 'turn' ? fuseLeft(view, now()) : 0;

    const low = view.phase === 'turn' && left < 0.3;

    // A word that was just accepted pops over whoever played it.
    const pops = useEffects<string>();
    const lastWord = view.last?.word;
    const seen = useRef(lastWord);
    useEffect(() => {
      if (seen.current === lastWord) return;
      seen.current = lastWord;
      if (view.last) pops.start('pop', view.last.playerId);
    }, [lastWord, view.last, pops]);
    const who = (p: typeof holder) =>
      p && (
        <span className="wb__who" style={{ '--player': p.color } as CSSProperties}>
          <span className="wb__face" aria-hidden>
            <AvatarSprite avatar={p.avatar} label="" />
          </span>
          <b>{p.name}</b>
        </span>
      );

    return (
      <div className="wb" data-phase={view.phase} data-low={low}>
        <div className="wb__sky" aria-hidden />
        <div className="wb__hills" aria-hidden />
        <div className="wb__tint" aria-hidden />
        <p className="wb__title" aria-hidden>
          Word Bomb
        </p>

        <div className="wb__stage">
          <p className="wb__call" data-testid="wb-call">
            {view.phase === 'done' ? (
              winner ? (
                <>{who(winner)} is the last one standing!</>
              ) : (
                'Game over'
              )
            ) : view.phase === 'boom' ? (
              <>
                {who(holder)} {view.boom?.out ? 'is out!' : 'loses a life!'}
              </>
            ) : (
              <>{who(holder)} type a word with</>
            )}
          </p>

          {view.phase === 'turn' ? (
            <div className="wb__bomb" data-testid="wb-bomb" data-low={low}>
              <div className="wb__rope" data-testid="wb-fuse">
                <span style={{ height: `${left * 100}%` }}>
                  <Repeat name="spark" className="wb__spark" />
                </span>
              </div>
              <div className="wb__ball">
                <PropSprite name="bomb" play className="wb__prop" />
                <span data-testid="wb-prompt" data-long={view.prompt.length > 2}>
                  {view.prompt}
                </span>
              </div>
            </div>
          ) : view.phase === 'done' && winner ? (
            <div className="wb__burst" data-testid="wb-bomb" data-kind="win">
              <Repeat name="confetti" className="wb__fx" />
              <PropSprite name="trophy" play className="wb__trophy" />
              <AvatarSprite className="wb__champ" avatar={winner.avatar} action="win" play label={winner.name} />
              <PropSprite name="trophy" play className="wb__trophy" />
              <span className="wb__word">Winner!</span>
            </div>
          ) : (
            <div className="wb__burst" data-testid="wb-bomb" data-kind="boom">
              {SMOKE.map((delay, i) => (
                <Repeat key={i} name="smoke" className="wb__smoke" at={i} delay={delay} />
              ))}
              <EffectSprite name="burst" className="wb__fx" />
              <span className="wb__word">Boom!</span>
            </div>
          )}

          <p
            className="wb__typing"
            data-testid="wb-typing"
            data-empty={view.phase !== 'turn'}
            style={{ '--n': view.typing.length || (view.reject ? view.reject.word.length + WHY[view.reject.reason].length + 2 : 1) } as CSSProperties}
          >
            {view.phase !== 'turn' ? (
              ' '
            ) : view.typing ? (
              <Lit word={view.typing} prompt={view.prompt} />
            ) : view.reject ? (
              <span className="wb__reject" key={view.reject.n}>
                <s>{view.reject.word || '…'}</s> {WHY[view.reject.reason]}
              </span>
            ) : (
              <span className="wb__idle">…</span>
            )}
          </p>

          <p className="wb__last" data-testid="wb-last">
            {view.last && lastBy ? (
              <>
                Last word: <b>{view.last.word}</b> by {lastBy.name}
              </>
            ) : (
              'Any real word of 3 letters or more. No repeats.'
            )}
          </p>
        </div>

        <div className="wb__ground" aria-hidden />
        <ul className="wb__players">
          {view.players.map((seat) => {
            const p = byId.get(seat.id);
            if (!p) return null;
            const pose: Pose =
              seat.lives === 0
                ? 'out'
                : view.phase === 'boom' && seat.id === view.boom?.playerId
                  ? 'hit'
                  : seat.id === view.winner
                    ? 'win'
                    : seat.id === view.turn
                      ? low
                        ? 'panic'
                        : 'turn'
                      : 'idle';
            return (
              <li key={seat.id} data-pose={pose === 'panic' ? 'turn' : pose} data-testid="wb-player" style={{ '--player': p.color } as CSSProperties}>
                <span className="wb__char">
                  <AvatarSprite avatar={p.avatar} action={CLIP[pose]} play label={p.name} />
                  {pose === 'panic' && <Repeat name="alert" className="wb__over" />}
                  {pose === 'hit' && <EffectSprite name="stun" className="wb__over" />}
                  {pops.live.map(({ id, name, at }) => at === seat.id && <EffectSprite key={id} name={name} className="wb__over" onDone={() => pops.end(id)} />)}
                </span>
                <span className="wb__name">{p.name}</span>
                <span className="wb__stats">
                  <Hearts lives={seat.lives} max={view.maxLives} />
                  <span className="wb__words">
                    <span className="wb-icon">
                      <PropSprite name="coin" />
                    </span>
                    {seat.words}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker(100);
    const field = useRef<HTMLInputElement>(null);
    const [text, setText] = useState('');
    // The word waiting for the server's verdict, with what the view showed when it was sent.
    const [sent, setSent] = useState<{ turn: number; word: string; rejects: number } | null>(null);

    const rejects = view.reject?.n ?? 0;
    const waiting = view.myTurn && sent?.turn === view.turnNo && sent.rejects === rejects ? sent : null;
    const out = view.lives === 0;

    // A new turn starts with an empty field.
    useEffect(() => setText(''), [view.turnNo]);

    useEffect(() => {
      if (!waiting) return;
      const id = window.setInterval(() => send({ turn: waiting.turn, word: waiting.word }), RESEND_MS);
      return () => clearInterval(id);
    }, [waiting, send]);

    // Shows the TV what is being typed, at most every TYPING_MS. Nothing is shared yet after a reload, so the TV's copy is replaced.
    const shared = useRef<string | null>(null);
    useEffect(() => {
      if (!view.myTurn || waiting || shared.current === text) return;
      const id = window.setTimeout(() => {
        shared.current = text;
        send({ turn: view.turnNo, typing: text });
      }, TYPING_MS);
      return () => clearTimeout(id);
    }, [text, view.myTurn, view.turnNo, waiting, send]);

    const submit = (e: FormEvent) => {
      e.preventDefault();
      field.current?.focus();
      const word = text.trim();
      if (!view.myTurn || waiting || !word) return;
      setSent({ turn: view.turnNo, word, rejects });
      // The rejected word stays in the field: do not share it again, so the TV keeps showing why it was rejected.
      shared.current = text;
      send({ turn: view.turnNo, word });
      navigator.vibrate?.(10);
    };

    const left = view.phase === 'turn' ? fuseLeft(view, now()) : 0;
    const state = view.phase !== 'turn' ? view.phase : view.myTurn ? 'mine' : 'theirs';

    const headline =
      view.phase === 'done'
        ? view.won
          ? 'You win!'
          : view.winnerName === null
            ? 'Game over'
            : `${view.winnerName} wins!`
        : view.phase === 'boom'
          ? view.boomMine
            ? out
              ? 'Boom! You are out'
              : 'Boom! You lost a life'
            : `Boom! ${view.holderName} ${view.boom?.out ? 'is out' : 'lost a life'}`
          : view.myTurn
            ? 'Your turn! Type a word with'
            : `${view.holderName} has the bomb`;

    const note = waiting
      ? 'Checking…'
      : view.myTurn && view.reject
        ? `${WHY[view.reject.reason]}: ${view.reject.word || '…'}`
        : view.last
          ? `Last word: ${view.last.word} by ${view.lastName}`
          : '';

    return (
      <form className="wb-pad" data-state={state} onSubmit={submit}>
        <p className="wb-pad__headline" data-testid="wb-pad-headline">
          {headline}
        </p>
        <div className="wb-pad__prompt" data-testid="wb-pad-prompt">
          {view.phase === 'turn' ? (
            view.prompt
          ) : view.phase === 'boom' ? (
            <>
              <Repeat name="smoke" className="wb-pad__art" delay={SMOKE[1]} />
              <EffectSprite name="burst" className="wb-pad__art" />
            </>
          ) : (
            <PropSprite name="trophy" play className="wb-pad__art" />
          )}
        </div>
        <Fuse className="wb-pad__fuse" left={left} />
        <input
          ref={field}
          className="wb-pad__field"
          data-testid="wb-pad-field"
          aria-label="Your word"
          placeholder={out ? 'You are out' : view.myTurn ? 'Type a word' : 'Get ready…'}
          value={text}
          maxLength={30}
          disabled={out || view.phase === 'done'}
          onChange={(e) => setText(e.target.value)}
          type="text"
          inputMode="text"
          enterKeyHint="send"
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
        />
        <button
          className="wb-pad__send"
          type="submit"
          disabled={!view.myTurn || !!waiting || !text.trim()}
          // Keeps the keyboard open: the button never takes focus from the field.
          onMouseDown={(e) => e.preventDefault()}
        >
          Send
        </button>
        <p className="wb-pad__note" data-reject={!waiting && view.myTurn && !!view.reject} key={rejects} data-testid="wb-pad-note">
          {note}
        </p>
        <p className="wb-pad__me">
          <Hearts lives={view.lives} max={view.maxLives} />
          <span>
            {view.words} {view.words === 1 ? 'word' : 'words'}
          </span>
        </p>
      </form>
    );
  },
};
