import type { GameUi } from '../shared/game-sdk';
import { bluffItUi } from '../games/bluff-it/ui';
import { countUpUi } from '../games/count-up/ui';
import { memoryMatchUi } from '../games/memory-match/ui';
import { reactionDuelUi } from '../games/reaction-duel/ui';
import { tapDerbyUi } from '../games/tap-derby/ui';

/** The screens of every game, by game id. A new game adds one line here and one in `games/index.ts`. */
export const GAME_UI: Record<string, GameUi> = {
  'reaction-duel': reactionDuelUi as GameUi,
  'tap-derby': tapDerbyUi as GameUi,
  'memory-match': memoryMatchUi as GameUi,
  'bluff-it': bluffItUi as GameUi,
  'count-up': countUpUi as GameUi,
};
