import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLiveBuild } from '../build';
import { gameById } from '../catalog';
import type { RoomState } from '@tapup/shared/protocol';
import { standings } from '@tapup/shared/results';
import { AvatarSprite, showAway } from '@tapup/engine/client/avatar';
import { serverNow } from '@tapup/engine/client/clock';
import { sizeContainer } from '@tapup/engine/client/container';
import { useGameUi, useLoadedReport, usePreloadedGameUi } from '../games';
import { Logo } from '../Logo';
import { pickedLevel, useStarting } from '../pad/Remote';
import { storage } from '../storage';
import { useRoom } from '../useRoom';
import { Join, Lobby, useFontsReady } from './Lobby';
import { useTvScreen } from './useTvScreen';

const TV_TOKEN = 'gameroom.tv';
const TV_ROOM = 'gameroom.tv.room';

/** A team's players stand this many to a line of its row, each beside their own name. Matches `.results__team--many`. */
const TEAM_COLUMNS = 2;

/**
 * No name on the results is cut: when one is too wide for its place beside its avatar, every name shrinks, whole and
 * on one line, until the widest fits, so the names stay one size.
 */
function useFitNames(names: string) {
  const ref = useRef<HTMLOListElement>(null);
  const fonts = useFontsReady();
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const fit = () => {
      // Glyph widths round to whole pixels, so text does not shrink exactly with its size: measure again.
      let scale = 1;
      for (let pass = 0; pass < 8; pass++) {
        list.style.setProperty('--fit', String(scale));
        const over = Math.max(...[...list.querySelectorAll('.results__name')].map((name) => name.scrollWidth / name.clientWidth));
        if (!(over > 1)) break;
        scale /= over;
      }
    };
    const watcher = new ResizeObserver(fit);
    watcher.observe(list);
    return () => watcher.disconnect();
  }, [names, fonts]);
  return ref;
}

function Results({ room }: { room: RoomState }) {
  const game = gameById(room.gameId ?? '');
  const people = new Map([...room.players, ...room.leavers].map((p) => [p.id, p]));
  const rows = standings({ scores: room.results ?? {}, quit: room.quit, teams: room.teams, left: room.leavers.map((p) => p.id), draws: game?.draws });
  const host = room.players.find((p) => p.id === room.hostId)?.name ?? 'Host';
  const list = useFitNames(rows.flatMap(({ players }) => players.map((id) => people.get(id)?.name)).join('\n'));
  return (
    <section className="results" data-testid="results">
      <h2 className="results__title">{game?.name ?? 'Game'} results</h2>
      <ol className="results__list" ref={list}>
        {rows.map(({ players, score, rank, won }) => {
          const team = players.flatMap((id) => people.get(id) ?? []);
          return team.length === 0 ? null : (
            <li
              key={team[0]!.id}
              ref={sizeContainer}
              className={won ? 'results__row--first' : undefined}
              style={{ '--player': team[0]!.color, '--lines': Math.ceil(team.length / TEAM_COLUMNS) } as React.CSSProperties}
              data-testid="result"
            >
              <span className="results__rank">{rank}</span>
              <span className={team.length > 1 ? 'results__team results__team--many' : 'results__team'}>
                {team.map((p) => (
                  <span key={p.id} className="results__member">
                    <AvatarSprite className="results__avatar" avatar={p.avatar} action={won ? 'win' : 'idle'} play label="" />
                    <span className="results__name">{p.name}</span>
                  </span>
                ))}
              </span>
              <span className="results__score">{score}</span>
            </li>
          );
        })}
      </ol>
      <p className="tv__hint">{host}, pick what is next on your phone.</p>
    </section>
  );
}

export function Tv() {
  const { room: lastRoom, welcome, error, status, transport, view, link } = useRoom(
    (link) => link.send({ t: 'tv.hello', d: { tvToken: storage.get(TV_TOKEN), levels: true } }),
    () => storage.get(TV_ROOM),
  );

  useEffect(() => {
    if (welcome?.role !== 'tv') return;
    storage.set(TV_TOKEN, welcome.token);
    storage.set(TV_ROOM, welcome.code);
  }, [welcome]);

  // A closed room's code may be someone else's by now: the next connection asks for a new room.
  useEffect(() => {
    if (error === 'room_closed') storage.remove(TV_ROOM);
  }, [error]);

  useLiveBuild(status, lastRoom && lastRoom.phase !== 'playing' ? lastRoom.phase : null);

  // A refused TV has no room, whatever it showed before: its old code can no longer be joined.
  const busy = error === 'server_busy';
  // A newer tab of this browser took the room, and this one no longer reconnects.
  const replaced = error === 'replaced';
  const room = busy ? null : lastRoom;
  const players = room?.players ?? [];
  // Losing the server before the first room is just loading; after it, the room on screen is stale.
  const lost = status !== 'open' && lastRoom !== null;
  const { idle, fullscreen } = useTvScreen();

  const playing = room?.phase === 'playing';
  const starting = useStarting(room);
  // A game draws its players itself, so the console marks the ones whose phones are away on their avatars.
  useEffect(() => {
    showAway(playing ? players.filter((p) => !p.connected).map((p) => p.avatar) : []);
  }, [playing, players]);
  // The server begins the game a moment after the launch, so there is no view while the console names it.
  const ui = useGameUi(playing ? room.gameId : null);
  const Game = playing && view !== null ? ui?.Tv : undefined;
  usePreloadedGameUi(room?.focus);
  useLoadedReport(link, status, playing ? room.gameId : null, ui !== undefined);

  // A running game owns the whole screen: nothing of the console is drawn around it.
  if (playing) {
    const launching = gameById(room.gameId ?? '');
    return (
      <>
        <main className={`stage${idle ? ' tv--idle' : ''}`} data-game={room!.gameId} data-testid="stage">
          {Game && <Game view={view} players={players} now={serverNow} />}
        </main>
        {/* The system layer sits beside the stage, not in it, so it keeps the console's look. */}
        <div className={Game ? 'launch launch--out' : 'launch'} key={room!.gameId} aria-hidden>
          <p className="label launch__label">Starting</p>
          <p className="launch__title">{launching?.name}</p>
          <p className="launch__level" data-testid="launch-level">
            {launching && pickedLevel(room!, launching)?.name}
          </p>
          <p className="launch__wait" data-testid="launch-wait">
            <i />
            <i />
            <i />
          </p>
        </div>
        {lost && (
          <div className="tv__lost" role="alert" data-testid="lost">
            <p className="tv__lost-title">Connection lost</p>
            <p className="tv__lost-sub">Trying to reconnect. Keep this page open.</p>
          </div>
        )}
      </>
    );
  }

  return (
    <main className={`tv${idle ? ' tv--idle' : ''}`}>
      <header className="tv__bar">
        <h1 className="brand">
          <Logo />
        </h1>
        <div className="tv__tools">
          {fullscreen.available && !fullscreen.active && (
            <button className="tv__fullscreen" onClick={fullscreen.toggle} data-testid="fullscreen">
              Fullscreen <kbd>F</kbd>
            </button>
          )}
          <p className={`link link--${status}`} data-testid="link" data-transport={transport}>
            {status === 'open' ? 'Connected' : 'Reconnecting…'}
          </p>
        </div>
      </header>

      {busy && (
        <p className="tv__hint" role="alert">
          TapUp is full right now. Reload this page in a minute.
        </p>
      )}
      {room?.phase === 'results' && (
        // Joining stays on screen beside the results, as on the home screen: a player who dropped can scan back in.
        <div className="lobby lobby--home lobby--results">
          <Join room={room} />
          <Results room={room} />
        </div>
      )}
      {!busy && !replaced && room?.phase !== 'playing' && room?.phase !== 'results' && <Lobby room={room} />}
      {starting && !lost && !replaced && (
        // The same card as a game being launched, so the start the room is holding reads as one launch.
        <div className="launch" role="status" data-testid="starting">
          <p className="label launch__label">Starting</p>
          <p className="launch__title">{starting.name}</p>
          <p className="tv__lost-sub">Updating the room. One moment.</p>
          <p className="launch__wait">
            <i />
            <i />
            <i />
          </p>
        </div>
      )}
      {replaced && (
        <div className="tv__lost" role="alert" data-testid="replaced">
          <p className="tv__lost-title">Open in another tab</p>
          <p className="tv__lost-sub">This room is open in another tab of this browser. Reload this page to show it here.</p>
        </div>
      )}
      {lost && (
        <div className="tv__lost" role="alert" data-testid="lost">
          <p className="tv__lost-title">Connection lost</p>
          <p className="tv__lost-sub">Trying to reconnect. Keep this page open.</p>
        </div>
      )}
    </main>
  );
}
