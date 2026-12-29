import { useEffect, useRef, useState } from 'react';
import { GAMES } from '../../../../packages/games';
import type { RoomState } from '../../../../packages/shared/protocol';
import { GestureSurface } from '../../../../packages/engine/client/gestures';
import { thumbnailOf } from '../thumbnails';

/** The game the home screen has selected: the room's choice, or the first game before anyone chose. */
export const focusedGame = (room: RoomState) => GAMES.find((g) => g.id === room.focus) ?? GAMES[0]!;

/** Players still missing before `game` can start; 0 when it can. */
export const playersShort = (room: RoomState, game: { minPlayers: number }) =>
  Math.max(0, game.minPlayers - room.players.filter((p) => p.connected).length);

/** How long after a swipe the phone keeps its own choice before showing the room's. */
const SETTLE_MS = 2000;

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
  // For a moment after a swipe the room's answers are to earlier swipes and would pull the selection
  // back, so the room's choice is only taken once the swipes have had time to arrive.
  const swipedAt = useRef(-Infinity);
  // The game the host swiped to, until the room agrees. Only the host moves the selection, so a room
  // that still disagrees after that moment never heard the swipe: it is sent again, not given up.
  const chosen = useRef<string | null>(null);
  const confirmed = focusedGame(room).id;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const settle = () => {
      if (chosen.current === null || chosen.current === confirmed) {
        chosen.current = null;
        setFocus(confirmed);
        return;
      }
      onFocus(chosen.current);
      timer = setTimeout(settle, SETTLE_MS);
    };
    timer = setTimeout(settle, swipedAt.current + SETTLE_MS - performance.now());
    return () => clearTimeout(timer);
  }, [confirmed, focus]);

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
    chosen.current = next.id;
    swipedAt.current = performance.now();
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
      <img className="remote__cover" src={thumbnailOf(game.id)} alt="" />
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
