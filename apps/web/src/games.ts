import type { GameUi } from '../../../packages/engine/game-sdk';
import { bluffItUi } from '../../../packages/games/bluff-it/ui';
import { bumperBuddiesUi } from '../../../packages/games/bumper-buddies/ui';
import { boardwalkBowlUi } from '../../../packages/games/boardwalk-bowl/ui';
import { burrowBlastUi } from '../../../packages/games/burrow-blast/ui';
import { tugOfWarUi } from '../../../packages/games/tug-of-war/ui';
import { butterChurnUi } from '../../../packages/games/butter-churn/ui';
import { conductorUi } from '../../../packages/games/conductor/ui';
import { countUpUi } from '../../../packages/games/count-up/ui';
import { daydreamUi } from '../../../packages/games/daydream/ui';
import { fizzShakeUi } from '../../../packages/games/fizz-shake/ui';
import { goGoFreezeUi } from '../../../packages/games/go-go-freeze/ui';
import { heistUi } from '../../../packages/games/heist/ui';
import { jetskiDashUi } from '../../../packages/games/jetski-dash/ui';
import { paperPlanesUi } from '../../../packages/games/paper-planes/ui';
import { licenseToCrashUi } from '../../../packages/games/license-to-crash/ui';
import { liarsDiceUi } from '../../../packages/games/liars-dice/ui';
import { hotPotatoQuizUi } from '../../../packages/games/hot-potato-quiz/ui';
import { spyAmongUsUi } from '../../../packages/games/spy-among-us/ui';
import { hotSeatPollsUi } from '../../../packages/games/hot-seat-polls/ui';
import { passThePanicUi } from '../../../packages/games/pass-the-panic/ui';
import { peakPalsUi } from '../../../packages/games/peak-pals/ui';
import { memoryMatchUi } from '../../../packages/games/memory-match/ui';
import { puffPopUi } from '../../../packages/games/puff-pop/ui';
import { reactionDuelUi } from '../../../packages/games/reaction-duel/ui';
import { sketchAndGuessUi } from '../../../packages/games/sketch-and-guess/ui';
import { sardinesUi } from '../../../packages/games/sardines/ui';
import { starCrewUi } from '../../../packages/games/star-crew/ui';
import { auctionHouseUi } from '../../../packages/games/auction-house/ui';
import { starScoopUi } from '../../../packages/games/star-scoop/ui';
import { tapDerbyUi } from '../../../packages/games/tap-derby/ui';
import { thinIceUi } from '../../../packages/games/thin-ice/ui';
import { toyboxTussleUi } from '../../../packages/games/toybox-tussle/ui';
import { updraftUi } from '../../../packages/games/updraft/ui';
import { wordBombUi } from '../../../packages/games/word-bomb/ui';

/** The screens of every game, by game id. A new game adds one line here and one in `packages/games/index.ts`. */
export const GAME_UI: Record<string, GameUi> = {
  'reaction-duel': reactionDuelUi as GameUi,
  'sketch-and-guess': sketchAndGuessUi as GameUi,
  'tap-derby': tapDerbyUi as GameUi,
  'butter-churn': butterChurnUi as GameUi,
  'tug-of-war': tugOfWarUi as GameUi,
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
  'paper-planes': paperPlanesUi as GameUi,
  'boardwalk-bowl': boardwalkBowlUi as GameUi,
  'thin-ice': thinIceUi as GameUi,
  'star-crew': starCrewUi as GameUi,
  'hot-potato-quiz': hotPotatoQuizUi as GameUi,
  conductor: conductorUi as GameUi,
  'auction-house': auctionHouseUi as GameUi,
  'spy-among-us': spyAmongUsUi as GameUi,
  sardines: sardinesUi as GameUi,
  heist: heistUi as GameUi,
};
