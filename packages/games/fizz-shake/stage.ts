import type { Action } from '@tapup/engine/avatar';
import { popsOf, pressureOf } from './logic';

/** How long a player celebrates a pop before shaking the next bottle. */
const CHEER_MS = 800;
/** After the bell, how long the stage waits for the fizz slow links were carrying before anyone wins or loses. */
const VERDICT_MS = 500;
/** How long a player still counts as shaking after their last fizz: longer than the gap between slow taps. */
export const STILL_MS = 1_200;

/** What the TV knows of one player: their fizz, and when it last grew and last popped a bottle, on the server clock. */
export interface Seen {
  fizz: number;
  poppedAt: number;
  grewAt: number;
}

/**
 * What the TV knows after a view. A player's first view is old news, so a TV that opens mid round replays nothing.
 * The same record comes back when nothing moved.
 */
export function track(seen: Record<string, Seen>, fizz: Record<string, number>, t: number): Record<string, Seen> {
  let next = seen;
  for (const [id, amount] of Object.entries(fizz)) {
    const known = seen[id];
    if (known && amount <= known.fizz) continue;
    if (next === seen) next = { ...seen };
    next[id] = !known
      ? { fizz: amount, poppedAt: -Infinity, grewAt: -Infinity }
      : { fizz: amount, poppedAt: popsOf(amount) > popsOf(known.fizz) ? t : known.poppedAt, grewAt: t };
  }
  return next;
}

/** How one player and their bottle are drawn. */
export interface Seat {
  pops: number;
  /** How close the bottle is to popping, 0 to 1. */
  pressure: number;
  leads: boolean;
  action: Action;
  pace: 'calm' | 'shaking' | 'wild';
  /** Whether the bottle just popped is still in hand, open and foaming, before the next one drops in. */
  spent: boolean;
}

export function seatOf(
  fizz: number,
  seen: Seen | undefined,
  { best, t, startsAt, endsAt }: { best: number; t: number; startsAt: number; endsAt: number },
): Seat {
  const pops = popsOf(fizz);
  const pressure = pressureOf(fizz);
  const waiting = t < startsAt;
  const over = t >= endsAt;
  const leads = best > 0 && pops === best;
  const cheering = !!seen && t - seen.poppedAt < CHEER_MS;
  const busy = !waiting && !over && !!seen && t - seen.grewAt < STILL_MS;
  const verdict = t - endsAt >= VERDICT_MS ? (leads ? 'win' : 'lose') : 'idle';
  const action = waiting ? 'ready' : cheering ? 'cheer' : over ? verdict : busy ? 'shake' : 'idle';
  const pace = !busy || cheering ? 'calm' : pressure >= 0.6 ? 'wild' : 'shaking';
  return { pops, pressure, leads, action, pace, spent: cheering };
}

/**
 * How many ordinary letters wide a name plate's text is, near enough to size it: capitals are wider than small
 * letters, W and M wider still, and i, l and spaces narrower.
 */
export function plateChars(label: string): number {
  let chars = 0;
  for (const letter of label) chars += /[WM]/.test(letter) ? 1.6 : /[ iIjl.,'!|:;]/.test(letter) ? 0.5 : /\p{Lu}|[mw]/u.test(letter) ? 1.2 : 1;
  return chars;
}
