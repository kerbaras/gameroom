import type { GameUi } from '../shared/game-sdk';
import { countUpUi } from '../games/count-up/ui';
import { reactionDuelUi } from '../games/reaction-duel/ui';

/** The screens of every game, by game id. A new game adds one line here and one in `games/index.ts`. */
export const GAME_UI: Record<string, GameUi> = {
  'count-up': countUpUi as GameUi,
  'reaction-duel': reactionDuelUi as GameUi,
};
