import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { sizeContainer } from '@tapup/engine/client/container';
import { useFit } from '@tapup/engine/client/fit';
import { EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import type { Action } from '@tapup/engine/avatar';
import type { Effect } from '@tapup/engine/sprites';
import { WHY, type wordBomb } from './logic';
import './word-bomb.css';

type TvView = ReturnType<typeof wordBomb.tvView>;
type Pose = 'idle' | 'turn' | 'panic' | 'hit' | 'out' | 'win';
/** What a player's avatar does on the TV: braced while holding the bomb, shaking once the fuse is short. */
const CLIP: Record<Pose, Action> = { idle: 'idle', turn: 'ready', panic: 'shake', hit: 'stun', out: 'down', win: 'win' };

/** When each puff of smoke starts rising after the bomb bursts, left to right. */
const SMOKE = [300, 150, 450];

/** How much of the fuse is left, from 1 down to 0. */
const fuseLeft = (view: { deadline: number; fuseMs: number }, now: number) =>
  Math.min(1, Math.max(0, (view.deadline - now) / view.fuseMs));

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

/** A player's name under their avatar, whole however long it is. */
function Name({ name }: { name: string }) {
  return (
    <span className="wb__name" ref={useFit<HTMLSpanElement>(name)}>
      {name}
    </span>
  );
}

export const wordBombUi: GameUi<TvView> = {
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
    const typed = view.typing || (view.reject ? `${view.reject.word} ${view.reject.reason}` : '');
    const typing = useFit<HTMLParagraphElement>(typed);
    const call = useFit<HTMLParagraphElement>(`${view.phase} ${(winner ?? holder)?.name} ${view.boom?.out}`);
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

        <div ref={sizeContainer} className="wb__stage">
          <p className="wb__call" data-testid="wb-call" ref={call}>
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

          <p className="wb__typing" data-testid="wb-typing" data-empty={view.phase !== 'turn'} ref={typing}>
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
            {view.last ? (
              <>
                Last word: <b>{view.last.word}</b>
                {/* Whoever played it may have left the room since. */}
                {lastBy && <> by {lastBy.name}</>}
              </>
            ) : (
              view.phase !== 'done' && 'Any real word of 3 letters or more. No repeats.'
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
                <Name name={p.name} />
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
};
