import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface, type SwipeDir } from '@tapup/engine/client/gestures';
import { CueSprite, EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { DRAW, HOME, NODES, PATCHES, STARS_TO_WIN, TOYS, type Team, type toyboxTussle } from './logic';
import { Unit, type UnitClip } from './unit';
import './toybox-tussle.css';

type TvView = ReturnType<typeof toyboxTussle.tvView>;
type PadView = ReturnType<typeof toyboxTussle.padView>;
type Input = { place: { toy: number; node: number } } | { draw: true } | { cursor: 'bag' | { toy: number; node: number | null } };

/** The card that draws toys instead of dropping one. */
const BAG = 'bag';
const DOUBLE_TAP_MS = 500;

const MAT_W = 100;
const MAT_H = 64;
const TEAM_NAMES = ['Red Box', 'Blue Box'] as const;
/** Each team's avatar colour (Cherry, Sky), for the kit props that carry one. */
const TEAM_COLORS = [7, 3] as const;
/** The colour of a gem nobody has won yet (Honey). */
const OPEN_COLOR = 4;
const at = (node: number): CSSProperties => ({ left: `${NODES[node]![0]}%`, top: `${(NODES[node]![1] / MAT_H) * 100}%` });
const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/**
 * A toy on the mat, on its team's pad. It hops onto an empty spot; onto a weaker toy it lands a punch (the sneaky
 * Chick a slash) and the toy underneath is knocked away. `mood` is how it takes the end of the game.
 */
function Toy({ toy, team, covered, mood }: { toy: number; team: Team; covered?: number; mood?: UnitClip }) {
  const [clip, setClip] = useState<UnitClip>(covered === undefined ? 'jump' : 'punch');
  const [knocked, setKnocked] = useState(covered !== undefined);
  return (
    <span className={`tt-toy tt-toy--${team}`} data-toy={toy}>
      {knocked && <Unit className="tt-toy__unit tt-toy__unit--out" toy={covered!} clip="hit" play onEnd={() => setKnocked(false)} />}
      <Unit className="tt-toy__unit" toy={toy} clip={mood ?? clip} play label onEnd={() => setClip('idle')} />
      <EffectSprite className="tt-toy__fx" name={covered === undefined ? 'landing' : toy === 1 ? 'slash' : 'impact'} />
      <b className="tt-toy__rank">{toy}</b>
    </span>
  );
}

/** A spot in words, for screen readers. */
function spotName(view: PadView, node: number): string {
  if (HOME.includes(node)) return 'the other toy box';
  const top = view.spots[node];
  if (!top) return 'an empty spot';
  return `${top.team === view.team ? 'your' : 'their'} ${TOYS[top.toy - 1]!.name}`;
}

function ending(view: TvView): string {
  if (view.winner === null) return 'A draw!';
  const name = TEAM_NAMES[view.winner];
  if (view.ending === 'box') return `${name} stormed the toy box!`;
  if (view.ending === 'stars') return `${name} grabbed ${STARS_TO_WIN} gems!`;
  if (view.ending === 'left') return `${name} wins: the other side went home`;
  return `No moves left: ${name} wins on gems`;
}

export const toyboxTussleUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const byId = new Map(players.map((p) => [p.id, p]));
    const seconds = secondsLeft(view.deadline, now());
    const mover = view.last ? byId.get(view.last.by) : undefined;
    const aToy = (toy?: number) => {
      const name = toy ? TOYS[toy - 1]!.name : 'toy';
      return `${/^[AEIOU]/.test(name) ? 'an' : 'a'} ${name}`;
    };
    const toyName = (toy?: number) => (toy ? TOYS[toy - 1]!.name : 'toy');
    const news = !view.last
      ? 'A bigger number squashes a smaller one.'
      : view.last.kind === 'draw'
        ? `${mover?.name ?? 'Someone'} drew toys`
        : view.last.kind === 'pass'
          ? `${mover?.name ?? 'Someone'} ran out of time`
          : view.last.kind === 'cover'
            ? `${mover?.name ?? 'Someone'}'s ${toyName(view.last.toy)} squashed ${aToy(view.last.covered)}`
            : `${mover?.name ?? 'Someone'} placed ${aToy(view.last.toy)}`;

    // The player choosing a spot stands behind it; whoever storms a toy box ends the game standing on it.
    const stormed = view.phase === 'done' && view.ending === 'box' && view.last?.node !== undefined;
    const walker = byId.get(stormed ? view.last!.by : (view.turn ?? ''));
    // Null while the player points at the bag, which leaves them standing at their own toy box.
    const aimed = view.cursor;
    const walkerNode = stormed ? view.last!.node! : (aimed ?? HOME[view.turnTeam]);

    return (
      <div className={`tt tt--turn${view.turnTeam}`} data-phase={view.phase}>
        <header className="tt__top">
          <div className="tt__middle">
            <h1 className="tt__title">Toybox Tussle</h1>
            <p className="tt__news" data-testid="tt-news">
              {view.phase === 'done' ? ending(view) : news}
              {view.phase === 'play' && view.last?.stars ? (
                <b className="tt__won">
                  +{view.last.stars}
                  <PropSprite name="gem" color={TEAM_COLORS[view.teams[0].includes(view.last.by) ? 0 : 1]} />
                </b>
              ) : null}
            </p>
            {view.phase === 'play' && (
              <p className={`tt__clock${seconds <= 5 ? ' tt__clock--low' : ''}`} data-testid="tt-clock">
                {seconds}
              </p>
            )}
          </div>
        </header>
        {([0, 1] as const).map((team) => (
          <section key={team} className={`tt__team tt__team--${team}${view.phase === 'play' && view.turnTeam === team ? ' tt__team--turn' : ''}`}>
            <h2 className="tt__team-name">{TEAM_NAMES[team]}</h2>
            <p className="tt__stars" data-testid={`tt-stars-${team}`}>
              <PropSprite className="tt__gem" name="gem" color={TEAM_COLORS[team]} play={view.phase === 'play' && view.turnTeam === team} />
              <b>{view.stars[team]}</b>
              <small>/ {STARS_TO_WIN}</small>
            </p>
            <ul className="tt__crew">
              {view.teams[team].map((id) => {
                const player = byId.get(id);
                const action = view.phase === 'done' ? (view.winner === null ? 'idle' : view.winner === team ? 'win' : 'lose') : id === view.turn ? 'ready' : 'idle';
                return (
                  <li
                    key={id}
                    className={id === view.turn ? 'tt__mate tt__mate--turn' : 'tt__mate'}
                    style={{ '--player': player?.color } as CSSProperties}
                    data-testid="tt-mate"
                    data-action={action}
                  >
                    {player && <AvatarSprite className="tt__mate-avatar" avatar={player.avatar} label={player.name} action={action} play={action !== 'idle'} />}
                    <span className="tt__mate-name">{player?.name}</span>
                    <i>{view.hands[id] ?? 0}</i>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        <div className="tt__mat">
          <svg className="tt__lines" viewBox={`0 0 ${MAT_W} ${MAT_H}`} preserveAspectRatio="none" aria-hidden>
            {PATCHES.map((patch, i) => (
              <polygon
                key={i}
                className={`tt__patch${view.patches[i] === null ? '' : ` tt__patch--${view.patches[i]}`}`}
                points={patch.corners.map((n) => NODES[n]!.join(',')).join(' ')}
              />
            ))}
          </svg>
          <div className="tt__paths" />
          {PATCHES.map((patch, i) => {
            const x = patch.corners.reduce((sum, n) => sum + NODES[n]![0], 0) / patch.corners.length;
            const y = patch.corners.reduce((sum, n) => sum + NODES[n]![1], 0) / patch.corners.length;
            const owner = view.patches[i] ?? null;
            return (
              <span key={i} role="img" aria-label={`${patch.stars} ${patch.stars === 1 ? 'gem' : 'gems'}`} className={`tt__prize tt__prize--${patch.stars}${y > MAT_H / 2 ? ' tt__prize--up' : ''}${owner === null ? '' : ' tt__prize--won'}`} style={{ left: `${x}%`, top: `${(y / MAT_H) * 100}%` }}>
                {Array.from({ length: patch.stars }, (_, gem) => (
                  <PropSprite key={gem} name="gem" color={owner === null ? OPEN_COLOR : TEAM_COLORS[owner]} />
                ))}
                {owner !== null && <EffectSprite className="tt__prize-fx" name="burst" />}
              </span>
            );
          })}
          {NODES.map((_, n) => {
            const home = HOME.indexOf(n);
            const top = view.spots[n];
            const fresh = view.last?.node === n;
            return (
              <div
                key={n}
                className={`tt__node${home >= 0 ? ` tt__node--box tt__node--box${home}` : ''}${aimed === n ? ' tt__node--cursor' : view.open.includes(n) ? ' tt__node--open' : ''}${fresh ? ' tt__node--fresh' : ''}`}
                style={at(n)}
                data-testid={aimed === n ? 'tt-cursor' : undefined}
                data-node={n}
              >
                {home >= 0 && <PropSprite className="tt__chest" name="chest" label={`${TEAM_NAMES[home as Team]}'s toys`} />}
                {top && (
                  <Toy
                    key={`${top.team}-${top.toy}`}
                    toy={top.toy}
                    team={top.team}
                    covered={fresh && view.last?.kind === 'cover' ? view.last.covered : undefined}
                    mood={view.winner === null ? undefined : view.winner === top.team ? 'win' : 'lose'}
                  />
                )}
              </div>
            );
          })}
          {walker && (
            <div
              key={walker.id}
              className={`tt__walker${HOME.includes(walkerNode) ? ' tt__walker--box' : view.spots[walkerNode] ? ' tt__walker--toy' : ''}`}
              style={at(walkerNode)}
              data-testid="tt-walker"
              data-node={walkerNode}
            >
              <AvatarSprite avatar={walker.avatar} label={walker.name} action={view.phase === 'done' ? 'win' : 'idle'} play />
              {view.held !== null && (
                <span
                  key={view.held}
                  className={`tt__held${view.held !== 'bag' && view.cursor === null ? ' tt__held--stuck' : ''}`}
                  data-testid="tt-held"
                  data-toy={view.held}
                >
                  {view.held === 'bag' ? (
                    <b className="tt__held-bag">+{DRAW}</b>
                  ) : (
                    <>
                      <Unit toy={view.held} label />
                      <b className="tt-toy__rank">{view.held}</b>
                    </>
                  )}
                </span>
              )}
            </div>
          )}
        </div>

        {view.phase === 'play' && (
          <p className="tt__how" data-testid="tt-how">
            <span><CueSprite name="swipeRight" /> pick a toy</span>
            <span><CueSprite name="swipeUp" /> pick a spot</span>
            <span><CueSprite name="tap" /> drop it</span>
            <span><kbd>+{DRAW}</kbd> draw toys</span>
          </p>
        )}
        <footer className="tt__legend">
          {TOYS.map((toy, i) => (
            <span key={toy.id} className="tt__legend-toy">
              <Unit toy={i + 1} />
              <b>{i + 1}</b> {toy.name}
              {toy.power && <small>{toy.power}</small>}
            </span>
          ))}
        </footer>
      </div>
    );
  },

  Pad({ view, send }) {
    // What the phone holds: one of the toys in hand, or the bag to draw from.
    const [pick, setPick] = useState<number | typeof BAG | null>(null);
    const [aim, setAim] = useState<number | null>(null);
    // Set between the tap and the server's answer, so a slow link cannot drop the same toy twice.
    const [sent, setSent] = useState(false);
    useEffect(() => setSent(false), [view]);

    const team = view.team ?? 0;
    const live = view.myTurn && view.phase === 'play' && !sent;
    const spotsOf = (toy: number) => view.targets[view.hand.indexOf(toy)] ?? [];
    const usable = (item: number | typeof BAG) => (item === BAG ? view.canDraw : spotsOf(item).length > 0);
    // Copies of a toy share a card, and the bag is the last card whenever it can be drawn from.
    const cards: Array<number | typeof BAG> = [...new Set(view.hand), ...(view.canDraw || view.hand.length === 0 ? [BAG] as const : [])];
    // Until the player picks, the card is one that can be played, so a tap with no swipe always does something.
    const held = pick !== null && cards.includes(pick) ? pick : (cards.find(usable) ?? cards[0]!);
    useEffect(() => {
      if (!view.myTurn) return;
      navigator.vibrate?.([30, 50, 30]);
      if (!usable(held)) setPick(null);
      // The hand changes with every move, so a Tabby's second go opens like a turn does.
    }, [view.myTurn, view.hand.length]);

    // Spots run top to bottom the way the TV shows them, and the aim opens on the one closest to the other toy box.
    const spots = held === BAG ? [] : [...spotsOf(held)].sort((a, b) => NODES[a]![1] - NODES[b]![1] || NODES[a]![0] - NODES[b]![0]);
    const goal = NODES[HOME[team === 0 ? 1 : 0]]!;
    const reach = (n: number) => Math.hypot(NODES[n]![0] - goal[0], NODES[n]![1] - goal[1]);
    const node = aim !== null && spots.includes(aim) ? aim : (spots.reduce<number | null>((best, n) => (best === null || reach(n) < reach(best) ? n : best), null));

    useEffect(() => {
      if (live) send({ cursor: held === BAG ? BAG : { toy: held, node } });
    }, [live, held, node]);

    const swipe = (dir: SwipeDir) => {
      if (dir === 'left' || dir === 'right') {
        if (cards.length < 2) return;
        setPick(cards[(cards.indexOf(held) + (dir === 'right' ? 1 : cards.length - 1)) % cards.length]!);
      } else {
        if (node === null || spots.length < 2) return;
        setAim(spots[(spots.indexOf(node) + (dir === 'down' ? 1 : spots.length - 1)) % spots.length]!);
      }
      navigator.vibrate?.(5);
    };
    // A Tabby keeps the turn, and a hurried second tap is not a second move.
    const acted = useRef(0);
    const act = () => {
      if (!live || Date.now() - acted.current < DOUBLE_TAP_MS) return;
      if (!usable(held)) {
        navigator.vibrate?.([20, 40, 20]);
        return;
      }
      setSent(true);
      acted.current = Date.now();
      send(held === BAG ? { draw: true } : { place: { toy: held, node: node! } });
      navigator.vibrate?.(10);
    };

    if (view.team === null) return <p className="tt-pad__late">You join the next game. Watch the TV.</p>;

    const copies = held === BAG ? 0 : view.hand.filter((toy) => toy === held).length;
    const what = held === BAG ? 'The toy bag' : `${TOYS[held - 1]!.name}, strength ${held}${copies > 1 ? `, ${copies} in hand` : ''}`;
    const does = !view.myTurn
      ? 'Wait for your turn.'
      : held === BAG
        ? view.canDraw
          ? `Tap to draw ${DRAW} toys.`
          : 'Nothing to draw.'
        : node === null
          ? 'Nowhere to drop it.'
          : `Aimed at ${spotName(view, node)}, spot ${spots.indexOf(node) + 1} of ${spots.length}. Swipe up or down to pick a spot, tap to drop it.`;

    return (
      <GestureSurface
        className={`tt-pad tt-pad--${team}`}
        data-state={live ? 'turn' : 'wait'}
        aria-label={`${what}, card ${cards.indexOf(held) + 1} of ${cards.length}. ${does} Swipe left or right to pick a card.`}
        onSwipe={swipe}
        onTap={act}
      >
        <div
          key={held}
          className={`tt-pad__card${held === BAG ? ' tt-pad__card--bag' : ''}${view.myTurn && !usable(held) ? ' tt-pad__card--stuck' : ''}`}
          data-testid="tt-pad-card"
          data-card={held}
          data-node={held === BAG ? undefined : (node ?? undefined)}
          aria-hidden
        >
          {held === BAG ? (
            <b className="tt-pad__plus">+{DRAW}</b>
          ) : (
            <>
              <Unit toy={held} clip="idle" play={live} />
              <b className="tt-pad__rank">{held}</b>
              {copies > 1 && <i className="tt-pad__copies">×{copies}</i>}
            </>
          )}
        </div>
        <ol className="tt-pad__dots" aria-hidden>
          {cards.map((card) => (
            <li key={card} className={card === held ? 'tt-pad__dot tt-pad__dot--on' : 'tt-pad__dot'} data-testid="tt-pad-dot" data-card={card} />
          ))}
        </ol>
      </GestureSurface>
    );
  },
};
