/**
 * A player's place in the results: one more than the number of players who scored higher, so equal scores share a
 * place. `quit` are the players who left a game won by staying to the end: on the same score they come after those who stayed.
 */
export function placeOf(scores: Record<string, number>, playerId: string, quit: readonly string[] = []): number {
  const score = scores[playerId] ?? -Infinity;
  const ahead = ([id, s]: [string, number]) => s > score || (s === score && quit.includes(playerId) && !quit.includes(id));
  return Object.entries(scores).filter(ahead).length + 1;
}

/** Whether the game has a winner: a game nobody scored in has none, however many share the top place. */
export const hasWinner = (scores: Record<string, number>): boolean => Object.values(scores).some((s) => s !== 0);

/** 1st, 2nd, 3rd, 4th: right for any place in a full room. */
export const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
