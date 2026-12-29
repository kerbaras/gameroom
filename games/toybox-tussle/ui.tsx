import { useEffect, useState, type CSSProperties } from 'react';
import type { GameUi } from '../../shared/game-sdk';
import { AvatarSprite } from '../../client/avatar';
import { useTicker } from '../../client/clock';
import { GestureSurface, type SwipeDir } from '../../client/gestures';
import { CueSprite, EffectSprite, PropSprite } from '../../client/sprites';
import { HOME, NODES, PATCHES, PATHS, STARS_TO_WIN, TOYS, type Team, type toyboxTussle } from './logic';
import { Unit, type UnitClip } from './unit';
import './toybox-tussle.css';

type TvView = ReturnType<typeof toyboxTussle.tvView>;
type PadView = ReturnType<typeof toyboxTussle.padView>;
type Input = { place: { toy: number; node: number } } | { draw: true } | { cursor: number };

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
      ? 'March toys out of your toy box. A bigger number squashes a smaller one.'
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
    // A player with no toys can only draw, so the spot they aimed at on an earlier turn no longer counts.
    const aimed = view.turn !== null && view.hands[view.turn] ? view.cursor : null;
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
                className={`tt__node${home >= 0 ? ` tt__node--box tt__node--box${home}` : ''}${aimed === n ? ' tt__node--cursor' : ''}`}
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
            </div>
          )}
        </div>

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

  Pad({ view, send, now }) {
    useTicker(250);
    const [pick, setPick] = useState(0);
    const [aim, setAim] = useState(0);
    // Set between the tap and the server's answer, so a slow link cannot drop the same toy twice.
    const [sent, setSent] = useState(false);
    useEffect(() => setSent(false), [view]);

    const slot = Math.min(pick, Math.max(0, view.hand.length - 1));
    const options = view.targets[slot] ?? [];
    const node = options.length ? options[Math.min(aim, options.length - 1)]! : null;
    const live = view.myTurn && view.phase === 'play' && !sent;

    useEffect(() => {
      if (live && node !== null) send({ cursor: node });
    }, [live, node]);

    const swipe = (dir: SwipeDir) => {
      if (!view.hand.length) return;
      if (dir === 'left' || dir === 'right') {
        setPick((slot + (dir === 'right' ? 1 : view.hand.length - 1)) % view.hand.length);
        setAim(0);
      } else if (options.length) {
        setAim((Math.min(aim, options.length - 1) + (dir === 'down' ? 1 : options.length - 1)) % options.length);
      }
      navigator.vibrate?.(5);
    };
    const drop = () => {
      if (!live || node === null) return;
      setSent(true);
      send({ place: { toy: view.hand[slot]!, node } });
      navigator.vibrate?.(10);
    };
    const draw = () => {
      if (!live || !view.canDraw) return;
      setSent(true);
      send({ draw: true });
    };

    const team = view.team ?? 0;
    const status =
      view.phase === 'done'
        ? view.winner === null
          ? 'A draw!'
          : view.winner === view.team
            ? 'Your team wins!'
            : `${TEAM_NAMES[view.winner]} wins`
        : view.team === null
          ? 'You join the next game. Watch the TV.'
          : view.myTurn
            ? node === null
              ? `Your turn: this toy has nowhere to go · ${secondsLeft(view.deadline, now())}`
              : `Your turn: tap to drop the ${TOYS[view.hand[slot]! - 1]!.name} · ${secondsLeft(view.deadline, now())}`
            : `${view.turnName ?? 'Someone'}'s turn. Watch the TV.`;

    return (
      <div className={`tt-pad tt-pad--${team}`}>
        <p className={live ? 'tt-pad__status tt-pad__status--go' : 'tt-pad__status'} data-testid="tt-pad-status">
          {status}
        </p>
        <p className="tt-pad__score">
          {TEAM_NAMES[team]} · gems <b>{view.stars[team]}</b> : {view.stars[team === 0 ? 1 : 0]}
        </p>
        <GestureSurface
          className="tt-pad__surface"
          data-state={live ? 'turn' : 'wait'}
          aria-label={
            view.hand.length === 0
              ? 'No toys in hand.'
              : `${TOYS[view.hand[slot]! - 1]!.name}, strength ${view.hand[slot]}, toy ${slot + 1} of ${view.hand.length}. ${
                  node === null ? 'Nowhere to drop it.' : `Aimed at ${spotName(view, node)}, spot ${options.indexOf(node) + 1} of ${options.length}.`
                } Swipe left or right to pick a toy, up or down to pick a spot, tap to drop it.`
          }
          onSwipe={swipe}
          onTap={drop}
        >
          <div className="tt-pad__map" aria-hidden>
            <svg viewBox={`0 0 ${MAT_W} ${MAT_H}`}>
              {PATHS.map(([a, b]) => (
                <line key={`${a}-${b}`} className="tt-pad__path" x1={NODES[a]![0]} y1={NODES[a]![1]} x2={NODES[b]![0]} y2={NODES[b]![1]} />
              ))}
              {NODES.map(([x, y], n) => {
                const top = view.spots[n];
                const home = HOME.indexOf(n);
                const owner = home >= 0 ? home : top?.team;
                return (
                  <g
                    key={n}
                    className={`tt-pad__node${owner === undefined ? '' : ` tt-pad__node--${owner}`}${live && options.includes(n) ? ' tt-pad__node--open' : ''}${live && node === n ? ' tt-pad__node--aim' : ''}`}
                    data-testid={live && node === n ? 'tt-pad-aim' : undefined}
                    data-node={n}
                  >
                    {home >= 0 ? <rect x={x - 4.5} y={y - 4.5} width="9" height="9" rx="1.5" /> : <circle cx={x} cy={y} r="4.2" />}
                    <text x={x} y={y + 1.7}>{home >= 0 ? '▣' : (top?.toy ?? '')}</text>
                  </g>
                );
              })}
            </svg>
          </div>
          <ol className="tt-pad__hand">
            {view.hand.map((toy, i) => (
              <li key={i} className={i === slot ? 'tt-pad__card tt-pad__card--pick' : 'tt-pad__card'} data-testid="tt-pad-card" data-toy={toy}>
                <Unit toy={toy} label />
                <b>{toy}</b>
              </li>
            ))}
            {view.hand.length === 0 && <li className="tt-pad__empty">No toys in hand</li>}
          </ol>
          <p className="tt-pad__hint">
            {view.hand.length ? TOYS[view.hand[slot]! - 1]!.power || 'A bigger number squashes a smaller one' : ''}
          </p>
          <ul className="tt-pad__how" aria-hidden>
            <li><CueSprite name="swipeRight" /> toy</li>
            <li><CueSprite name="swipeUp" /> spot</li>
            <li><CueSprite name="tap" /> drop</li>
          </ul>
        </GestureSurface>
        <button type="button" className="tt-pad__draw" onClick={draw} disabled={!live || !view.canDraw} data-testid="tt-pad-draw">
          Draw 2 toys <small>({view.bag} in the bag)</small>
        </button>
      </div>
    );
  },
};
