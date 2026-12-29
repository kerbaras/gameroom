import { useEffect, useState } from 'react';
import { GAMES } from '../../games';
import type { RoomState } from '../../shared/protocol';
import { GestureSurface } from '../gestures';

/** The game the home screen has selected: the room's choice, or the first game before anyone chose. */
export const focusedGame = (room: RoomState) => GAMES.find((g) => g.id === room.focus) ?? GAMES[0]!;

/** Players still missing before `game` can start; 0 when it can. */
export const playersShort = (room: RoomState, game: { minPlayers: number }) =>
  Math.max(0, game.minPlayers - room.players.filter((p) => p.connected).length);

/** The host's phone on the home screen: swipe moves the TV's selection, tap starts the game. */
export function Remote({
  room,
  disabled,
  onFocus,
  onStart,
}: {
  room: RoomState;
  disabled: boolean;
  onFocus: (gameId: string) => void;
  onStart: (gameId: string) => void;
}) {
  // The selection moves here first, so a slow link never makes a swipe feel lost.
  const [focus, setFocus] = useState(() => focusedGame(room).id);
  useEffect(() => setFocus(focusedGame(room).id), [room.focus]);

  const index = Math.max(
    0,
    GAMES.findIndex((g) => g.id === focus),
  );
  const game = GAMES[index]!;
  const short = playersShort(room, game);
  const move = (by: number) => {
    const next = GAMES[index + by];
    if (!next) return;
    setFocus(next.id);
    onFocus(next.id);
    navigator.vibrate?.(8);
  };

  return (
    <GestureSurface
      className="remote"
      data-testid="gesture"
      aria-label={`${game.name}. Swipe to choose, tap to start.`}
      disabled={disabled}
      onSwipe={(dir) => {
        if (dir === 'left' || dir === 'up') move(1);
        else move(-1);
      }}
      onTap={() => {
        if (short === 0) onStart(game.id);
      }}
    >
      <span className="remote__count">
        {index + 1} of {GAMES.length}
      </span>
      <span className="remote__name" data-testid="remote-game">
        {game.name}
      </span>
      <span className="remote__blurb">{game.blurb}</span>
      <span className="gesture__hint">
        {short > 0
          ? `Needs ${short} more player${short === 1 ? '' : 's'}. Swipe for another game.`
          : 'Swipe to choose. Tap to start.'}
      </span>
    </GestureSurface>
  );
}
