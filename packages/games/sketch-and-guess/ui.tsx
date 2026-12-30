import { memo, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { CueSprite, EffectSprite, PropSprite, useEffects } from '@tapup/engine/client/sprites';
import { COLORS, GRID, MAX_POINTS, MAX_STROKES, encodePoint, inkOps, pointAt, pointCount, svgPoints, type Stroke } from './ink';
import type { sketchAndGuess } from './logic';
import './sketch-and-guess.css';

type TvView = ReturnType<typeof sketchAndGuess.tvView>;
type PadView = ReturnType<typeof sketchAndGuess.padView>;
type Input = Parameters<typeof sketchAndGuess.onInput>[3];
type Send = (input: Input) => void;

/** New points leave the phone this often, one batch at a time. */
const SEND_EVERY_MS = 250;
/** A batch the server has not answered by now is taken as lost and sent again. */
const RESEND_MS = 2_000;
/** Grid units a finger must travel before the stroke gets another point. */
const MIN_STEP = 3;
const SWIPE_PX = 30;
const HOLD_MS = 600;

/** The kit fixtures that stand in the grass, each with where its foot is across the screen, in percent. */
const SCENERY = [
  ['spruce', 1], ['oak', 49.5], ['flower', 56], ['bush', 62], ['flower', 71], ['flower', 80], ['bush', 87], ['oak', 94], ['spruce', 99.5],
] as const;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

const Line = memo(function Line({ c, p }: Stroke) {
  return <polyline points={svgPoints(p)} stroke={COLORS[c]} />;
});

function Drawing({ strokes }: { strokes: readonly Stroke[] }) {
  return (
    <svg className="sg-ink" viewBox={`0 0 ${GRID} ${GRID}`} aria-hidden="true">
      {strokes.map((s, i) => (
        <Line key={i} c={s.c} p={s.p} />
      ))}
    </svg>
  );
}

function Word({ mask }: { mask: string }) {
  return (
    <span className="sg-word" aria-label={mask.replace(/_/g, ' blank ')}>
      {[...mask].map((ch, i) => (
        <span key={i} className={ch === ' ' ? 'sg-word__gap' : 'sg-word__slot'}>
          {ch === '_' ? '' : ch}
        </span>
      ))}
    </span>
  );
}

/** Sideways swipes on an element: `step` is +1 for a swipe to the left (next), -1 to the right. */
function useSwipe(onSwipe: (step: 1 | -1) => void) {
  const from = useRef<number | null>(null);
  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      from.current = e.clientX;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      if (from.current === null) return;
      const dx = e.clientX - from.current;
      from.current = null;
      if (Math.abs(dx) >= SWIPE_PX) onSwipe(dx < 0 ? 1 : -1);
    },
    onPointerCancel() {
      from.current = null;
    },
  };
}

const wrap = (i: number, length: number) => (i + length) % length;

function WordPicker({ view, send, now }: { view: PadView; send: Send; now: () => number }) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState(false);
  const swipe = useSwipe((step) => setAt((i) => wrap(i + step, view.choices.length)));
  return (
    <div className="sg-pad">
      <p className="sg-pad__status sg-pad__status--go">Your turn to draw · {secondsLeft(view.deadline, now())}</p>
      <div className="sg-pick" {...swipe} data-testid="sg-pick">
        <p className="sg-pick__word">{view.choices[at]}</p>
        <p className="sg-pick__dots" aria-hidden="true">
          {view.choices.map((word, i) => (
            <span key={word} className={i === at ? 'sg-dot sg-dot--on' : 'sg-dot'} />
          ))}
        </p>
        <CueSprite name="swipeLeft" className="sg-pick__cue" />
        <p className="sg-pad__hint">Swipe for another word</p>
      </div>
      <button
        className="big"
        disabled={picked}
        onClick={() => {
          setPicked(true);
          send({ pick: at });
          navigator.vibrate?.(8);
        }}
      >
        Draw this
      </button>
    </div>
  );
}

function Sketchpad({ view, send, now }: { view: PadView; send: Send; now: () => number }) {
  // The phone's own copy is what the drawer sees: no waiting for the server between finger and line.
  const [strokes, setStrokes] = useState<Stroke[]>(view.strokes);
  const [color, setColor] = useState(0);
  const drawing = useRef(false);
  const held = useRef<number | undefined>(undefined);
  const cleared = useRef(false);

  // Stop and wait: send what the server's copy lacks, then hold until it answers or the batch is given up as lost.
  const sync = useRef({ local: strokes, server: view.strokes, send, sentAt: 0 });
  useEffect(() => {
    sync.current = { ...sync.current, local: strokes, send };
  }, [strokes, send]);
  useEffect(() => {
    sync.current = { ...sync.current, server: view.strokes, sentAt: 0 };
  }, [view.strokes]);
  useEffect(() => {
    const id = window.setInterval(() => {
      const { local, server, send, sentAt } = sync.current;
      if (sentAt && Date.now() - sentAt < RESEND_MS) return;
      const ops = inkOps(server, local);
      if (!ops.length) return;
      ops.forEach(send);
      sync.current.sentAt = Date.now();
    }, SEND_EVERY_MS);
    return () => clearInterval(id);
  }, []);
  useEffect(() => () => clearTimeout(held.current), []);

  const used = pointCount(strokes);
  const inkLeft = 1 - Math.max(used / MAX_POINTS, strokes.length / MAX_STROKES);
  const dry = inkLeft <= 0;
  const swipe = useSwipe((step) => setColor((c) => wrap(c + step, COLORS.length)));

  const pointOf = (e: PointerEvent<HTMLElement>): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    const on = (v: number) => Math.max(0, Math.min(GRID, Math.round(v * GRID)));
    return [on((e.clientX - box.left) / box.width), on((e.clientY - box.top) / box.height)];
  };

  return (
    <div className="sg-pad">
      <p className="sg-pad__status sg-pad__status--go" data-testid="sg-draw-word">
        Draw <b>{view.word}</b> · {secondsLeft(view.deadline, now())}
      </p>
      <div
        className="sg-paper"
        data-testid="sg-paper"
        onPointerDown={(e) => {
          if (dry) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          const [x, y] = pointOf(e);
          setStrokes((all) => [...all, { c: color, p: encodePoint(x, y) }]);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const [x, y] = pointOf(e);
          setStrokes((all) => {
            const line = all.at(-1);
            if (!line || pointCount(all) >= MAX_POINTS) return all;
            const [lastX, lastY] = pointAt(line.p, line.p.length / 4 - 1)!;
            if (Math.hypot(x - lastX, y - lastY) < MIN_STEP) return all;
            return [...all.slice(0, -1), { c: line.c, p: line.p + encodePoint(x, y) }];
          });
        }}
        onPointerUp={() => (drawing.current = false)}
        onPointerCancel={() => (drawing.current = false)}
      >
        <Drawing strokes={strokes} />
      </div>
      <div className="sg-meter" role="img" aria-label={`${Math.round(inkLeft * 100)}% ink left`}>
        <span style={{ width: `${inkLeft * 100}%`, background: COLORS[color] }} />
      </div>
      <div className="sg-tray" {...swipe} data-testid="sg-tray" aria-label="Pen color: swipe to change">
        {COLORS.map((c, i) => (
          <span key={c} className={i === color ? 'sg-pen sg-pen--on' : 'sg-pen'} style={{ background: c }} />
        ))}
      </div>
      <p className="sg-pad__hint">
        {dry ? 'Out of ink! Hold Undo to start over.' : `Swipe the pens to change color · ${view.solved} of ${view.guessers} got it`}
      </p>
      <button
        className="quiet sg-undo"
        disabled={!strokes.length}
        onPointerDown={() => {
          cleared.current = false;
          held.current = window.setTimeout(() => {
            cleared.current = true;
            setStrokes([]);
            navigator.vibrate?.(30);
          }, HOLD_MS);
        }}
        onPointerUp={() => clearTimeout(held.current)}
        onPointerLeave={() => clearTimeout(held.current)}
        onPointerCancel={() => clearTimeout(held.current)}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          if (!cleared.current) setStrokes((all) => all.slice(0, -1));
        }}
      >
        Undo · hold to clear
      </button>
    </div>
  );
}

function GuessBox({ view, send, now }: { view: PadView; send: Send; now: () => number }) {
  const [text, setText] = useState('');
  // The guess on its way, shown until the server's verdict arrives.
  const [sent, setSent] = useState<string | null>(null);
  useEffect(() => setSent(null), [view]);

  const verdict = sent
    ? `Sent “${sent}”…`
    : view.last
      ? view.last.close
        ? `“${view.last.text}” is so close!`
        : `Not “${view.last.text}”. Keep going!`
      : 'Watch the TV and type what you see.';

  return (
    <div className="sg-pad">
      <p className="sg-pad__status">
        {view.drawerName} is drawing · {secondsLeft(view.deadline, now())}
      </p>
      <p className="sg-pad__word">
        <Word mask={view.mask} />
      </p>
      <form
        className="sg-guess"
        onSubmit={(e) => {
          e.preventDefault();
          const guess = text.trim();
          if (!guess) return;
          send({ guess, turn: view.turn });
          setSent(guess);
          setText('');
          navigator.vibrate?.(8);
        }}
      >
        <input
          className="field"
          aria-label="Your guess"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={40}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="send"
          placeholder="Type your guess"
        />
        <button className="big" disabled={!text.trim()}>
          Guess
        </button>
      </form>
      <p className={view.last?.close && !sent ? 'sg-pad__hint sg-pad__hint--close' : 'sg-pad__hint'} data-testid="sg-verdict">
        {verdict}
      </p>
    </div>
  );
}

export const sketchAndGuessUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const byId = new Map(players.map((p) => [p.id, p]));
    const drawer = byId.get(view.drawer);
    const left = secondsLeft(view.deadline, now());

    // Confetti goes off over a guesser the moment their guess is right.
    const bursts = useEffects<string>();
    const solvers = view.phase === 'choose' ? [] : Object.keys(view.gained).filter((id) => id !== view.drawer);
    const seen = useRef<string[]>(solvers);
    useEffect(() => {
      for (const id of solvers) if (!seen.current.includes(id)) bursts.start('confetti', id);
      seen.current = solvers;
    }, [solvers.join()]);

    return (
      <div className="sg">
        <div className="sg__scenery" aria-hidden="true">
          <i className="sg__fixture sg__fixture--cloud" />
          <i className="sg__fixture sg__fixture--cloud" />
          {SCENERY.map(([name, left]) => (
            <i key={left} className={`sg__fixture sg__fixture--${name}`} style={{ left: `${left}%` }} />
          ))}
          <i className="sg__ground" />
        </div>
        <div className="sg__board">
          <div className="sg__paper">
            <Drawing strokes={view.strokes} />
            {view.phase === 'choose' && <p className="sg__blank">?</p>}
          </div>
        </div>
        <div className="sg__side">
          <header className="sg__head">
            <p className="sg__turn">
              <PropSprite name="flag" play className="sg__flag" />
              Turn {view.turn} of {view.turn + view.turnsLeft}
            </p>
            {view.phase !== 'reveal' && (
              <p className={left <= 10 && view.phase === 'draw' ? 'sg__clock sg__clock--late' : 'sg__clock'}>{left}</p>
            )}
          </header>
          <p className="sg__status" data-testid="sg-status">
            {view.phase === 'reveal' ? (
              'The word was'
            ) : (
              <>
                <b style={{ color: drawer?.color }}>{view.drawerName}</b>
                {view.phase === 'choose' ? ' is picking a word' : ' is drawing'}
              </>
            )}
          </p>
          <p className={view.phase === 'reveal' ? 'sg__word sg__word--shown' : 'sg__word'} data-testid="sg-word">
            {view.phase === 'choose' ? 'Guessers, get your thumbs ready!' : <Word mask={view.mask} />}
          </p>
          <ol className="sg__feed">
            {view.feed.map((item) => {
              const by = byId.get(item.by);
              return (
                <li key={item.n} className={`sg__guess sg__guess--${item.kind}`}>
                  {by && <AvatarSprite className="sg__speaker" avatar={by.avatar} action={item.kind === 'solved' ? 'cheer' : 'idle'} frame={1} />}
                  <span className="sg__bubble">
                    <b style={{ color: by?.color }}>{by?.name}</b>
                    {item.kind === 'solved' ? ' got it!' : item.kind === 'close' ? ' is so close!' : `: ${item.text}`}
                  </span>
                </li>
              );
            })}
          </ol>
          <ul className="sg__cast">
            {players
              .filter((p) => p.id in view.scores)
              .map((p) => {
                const drawing = p.id === view.drawer;
                const scored = (view.gained[p.id] ?? 0) > 0;
                const role = drawing ? ' sg__actor--drawer' : scored ? ' sg__actor--solved' : '';
                const action: Action =
                  view.phase === 'reveal' ? (scored ? 'win' : 'lose')
                  : drawing ? (view.phase === 'choose' ? 'look' : 'ready')
                  : scored ? 'cheer' : 'idle';
                return (
                  <li key={p.id} className={`sg__actor${role}`} data-testid="sg-actor" data-action={action}>
                    {view.gained[p.id] !== undefined && <i className="sg__gain">+{view.gained[p.id]}</i>}
                    {scored && !drawing && <PropSprite name="heart" play className="sg__heart" />}
                    {bursts.live
                      .filter((burst) => burst.at === p.id)
                      .map(({ id, name }) => (
                        <EffectSprite key={id} name={name} className="sg__burst" onDone={() => bursts.end(id)} />
                      ))}
                    <AvatarSprite className="sg__body" avatar={p.avatar} action={action} play label={p.name} />
                    <span className="sg__name" style={{ color: p.color }}>
                      {p.name}
                    </span>
                    <b className="sg__points">{view.scores[p.id]}</b>
                  </li>
                );
              })}
          </ul>
        </div>
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker(250);

    // Confetti goes off once, the moment this player's guess is right, also when that guess ends the turn.
    const solved = !view.drawing && view.phase !== 'choose' && view.gained !== null;
    const [burst, setBurst] = useState(false);
    const was = useRef(solved);
    useEffect(() => {
      if (solved && !was.current) setBurst(true);
      was.current = solved;
    }, [solved]);
    const confetti = burst && <EffectSprite key="burst" name="confetti" className="sg-pad__burst" onDone={() => setBurst(false)} />;

    if (view.phase === 'reveal') {
      return (
        <div className="sg-pad sg-pad--center">
          {confetti}
          <p className="sg-pad__status">The word was</p>
          <p className="sg-pad__big">{view.word}</p>
          <p className="sg-pad__gain">{view.gained ? `+${view.gained}` : view.drawing ? 'Nobody got it' : 'Missed it'}</p>
          <p className="sg-pad__hint">Your score: {view.score}</p>
        </div>
      );
    }
    if (view.drawing) {
      return view.phase === 'choose' ? (
        <WordPicker key={view.turn} view={view} send={send} now={now} />
      ) : (
        <Sketchpad key={view.turn} view={view} send={send} now={now} />
      );
    }
    if (view.phase === 'choose') {
      return (
        <div className="sg-pad sg-pad--center">
          <p className="sg-pad__status">{view.drawerName} is picking a word</p>
          <p className="sg-pad__hint">Watch the TV. You guess on this phone.</p>
        </div>
      );
    }
    if (view.gained !== null) {
      return (
        <div className="sg-pad sg-pad--center">
          {confetti}
          <PropSprite name="heart" play className="sg-pad__heart" />
          <p className="sg-pad__status sg-pad__status--go">You got it!</p>
          <p className="sg-pad__big">{view.word}</p>
          <p className="sg-pad__gain">+{view.gained}</p>
          <p className="sg-pad__hint">
            {view.solved} of {view.guessers} got it · {secondsLeft(view.deadline, now())}
          </p>
        </div>
      );
    }
    return <GuessBox key={view.turn} view={view} send={send} now={now} />;
  },
};
