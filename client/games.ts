import type { GameUi } from '../shared/game-sdk';
import { countUpUi } from '../games/count-up/ui';
import { liarsDiceUi } from '../games/liars-dice/ui';
import { memoryMatchUi } from '../games/memory-match/ui';
import { reactionDuelUi } from '../games/reaction-duel/ui';
import { tapDerbyUi } from '../games/tap-derby/ui';
import { wordBombUi } from '../games/word-bomb/ui';

/** The screens of every game, by game id. A new game adds one line here and one in `games/index.ts`. */
export const GAME_UI: Record<string, GameUi> = {
  'reaction-duel': reactionDuelUi as GameUi,
  'tap-derby': tapDerbyUi as GameUi,
  'memory-match': memoryMatchUi as GameUi,
  'word-bomb': wordBombUi as GameUi,
  'liars-dice': liarsDiceUi as GameUi,
  'count-up': countUpUi as GameUi,
};
