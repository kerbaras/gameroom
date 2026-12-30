export interface Sample {
  t: number;
  butter: Record<string, number>;
}

export type Pace = 'calm' | 'churning' | 'wild';

/** How far back samples are worth keeping. */
export const RATE_WINDOW_MS = 700;
/** Grams a second at which a churn goes wild, and under which it settles again. Apart, so a steady shake near one does not flicker. */
const WILD_FROM = 14;
const WILD_UNTIL = 8;
/** No butter for this long is a hand at rest: over two batches of a phone, so a slow link does not look like stopping. */
const REST_MS = 400;

/** How hard a player churns now, from the butter seen over the last moment (oldest first) and the pace they were drawn at. */
export function paceOf(seen: Sample[], id: string, was: Pace): Pace {
  const first = seen[0];
  const last = seen.at(-1);
  if (!first || !last) return 'calm';
  const grams = last.butter[id] ?? 0;
  const since = seen.find((sample) => sample.butter[id] === grams)!;
  if (since === first || last.t - since.t >= REST_MS) return 'calm';
  const rate = ((grams - (first.butter[id] ?? grams)) * 1000) / (last.t - first.t);
  return rate >= (was === 'wild' ? WILD_UNTIL : WILD_FROM) ? 'wild' : 'churning';
}
