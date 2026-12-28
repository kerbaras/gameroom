import type { GameDef } from '../shared/game-sdk';
import { countUp } from './count-up/logic';
import { memoryMatch } from './memory-match/logic';

/** Every game the server can run. A new game adds one line here and one in `client/games.ts`. */
export const GAMES: readonly GameDef[] = [countUp as GameDef, memoryMatch as GameDef];

export const gameById = (id: string): GameDef | undefined => GAMES.find((g) => g.id === id);
