import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ControlInput, SwipeDir } from '@tapup/engine';
import type { GameUi, SceneProps } from '@tapup/engine/game-sdk';
import type { Action, Avatar } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { CueSprite, EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { DRAW, STARS_TO_WIN, TOYS, aimNote, aimScene, turnAim, type AimAhead, type ToyHand, type toyboxTussle } from './logic';
import { MAPS } from './maps';
import { Unit, type UnitClip } from './unit';
import './toybox-tussle.css';

type TvView = ReturnType<typeof toyboxTussle.tvView>;

/** The card that draws toys instead of dropping one. */
const BAG = 'bag';

const MAT_W = 100;
const MAT_H = 64;
/** The avatar colour of each toy box (Cherry, Sky, Lilac, Honey), for the kit props that carry one. */
const SIDE_COLORS = [7, 3, 5, 4] as const;
/** A gem nobody has won yet; the stylesheet takes its colour away. */
const OPEN_COLOR = 4;
const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

/**
 * A toy on the mat, on its side's pad. It hops onto an empty spot; onto a weaker toy it lands a punch (the sneaky
 * Chick a slash) and the toy underneath is knocked away. `flip` turns it to face left. `mood` is how it takes the end of the game.
 */
function Toy({ toy, side, flip, covered, mood }: { toy: number; side: number; flip: boolean; covered?: number; mood?: UnitClip }) {
  const [clip, setClip] = useState<UnitClip>(covered === undefined ? 'jump' : 'punch');
  const [knocked, setKnocked] = useState(covered !== undefined);
  return (
    <span className={`tt-toy tt-toy--${side}${flip ? ' tt-toy--flip' : ''}`} data-toy={toy}>
      {knocked && <Unit className="tt-toy__unit tt-toy__unit--out" toy={covered!} clip="hit" play onEnd={() => setKnocked(false)} />}
      <Unit className="tt-toy__unit" toy={toy} clip={mood ?? clip} play label onEnd={() => setClip('idle')} />
      <EffectSprite className="tt-toy__fx" name={covered === undefined ? 'landing' : toy === 1 ? 'slash' : 'impact'} />
      <b className="tt-toy__rank">{toy}</b>
    </span>
  );
}

/** How long the mover takes to walk to the next spot; the stylesheet's transition is as long. */
const WALK_MS = 250;

/** The player on the mat, feet just behind their spot. They walk to the next one facing the way they go, and cheer once they have won. */
function Walker({ avatar, name, node, at, on, cheer, children }: { avatar: Avatar; name: string; node: number; at: readonly [number, number]; on: 'box' | 'toy' | null; cheer: boolean; children?: ReactNode }) {
  const [x, y] = at;
  const from = useRef(at);
  const [walk, setWalk] = useState<Action | null>(null);
  useEffect(() => {
    const [fromX, fromY] = from.current;
    from.current = [x, y];
    if (fromX === x && fromY === y) return;
    const across = Math.abs(x - fromX) >= Math.abs(y - fromY);
    setWalk(across ? (x > fromX ? 'walkRight' : 'walkLeft') : y > fromY ? 'walkFront' : 'walkBack');
    const arrived = setTimeout(() => setWalk(null), WALK_MS);
    return () => clearTimeout(arrived);
  }, [x, y]);
  const action = cheer ? 'win' : (walk ?? 'idle');
  return (
    <div
      className={`tt__walker${on ? ` tt__walker--${on}` : ''}${x > MAT_W / 2 ? ' tt__walker--right' : ''}`}
      style={{ left: `${x}%`, top: `${(y / MAT_H) * 100}%` }}
      data-testid="tt-walker"
      data-node={node}
      data-action={action}
    >
      <AvatarSprite avatar={avatar} label={name} action={action} play />
      {children}
    </div>
  );
}

const cardName = (card: number | typeof BAG, copies: number) =>
  card === BAG ? 'The toy bag' : `${TOYS[card - 1]!.name}, strength ${card}${copies > 1 ? `, ${copies} in hand` : ''}`;

/** What a tap does now, for screen readers. */
function aimText({ held, side, spot }: ToyHand): string {
  if (held === BAG) return `Tap to draw ${DRAW} toys.`;
  if (!spot) return 'Nowhere to drop it.';
  const { at, of, box, top } = spot;
  const where = box ? "a rival's toy box" : top ? `${top.side === side ? 'your' : "a rival's"} ${TOYS[top.toy - 1]!.name}` : 'an empty spot';
  return `Aimed at ${where}, spot ${at} of ${of}.`;
}

function Card({ card, copies, node, stuck, play }: { card: number | typeof BAG; copies: number; node?: number | null; stuck?: boolean; play?: boolean }) {
  return (
    <div
      className={`tt-pad__card${card === BAG ? ' tt-pad__card--bag' : ''}${stuck ? ' tt-pad__card--stuck' : ''}`}
      data-testid="tt-pad-card"
      data-card={card}
      data-node={node ?? undefined}
      aria-hidden
    >
      {card === BAG ? (
        <b className="tt-pad__plus">+{DRAW}</b>
      ) : (
        <>
          <Unit toy={card} clip="idle" play={play} />
          <b className="tt-pad__rank">{card}</b>
          {copies > 1 && <i className="tt-pad__copies">×{copies}</i>}
        </>
      )}
    </div>
  );
}

function ending(view: TvView, nameOf: (side: number) => string): string {
  if (view.winner === null) return 'A draw!';
  const name = nameOf(view.winner);
  if (view.ending === 'box') return `${name} stormed ${nameOf(MAPS[view.sides.length]!.homes.indexOf(view.last!.node!))}'s toy box!`;
  if (view.ending === 'stars') return `${name} grabbed ${STARS_TO_WIN} gems!`;
  if (view.ending === 'left') return `${name} wins: everyone else went home`;
  return `No moves left: ${name} wins on gems`;
}

/**
 * Who stands on the mat, where, and what they hold up. The player choosing a spot stands behind it, or at their own
 * toy box while they point at the bag or at a toy with nowhere to go. Whoever wins by a move ends the game on the
 * spot that won it: with the gems they took, or on the toy box they stormed, still holding the toy that got there.
 */
export function standing(view: TvView): { by: string; node: number; held: number | typeof BAG | null } | null {
  if (view.phase === 'play') return view.turn === null ? null : { by: view.turn, node: view.cursor ?? MAPS[view.sides.length]!.homes[view.turnSide]!, held: view.held };
  const { ending, last } = view;
  if ((ending !== 'box' && ending !== 'stars') || last?.node === undefined) return null;
  return { by: last.by, node: last.node, held: ending === 'box' ? last.toy! : null };
}

export const toyboxTussleUi: GameUi<TvView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const byId = new Map(players.map((p) => [p.id, p]));
    const { nodes, homes, patches } = MAPS[view.sides.length]!;
    const at = (node: number): CSSProperties => ({ left: `${nodes[node]![0]}%`, top: `${(nodes[node]![1] / MAT_H) * 100}%` });
    /** Whether a side plays from the right half of the mat, facing left. */
    const onRight = (side: number) => nodes[homes[side]!]![0] > MAT_W / 2;
    const nameOf = (side: number) => byId.get(view.sides[side] ?? '')?.name ?? 'Someone';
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

    const stand = standing(view);
    const walker = byId.get(stand?.by ?? '');
    const aimed = view.cursor;
    const walkerNode = stand?.node ?? homes[view.turnSide]!;
    const held = stand?.held ?? null;

    return (
      <div className={`tt tt--turn${view.turnSide}${onRight(view.turnSide) ? ' tt--flip' : ''}`} data-phase={view.phase} data-map={view.sides.length}>
        <header className="tt__top">
          <div className="tt__middle">
            <h1 className="tt__title">Toybox Tussle</h1>
            <p className="tt__news" data-testid="tt-news">
              {view.phase === 'done' ? ending(view, nameOf) : news}
              {view.phase === 'play' && view.last?.stars ? (
                <b className="tt__won">
                  +{view.last.stars}
                  <PropSprite name="gem" color={SIDE_COLORS[view.sides.indexOf(view.last.by)]} />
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
        {[false, true].map((right) => (
          <div key={String(right)} className={`tt__column tt__column--${right ? 'right' : 'left'}`}>
            {view.sides
              .map((id, side) => ({ id, side, y: nodes[homes[side]!]![1] }))
              .filter(({ side }) => onRight(side) === right)
              .sort((a, b) => a.y - b.y)
              .map(({ id, side }) => {
                // The panel of a player who left keeps its place, so the others stay beside their toy boxes.
                if (id === null) return <section key={side} className="tt__side tt__side--gone" />;
                const player = byId.get(id);
                const turn = id === view.turn;
                const action = view.phase === 'done' ? (view.winner === null ? 'idle' : view.winner === side ? 'win' : 'lose') : turn ? 'ready' : 'idle';
                return (
                  <section key={side} className={`tt__side tt__side--${side}${turn ? ' tt__side--turn' : ''}`}>
                    <p className="tt__stars" data-testid={`tt-stars-${side}`}>
                      <PropSprite className="tt__gem" name="gem" color={SIDE_COLORS[side]} play={turn} />
                      <b>{view.stars[side]}</b>
                      <small>/ {STARS_TO_WIN}</small>
                    </p>
                    <p className={`tt__mate${turn ? ' tt__mate--turn' : ''}`} style={{ '--player': player?.color } as CSSProperties} data-testid="tt-mate" data-action={action}>
                      {player && <AvatarSprite className="tt__mate-avatar" avatar={player.avatar} label={player.name} action={action} play={action !== 'idle'} />}
                      <span className="tt__mate-name">{player?.name}</span>
                      <i>{view.hands[id] ?? 0}</i>
                    </p>
                  </section>
                );
              })}
          </div>
        ))}

        <div className="tt__mat">
          <svg className="tt__lines" viewBox={`0 0 ${MAT_W} ${MAT_H}`} preserveAspectRatio="none" aria-hidden>
            {patches.map((patch, i) => (
              <polygon
                key={i}
                className={`tt__patch${view.patches[i] === null ? '' : ` tt__patch--${view.patches[i]}`}`}
                points={patch.corners.map((n) => nodes[n]!.join(',')).join(' ')}
              />
            ))}
          </svg>
          <div className="tt__paths" />
          {patches.map((patch, i) => {
            const [x, y] = patch.middle;
            const owner = view.patches[i] ?? null;
            // Nobody can win the gems beside the toy box of a player who left.
            if (owner === null && patch.corners.some((n) => view.sides[homes.indexOf(n)] === null)) return null;
            return (
              <span key={i} role="img" aria-label={`${patch.stars} ${patch.stars === 1 ? 'gem' : 'gems'}`} className={`tt__prize tt__prize--${patch.stars}${y > MAT_H / 2 ? ' tt__prize--up' : ''}${owner === null ? ' tt__prize--open' : ' tt__prize--won'}`} style={{ left: `${x}%`, top: `${(y / MAT_H) * 100}%` }}>
                {Array.from({ length: patch.stars }, (_, gem) => (
                  <PropSprite key={gem} name="gem" color={owner === null ? OPEN_COLOR : SIDE_COLORS[owner]} />
                ))}
                {owner !== null && <EffectSprite className="tt__prize-fx" name="burst" />}
              </span>
            );
          })}
          {nodes.map((_, n) => {
            const home = homes.indexOf(n);
            const top = view.spots[n];
            const fresh = view.last?.node === n;
            return (
              <div
                key={n}
                className={`tt__node${home >= 0 ? ` tt__node--box tt__node--box${home}${view.sides[home] === null ? ' tt__node--shut' : ''}` : ''}${aimed === n ? ' tt__node--cursor' : view.open.includes(n) ? ' tt__node--open' : ''}${fresh ? ' tt__node--fresh' : ''}`}
                style={at(n)}
                data-testid={aimed === n ? 'tt-cursor' : undefined}
                data-node={n}
              >
                {home >= 0 && view.sides[home] !== null && <PropSprite className="tt__chest" name="chest" label={`${nameOf(home)}'s toys`} />}
                {top && (
                  <Toy
                    key={`${top.side}-${top.toy}`}
                    toy={top.toy}
                    side={top.side}
                    flip={onRight(top.side)}
                    covered={fresh && view.last?.kind === 'cover' ? view.last.covered : undefined}
                    mood={view.winner === null ? undefined : view.winner === top.side ? 'win' : 'lose'}
                  />
                )}
              </div>
            );
          })}
          {walker && (
            <Walker
              key={walker.id}
              avatar={walker.avatar}
              name={walker.name}
              node={walkerNode}
              at={nodes[walkerNode]!}
              on={homes.includes(walkerNode) ? 'box' : view.spots[walkerNode] ? 'toy' : null}
              cheer={view.phase === 'done'}
            >
              {held !== null && (
                <span
                  key={held}
                  className={`tt__held${view.phase === 'play' && held !== BAG && aimed === null ? ' tt__held--stuck' : ''}`}
                  data-testid="tt-held"
                  data-toy={held}
                >
                  {held === BAG ? (
                    <b className="tt__held-bag">+{DRAW}</b>
                  ) : (
                    <>
                      <Unit toy={held} label />
                      <b className="tt-toy__rank">{held}</b>
                    </>
                  )}
                </span>
              )}
            </Walker>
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

  Scene({ scene }: SceneProps<ToyHand>) {
    const { side, cards, held } = scene;
    if (held === null) {
      return (
        <div className={`tt-pad tt-pad--${side} tt-pad--wait`} role="img" aria-label={`Your toys: ${cards.map(({ card, copies }) => cardName(card, copies)).join('; ') || 'none'}`}>
          {cards.map((card) => <Card key={card.card} {...card} />)}
        </div>
      );
    }
    const at = cards.findIndex(({ card }) => card === held);
    return (
      <div className={`tt-pad tt-pad--${side}`}>
        <Card key={held} {...cards[at]!} node={scene.node} stuck={held !== BAG && scene.node === null} play />
        <ol className="tt-pad__dots" aria-hidden>
          {cards.map(({ card }) => (
            <li key={card} className={card === held ? 'tt-pad__dot tt-pad__dot--on' : 'tt-pad__dot'} data-testid="tt-pad-dot" data-card={card} />
          ))}
        </ol>
        <p className="tt-pad__say" role="status">{`${cardName(held, cards[at]!.copies)}, card ${at + 1} of ${cards.length}. ${aimText(scene)}`}</p>
      </div>
    );
  },

  ahead(view, control, value) {
    if (!view.ahead) return view;
    // The card is dropped: it no longer turns.
    if (control !== 'aim') return { ...view, ahead: undefined };
    const { choices, aim } = view.ahead as AimAhead;
    const next = { choices, aim: turnAim({ choices, aim }, value as SwipeDir) };
    return { ...view, note: aimNote(next.aim), scene: { ...(view.scene as ToyHand), ...aimScene(next) }, ahead: next };
  },
};
