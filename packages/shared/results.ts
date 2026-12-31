/**
 * A player's place in the results: one more than the number of players who scored higher, so equal scores share a
 * place. `quit` are the players who left a game won by staying to the end: on the same score they come after those who stayed.
 */
export function placeOf(scores: Record<string, number>, playerId: string, quit: readonly string[] = []): number {
  const score = scores[playerId] ?? -Infinity;
  const ahead = ([id, s]: [string, number]) => s > score || (s === score && quit.includes(playerId) && !quit.includes(id));
  return Object.entries(scores).filter(ahead).length + 1;
}

/** 1st, 2nd, 3rd, 4th: right for any place in a full room. */
export const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

/** A game's results as the room has them: `teams`, `quit` and `left` are the room's, `draws` the game's own. */
export interface Outcome {
  scores: Record<string, number>;
  /** The players who left a game won by staying to the end. */
  quit?: readonly string[];
  /** Each player's team, for a game played in teams. */
  teams?: Record<string, number> | null;
  /** Everyone who left during the game. */
  left?: readonly string[];
  /** Sharing first place is a draw. */
  draws?: boolean;
}

/** One row of the results: a player, or a team with those who stayed first. */
export interface Standing {
  players: string[];
  score: number;
  /** What the TV shows as the row's place: empty for the only team, which has nobody to be ahead of. */
  rank: string;
  /** Whether they have something to cheer: they won, or they are the only team and scored. */
  won: boolean;
  /** What their phones say. */
  title: string;
}

function teamsOf(ids: string[], teams: Record<string, number>, left: readonly string[], scores: Record<string, number>) {
  const members = new Map<number, string[]>();
  for (const id of ids) if (id in teams) members.set(teams[id]!, [...(members.get(teams[id]!) ?? []), id]);
  return [...members.values()].map((team) => {
    const stayed = team.filter((id) => !left.includes(id));
    const players = [...stayed, ...team.filter((id) => left.includes(id))];
    return { players, score: Math.max(...(stayed.length ? stayed : players).map((id) => scores[id]!)) };
  });
}

/**
 * The rows of the results, best first: one a player, or one a team in a game played in teams. A team has the score of
 * its players who stayed, or the best of those who left once none did.
 */
export function standings({ scores, quit = [], teams, left = [], draws = false }: Outcome): Standing[] {
  const ids = Object.keys(scores);
  const sides = teams ? teamsOf(ids, teams, left, scores) : ids.map((id) => ({ players: [id], score: scores[id]! }));
  const who = teams ? 'Your team' : 'You';
  const alone = !!teams && sides.length === 1;
  // A game nobody scored in has no winner, however many share the top place.
  const anyWinner = sides.some(({ score }) => score !== 0);
  const placed = sides.map((side) => ({
    ...side,
    place: teams ? sides.filter((other) => other.score > side.score).length + 1 : placeOf(scores, side.players[0]!, quit),
  }));
  return placed
    .sort((a, b) => a.place - b.place)
    .map(({ players, score, place }): Standing => {
      if (alone) return { players, score, rank: '', won: score > 0, title: 'Team score' };
      if (!anyWinner) return { players, score, rank: '–', won: false, title: draws && sides.length > 1 ? 'A draw!' : 'No winner' };
      const drawn = draws && place === 1 && placed.filter((other) => other.place === 1).length > 1;
      const title = drawn ? 'A draw!' : place === 1 ? `${who} won!` : `${who} came ${ordinal(place)}`;
      return { players, score, rank: String(place), won: place === 1 && !drawn, title };
    });
}
