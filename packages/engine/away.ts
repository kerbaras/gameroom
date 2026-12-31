/** How long a phone may be gone before its game stops waiting for it: one that reloads or wakes from a locked screen is back sooner. */
export const AWAY_MS = 3_000;

const TIMER = 'away ';

/** The timer that runs while a player's phone is gone and its game still waits for it. */
export const awayTimer = (playerId: string): string => TIMER + playerId;

/** Whose phone a timer is for, when it is one of these. */
export const awayPlayer = (timer: string): string | undefined => (timer.startsWith(TIMER) ? timer.slice(TIMER.length) : undefined);

/** Whose phone is gone once `playerId`'s has been for `AWAY_MS`: with no phone left, every player's is, however short ago it went. */
export function goneWith(gone: string[], playerId: string, players: string[], connected: (playerId: string) => boolean): string[] {
  return players.some(connected) ? [...gone.filter((id) => id !== playerId), playerId] : players;
}

/**
 * Who of `players` a game does not wait for, given whose phones have been `gone` for `AWAY_MS`. Nobody once every
 * phone is gone: a room whose network dropped is waited for, not played through.
 */
export function awayOf(gone: string[], players: string[]): string[] {
  const away = players.filter((id) => gone.includes(id));
  return away.length < players.length ? away : [];
}
