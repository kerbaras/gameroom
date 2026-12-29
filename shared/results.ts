/** A player's place in the results: one more than the number of players who scored higher, so equal scores share a place. */
export const placeOf = (scores: Record<string, number>, playerId: string): number =>
  Object.values(scores).filter((s) => s > (scores[playerId] ?? -Infinity)).length + 1;
