import { useState, type CSSProperties } from 'react';
import type { ControlInput, SwipeDir } from '@tapup/engine';
import type { GameUi, SceneProps } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { CueSprite, EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { DRAW, HOME, NODES, PATCHES, STARS_TO_WIN, TOYS, aimNote, aimScene, turnAim, type AimAhead, type Team, type ToyHand, type toyboxTussle } from './logic';
import { Unit, type UnitClip } from './unit';
import './toybox-tussle.css';

type TvView = ReturnType<typeof toyboxTussle.tvView>;

/** The card that draws toys instead of dropping one. */
const BAG = 'bag';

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

const cardName = (card: number | typeof BAG, copies: number) =>
  card === BAG ? 'The toy bag' : `${TOYS[card - 1]!.name}, strength ${card}${copies > 1 ? `, ${copies} in hand` : ''}`;

/** What a tap does now, for screen readers. */
function aimText({ held, team, spot }: ToyHand): string {
  if (held === BAG) return `Tap to draw ${DRAW} toys.`;
  if (!spot) return 'Nowhere to drop it.';
  const { at, of, box, top } = spot;
  const where = box ? 'the other toy box' : top ? `${top.team === team ? 'your' : 'their'} ${TOYS[top.toy - 1]!.name}` : 'an empty spot';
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

function ending(view: TvView): string {
  if (view.winner === null) return 'A draw!';
  const name = TEAM_NAMES[view.winner];
  if (view.ending === 'box') return `${name} stormed the toy box!`;
  if (view.ending === 'stars') return `${name} grabbed ${STARS_TO_WIN} gems!`;
  if (view.ending === 'left') return `${name} wins: the other side went home`;
  return `No moves left: ${name} wins on gems`;
}

export const toyboxTussleUi: GameUi<ControlInput, TvView> = {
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

  Scene({ scene }: SceneProps<ToyHand>) {
    const { team, cards, held } = scene;
    if (held === null) {
      return (
        <div className={`tt-pad tt-pad--${team} tt-pad--wait`} role="img" aria-label={`Your toys: ${cards.map(({ card, copies }) => cardName(card, copies)).join('; ') || 'none'}`}>
          {cards.map((card) => <Card key={card.card} {...card} />)}
        </div>
      );
    }
    const at = cards.findIndex(({ card }) => card === held);
    return (
      <div className={`tt-pad tt-pad--${team}`}>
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
