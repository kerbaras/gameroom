import { useEffect, useRef, useState } from 'react';
import { GAMES } from '../catalog';
import type { RoomState } from '@tapup/shared/protocol';
import type { GameCard } from '@tapup/engine/game-sdk';
import { GestureSurface } from '@tapup/engine/client/gestures';
import { thumbnailOf } from '../thumbnails';

/** The game the home screen has selected: the room's choice, or the first game before anyone chose. */
export const focusedGame = (room: RoomState) => GAMES.find((g) => g.id === room.focus) ?? GAMES[0]!;

/** The level of `game` the room has picked, its first before anyone chose; undefined for a game without levels. */
export const pickedLevel = (room: RoomState, game: GameCard) =>
  game.levels?.find((level) => level.id === room.levels[game.id]) ?? game.levels?.[0];

/** Why `game` cannot start with the players in the room; null when it can. */
export function whyNot(room: RoomState, game: { minPlayers: number; maxPlayers: number }): string | null {
  const short = game.minPlayers - room.players.filter((p) => p.connected).length;
  if (short > 0) return `Needs ${short} more player${short === 1 ? '' : 's'}`;
  return room.players.length > game.maxPlayers ? `Up to ${game.maxPlayers} players only` : null;
}

/** How long a screen believes a start is waiting: longer than a room holds one, so a room that forgot it cannot leave a screen saying so. */
const STARTING_MS = 20_000;

/** The game the host started that the room has yet to begin, while its screens load a new build; undefined when there is none. */
export function useStarting(room: RoomState | null | undefined): GameCard | undefined {
  const starting = room?.phase === 'playing' ? null : (room?.starting ?? null);
  const [stale, setStale] = useState<string | null>(null);
  useEffect(() => {
    if (starting === null) return setStale(null);
    const timer = setTimeout(() => setStale(starting), STARTING_MS);
    return () => clearTimeout(timer);
  }, [starting]);
  return starting === null || starting === stale ? undefined : GAMES.find((g) => g.id === starting);
}

/** What the remote has selected: a game, and its level when it has them. */
interface Choice {
  gameId: string;
  level?: string;
}
const choiceOf = (room: RoomState, game = focusedGame(room)): Choice => ({ gameId: game.id, level: pickedLevel(room, game)?.id });
const same = (a: Choice, b: Choice) => a.gameId === b.gameId && a.level === b.level;

/** How long after a swipe the phone keeps its own choice before showing the room's. */
const SETTLE_MS = 2000;

/** The host's phone on the home screen: a swipe sideways moves the TV's selection, one up or down picks the game's level, a tap starts it. */
export function Remote({
  room,
  disabled,
  starting,
  onFocus,
  onStart,
}: {
  room: RoomState;
  disabled: boolean;
  /** The game whose start the room is holding: a tap starts nothing more meanwhile, a swipe to another game calls it off. */
  starting?: GameCard;
  onFocus: (gameId: string, level?: string) => void;
  onStart: (gameId: string, level?: string) => void;
}) {
  // The selection moves here first, so a slow link never makes a swipe feel lost.
  const [focus, setFocus] = useState(() => choiceOf(room));
  // For a moment after a swipe the room's answers are to earlier swipes and would pull the selection
  // back, so the room's choice is only taken once the swipes have had time to arrive.
  const swipedAt = useRef(-Infinity);
  // The game and level the host swiped to, until the room agrees. Only the host moves the selection, so a room
  // that still disagrees after that moment never heard the swipe: it is sent again, not given up.
  const chosen = useRef<Choice | null>(null);
  // The level the host picked for each game, until the room has heard every swipe: before that the room's
  // level for a game is the one from before the pick, and swiping back to the game must not send it that.
  const picks = useRef<Record<string, string>>({});
  const confirmed = choiceOf(room);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const settle = () => {
      if (chosen.current === null || same(chosen.current, confirmed)) {
        chosen.current = null;
        picks.current = {};
        setFocus((was) => (same(was, confirmed) ? was : confirmed));
        return;
      }
      onFocus(chosen.current.gameId, chosen.current.level);
      timer = setTimeout(settle, SETTLE_MS);
    };
    timer = setTimeout(settle, swipedAt.current + SETTLE_MS - performance.now());
    return () => clearTimeout(timer);
  }, [confirmed.gameId, confirmed.level, focus]);

  const index = Math.max(
    0,
    GAMES.findIndex((g) => g.id === focus.gameId),
  );
  const game = GAMES[index]!;
  const locked = whyNot(room, game);
  const choose = (choice: Choice) => {
    setFocus(choice);
    chosen.current = choice;
    if (choice.level) picks.current[choice.gameId] = choice.level;
    swipedAt.current = performance.now();
    onFocus(choice.gameId, choice.level);
    navigator.vibrate?.(8);
  };
  const move = (by: number) => {
    const next = GAMES[index + by];
    if (next) choose({ gameId: next.id, level: picks.current[next.id] ?? pickedLevel(room, next)?.id });
  };
  const level = (by: number) => {
    const levels = game.levels ?? [];
    const next = levels[levels.findIndex((l) => l.id === focus.level) + by];
    if (next) choose({ gameId: game.id, level: next.id });
  };

  return (
    <GestureSurface
      className="remote"
      data-testid="gesture"
      aria-label={`${game.name}. Swipe to choose, tap to start.`}
      disabled={disabled}
      onSwipe={(dir) => {
        if (dir === 'left') move(1);
        else if (dir === 'right') move(-1);
        else level(dir === 'up' ? 1 : -1);
      }}
      onTap={() => {
        if (!locked && !starting) onStart(game.id, focus.level);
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
      <span className="gesture__hint" data-testid="remote-hint">
        {starting
          ? `Starting ${starting.name}…`
          : locked
            ? `${locked}. Swipe for another game.`
            : 'Swipe to choose. Tap to start.'}
      </span>
    </GestureSurface>
  );
}
