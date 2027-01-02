import { memo, type CSSProperties, type ReactNode } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { inlineSizeContainer, sizeContainer } from '@tapup/engine/client/container';
import { EffectSprite } from '@tapup/engine/client/sprites';
import type { Action } from '@tapup/engine/avatar';
import { CardArt, CardBack } from './art';
import { FIXTURES, GROUND, SHORE, WISPS, variantAt } from './kit';
import type { daydream } from './logic';
import './daydream.css';

type TvView = ReturnType<typeof daydream.tvView>;

const secondsLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 1000));

function listNames(ids: string[], names: Record<string, string>): string {
  const list = ids.map((id) => names[id] ?? '?');
  return list.length <= 3 ? list.join(', ') : `${list.slice(0, 3).join(', ')} +${list.length - 3}`;
}

/** The clue as it was typed, or who to listen to when it was said out loud; on the TV the storyteller stands beside it. */
function Clue({ view, teller }: { view: Pick<TvView, 'clue' | 'teller' | 'names'>; teller?: Player }) {
  if (view.clue === null) return null;
  if (view.clue !== '') return <>“{view.clue}”</>;
  return (
    <>
      {teller && <AvatarSprite className="dd__teller" avatar={teller.avatar} action="wave" play label="" />}
      Listen to {view.names[view.teller] ?? 'the storyteller'}
    </>
  );
}

/**
 * The stage, all of it from the Sunset Club sprite kit: its night scenery, a shore of its moon tiles for the cast to
 * stand on, its fixtures swaying along the shore and its wisps drifting over the water.
 */
const Scene = memo(function Scene() {
  return (
    <div className="dd__scene" aria-hidden="true">
      {WISPS.map((wisp, i) => (
        <i key={i} className="dd__wisp" style={{ left: `${wisp.x}vw`, bottom: `${wisp.y}vw`, animationDelay: `${wisp.delay}s, ${wisp.delay * 3}s` }} />
      ))}
      <div className="dd__ground">
        {Array.from({ length: GROUND.rows * GROUND.cols }, (_, i) => {
          const x = i % GROUND.cols;
          const y = Math.floor(i / GROUND.cols);
          return <i key={i} style={{ backgroundPosition: `${(variantAt(x, y) / 3) * 100}% ${y === 0 ? 0 : 100}%` }} />;
        })}
      </div>
      {SHORE.map(({ name, x, scale = 1, delay = 0 }, i) => (
        <i
          key={i}
          className="dd__fixture"
          style={{ '--row': FIXTURES.indexOf(name), '--x': `${x}vw`, '--scale': scale, animationDelay: `${delay}s` } as CSSProperties}
        />
      ))}
    </div>
  );
});

/** What a player's avatar does at the foot of the stage: think while the room waits on them, then take the result. */
function castAction(view: TvView, id: string): Action {
  if (view.phase === 'reveal') return (view.gained[id] ?? 0) > 0 ? 'cheer' : 'lose';
  return view.waiting.includes(id) ? 'look' : 'idle';
}

function tvHeadline(view: TvView, teller: Player | undefined, seconds: number): { title: ReactNode; sub: ReactNode } {
  const name = teller?.name ?? 'The storyteller';
  const waiting = view.waiting.length ? ` Waiting for ${listNames(view.waiting, view.names)}.` : '';
  switch (view.phase) {
    case 'clue':
      return {
        title: (
          <>
            <b>
              {teller && <AvatarSprite className="dd__teller" avatar={teller.avatar} action="wave" play label="" />}
              {name}
            </b>{' '}
            is the storyteller
          </>
        ),
        sub: `Choose a card on your phone and give it a clue\u00a0·\u00a0${seconds}`,
      };
    case 'pick':
      return {
        title: <Clue view={view} teller={teller} />,
        sub: `Everyone else: flick up ${view.need === 1 ? 'the card that fits' : `${view.need} cards that fit`} the clue\u00a0·\u00a0${seconds}.${waiting}`,
      };
    case 'vote':
      return { title: <Clue view={view} teller={teller} />, sub: `Which card is ${name}'s? Vote on your phone\u00a0·\u00a0${seconds}.${waiting}` };
    case 'reveal': {
      const story = view.lineup.findIndex((l) => l.card === view.storyCard);
      const { count, of } = view.found ?? { count: 0, of: 0 };
      const verdict = count === 0 ? 'Nobody found it' : count === of ? 'Everybody found it' : `${count} of ${of} found it`;
      return { title: <Clue view={view} teller={teller} />, sub: `${name}'s card was number ${story + 1}. ${verdict}.` };
    }
    case 'skip':
      return {
        title: view.skipped === 'left' ? 'The storyteller left' : `${name} ran out of time`,
        sub: 'Next storyteller coming up',
      };
  }
}

export const daydreamUi: GameUi<TvView> = {
  Tv({ view, players, now }) {
    useTicker(250);
    const byId = new Map(players.map((p) => [p.id, p]));
    const teller = byId.get(view.teller);
    const { title, sub } = tvHeadline(view, teller, secondsLeft(view.deadline, now()));
    const backs = view.phase === 'clue' ? 1 : view.down;

    return (
      <div className="dd" style={{ '--player': teller?.color } as CSSProperties}>
        <Scene />
        <header className="dd__head">
          <p className="dd__round">
            Round {view.round} of {view.rounds}
          </p>
          <p className={(view.clue?.length ?? 0) > 24 ? 'dd__title dd__title--long' : 'dd__title'} data-testid="dd-title">
            {title}
          </p>
          <p className="dd__sub" data-testid="dd-sub">
            {sub}
          </p>
        </header>

        <ol ref={sizeContainer} className={`dd__table${view.phase === 'reveal' ? ' dd__table--reveal' : ''}${view.lineup.length > 5 ? ' dd__table--many' : ''}`}>
          {Array.from({ length: backs }, (_, i) => (
            <li key={`back-${i}`} ref={inlineSizeContainer} className="dd-slot dd-slot--back">
              <div className="dd-slot__tilt">
                <div ref={inlineSizeContainer} className="dd-slot__card">
                  <CardBack />
                </div>
              </div>
            </li>
          ))}
          {view.lineup.map((entry, i) => {
            const owner = entry.owner === null ? undefined : byId.get(entry.owner);
            const isStory = entry.card === view.storyCard;
            return (
              <li
                key={entry.card}
                ref={inlineSizeContainer}
                className={`dd-slot${isStory ? ' dd-slot--story' : ''}`}
                style={{ '--owner': owner?.color } as CSSProperties}
                data-testid="dd-slot"
              >
                <div className="dd-slot__tilt">
                  {isStory && view.phase === 'reveal' && <EffectSprite name="star" className="dd-slot__star" />}
                  <div ref={inlineSizeContainer} className="dd-slot__card">
                    <CardArt card={entry.card} />
                    <span className="dd-slot__number">{i + 1}</span>
                    {entry.voters.length > 0 && (
                      <span className="dd-slot__votes">
                        {entry.voters.map((id) => {
                          const voter = byId.get(id);
                          return (
                            voter && (
                              <i key={id} data-testid="dd-voter" style={{ '--player': voter.color } as CSSProperties}>
                                <AvatarSprite avatar={voter.avatar} label={voter.name} />
                              </i>
                            )
                          );
                        })}
                      </span>
                    )}
                  </div>
                  {view.phase === 'reveal' && (
                    <p className="dd-slot__owner" data-testid="dd-owner">
                      {owner && <AvatarSprite avatar={owner.avatar} label="" />}
                      <span>{view.names[entry.owner ?? ''] ?? 'Left'}</span>
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        <ul className={players.length > 5 ? 'dd__cast dd__cast--many' : 'dd__cast'}>
          {players
            .filter((p) => p.id in view.scores)
            .map((p) => {
              const gained = view.phase === 'reveal' ? (view.gained[p.id] ?? 0) : 0;
              const thinking = view.waiting.includes(p.id);
              return (
                <li
                  key={p.id}
                  className={p.id === view.teller ? 'dd__player dd__player--teller' : 'dd__player'}
                  style={{ '--player': p.color } as CSSProperties}
                  data-testid="dd-player"
                  data-action={castAction(view, p.id)}
                >
                  {gained > 0 && <em className="dd__gain">+{gained}</em>}
                  {thinking && <i className="dd__thinking" aria-hidden="true" />}
                  <AvatarSprite className="dd__avatar" avatar={p.avatar} action={castAction(view, p.id)} play label="" />
                  <p className="dd__plate">
                    <span>{p.name}</span> <b>{view.scores[p.id]}</b>
                  </p>
                </li>
              );
            })}
        </ul>
      </div>
    );
  },

  Option: ({ id }) => <CardArt card={Number(id)} />,
};
