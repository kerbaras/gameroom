import { GAMES } from '../catalog';
import type { RoomState } from '@tapup/shared/protocol';
import { focusedGame, pickedLevel, playersShort } from '../pad/Remote';
import { thumbnailOf } from '../thumbnails';

/** The console's home screen: every game on a rail, the host's phone moves the selection. */
export function Home({ room }: { room: RoomState }) {
  const focus = focusedGame(room);
  return (
    <section className="home" data-testid="home">
      <ul className="home__rail">
        {GAMES.map((game) => {
          const short = playersShort(room, game);
          return (
            <li
              key={game.id}
              className={`home__tile${game.id === focus.id ? ' home__tile--focus' : ''}${short > 0 ? ' home__tile--locked' : ''}`}
              data-testid="home-tile"
              aria-current={game.id === focus.id || undefined}
              ref={game.id === focus.id ? (el) => el?.scrollIntoView({ inline: 'center', block: 'nearest' }) : undefined}
            >
              <img className="home__thumb" src={thumbnailOf(game.id)} alt="" />
              {game.levels && game.id === focus.id && (
                <ol className="home__levels" data-testid="home-levels">
                  {game.levels.map((level) => {
                    const picked = level.id === pickedLevel(room, game)!.id;
                    return (
                      <li key={level.id} className={`home__level${picked ? ' home__level--picked' : ''}`} data-testid="home-level" aria-current={picked || undefined}>
                        {level.name}
                      </li>
                    );
                  })}
                </ol>
              )}
              <span className="home__title">{game.name}</span>
              <span className="home__meta">
                {short > 0
                  ? `Needs ${short} more`
                  : game.minPlayers === game.maxPlayers
                    ? `${game.minPlayers} players`
                    : `${game.minPlayers} to ${game.maxPlayers} players`}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
