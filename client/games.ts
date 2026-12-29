import type { GameUi } from '../shared/game-sdk';
import { countUpUi } from '../games/count-up/ui';
import { goGoFreezeUi } from '../games/go-go-freeze/ui';
import { liarsDiceUi } from '../games/liars-dice/ui';
import { memoryMatchUi } from '../games/memory-match/ui';
import { reactionDuelUi } from '../games/reaction-duel/ui';
import { sketchAndGuessUi } from '../games/sketch-and-guess/ui';
import { starScoopUi } from '../games/star-scoop/ui';
import { tapDerbyUi } from '../games/tap-derby/ui';
import { updraftUi } from '../games/updraft/ui';

/** The screens of every game, by game id. A new game adds one line here and one in `games/index.ts`. */
export const GAME_UI: Record<string, GameUi> = {
  'reaction-duel': reactionDuelUi as GameUi,
  'sketch-and-guess': sketchAndGuessUi as GameUi,
  'tap-derby': tapDerbyUi as GameUi,
  'go-go-freeze': goGoFreezeUi as GameUi,
  'memory-match': memoryMatchUi as GameUi,
  'liars-dice': liarsDiceUi as GameUi,
  'star-scoop': starScoopUi as GameUi,
  'count-up': countUpUi as GameUi,
  updraft: updraftUi as GameUi,
};
