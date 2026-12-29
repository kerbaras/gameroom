import type { GameUi } from '../shared/game-sdk';
import { bluffItUi } from '../games/bluff-it/ui';
import { bumperBuddiesUi } from '../games/bumper-buddies/ui';
import { boardwalkBowlUi } from '../games/boardwalk-bowl/ui';
import { burrowBlastUi } from '../games/burrow-blast/ui';
import { butterChurnUi } from '../games/butter-churn/ui';
import { countUpUi } from '../games/count-up/ui';
import { daydreamUi } from '../games/daydream/ui';
import { fizzShakeUi } from '../games/fizz-shake/ui';
import { goGoFreezeUi } from '../games/go-go-freeze/ui';
import { jetskiDashUi } from '../games/jetski-dash/ui';
import { licenseToCrashUi } from '../games/license-to-crash/ui';
import { liarsDiceUi } from '../games/liars-dice/ui';
import { hotPotatoQuizUi } from '../games/hot-potato-quiz/ui';
import { hotSeatPollsUi } from '../games/hot-seat-polls/ui';
import { passThePanicUi } from '../games/pass-the-panic/ui';
import { peakPalsUi } from '../games/peak-pals/ui';
import { memoryMatchUi } from '../games/memory-match/ui';
import { puffPopUi } from '../games/puff-pop/ui';
import { reactionDuelUi } from '../games/reaction-duel/ui';
import { sketchAndGuessUi } from '../games/sketch-and-guess/ui';
import { starCrewUi } from '../games/star-crew/ui';
import { starScoopUi } from '../games/star-scoop/ui';
import { tapDerbyUi } from '../games/tap-derby/ui';
import { thinIceUi } from '../games/thin-ice/ui';
import { toyboxTussleUi } from '../games/toybox-tussle/ui';
import { updraftUi } from '../games/updraft/ui';
import { wordBombUi } from '../games/word-bomb/ui';

/** The screens of every game, by game id. A new game adds one line here and one in `games/index.ts`. */
export const GAME_UI: Record<string, GameUi> = {
  'reaction-duel': reactionDuelUi as GameUi,
  'sketch-and-guess': sketchAndGuessUi as GameUi,
  'tap-derby': tapDerbyUi as GameUi,
  'butter-churn': butterChurnUi as GameUi,
  'puff-pop': puffPopUi as GameUi,
  'fizz-shake': fizzShakeUi as GameUi,
  'go-go-freeze': goGoFreezeUi as GameUi,
  'memory-match': memoryMatchUi as GameUi,
  'bluff-it': bluffItUi as GameUi,
  'word-bomb': wordBombUi as GameUi,
  'pass-the-panic': passThePanicUi as GameUi,
  daydream: daydreamUi as GameUi,
  'burrow-blast': burrowBlastUi as GameUi,
  'peak-pals': peakPalsUi as GameUi,
  'liars-dice': liarsDiceUi as GameUi,
  'hot-seat-polls': hotSeatPollsUi as GameUi,
  'star-scoop': starScoopUi as GameUi,
  'count-up': countUpUi as GameUi,
  updraft: updraftUi as GameUi,
  'toybox-tussle': toyboxTussleUi as GameUi,
  'license-to-crash': licenseToCrashUi as GameUi,
  'bumper-buddies': bumperBuddiesUi as GameUi,
  'jetski-dash': jetskiDashUi as GameUi,
  'boardwalk-bowl': boardwalkBowlUi as GameUi,
  'thin-ice': thinIceUi as GameUi,
  'star-crew': starCrewUi as GameUi,
  'hot-potato-quiz': hotPotatoQuizUi as GameUi,
};
