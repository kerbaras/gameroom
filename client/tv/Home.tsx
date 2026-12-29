import { GAMES } from '../../games';
import type { RoomState } from '../../shared/protocol';
import { focusedGame, playersShort } from '../pad/Remote';

const THUMBNAILS = import.meta.glob<string>('../../games/*/thumbnail.webp', { eager: true, import: 'default' });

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
              <img className="home__thumb" src={THUMBNAILS[`../../games/${game.id}/thumbnail.webp`]} alt="" />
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
