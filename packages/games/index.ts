import type { GameDef } from '@tapup/engine/game-sdk';
import { bluffIt } from './bluff-it/logic';
import { bumperBuddies } from './bumper-buddies/logic';
import { boardwalkBowl } from './boardwalk-bowl/logic';
import { burrowBlast } from './burrow-blast/logic';
import { tugOfWar } from './tug-of-war/logic';
import { butterChurn } from './butter-churn/logic';
import { conductor } from './conductor/logic';
import { countUp } from './count-up/logic';
import { daydream } from './daydream/logic';
import { fizzShake } from './fizz-shake/logic';
import { goGoFreeze } from './go-go-freeze/logic';
import { heist } from './heist/logic';
import { jetskiDash } from './jetski-dash/logic';
import { paperPlanes } from './paper-planes/logic';
import { liarsDice } from './liars-dice/logic';
import { licenseToCrash } from './license-to-crash/logic';
import { hotPotatoQuiz } from './hot-potato-quiz/logic';
import { spyAmongUs } from './spy-among-us/logic';
import { hotSeatPolls } from './hot-seat-polls/logic';
import { passThePanic } from './pass-the-panic/logic';
import { peakPals } from './peak-pals/logic';
import { memoryMatch } from './memory-match/logic';
import { puffPop } from './puff-pop/logic';
import { reactionDuel } from './reaction-duel/logic';
import { sketchAndGuess } from './sketch-and-guess/logic';
import { sardines } from './sardines/logic';
import { starCrew } from './star-crew/logic';
import { auctionHouse } from './auction-house/logic';
import { starScoop } from './star-scoop/logic';
import { tapDerby } from './tap-derby/logic';
import { thinIce } from './thin-ice/logic';
import { toyboxTussle } from './toybox-tussle/logic';
import { updraft } from './updraft/logic';
import { wordBomb } from './word-bomb/logic';

/** Every game the server can run, in menu order. A new game adds one line here and one in `apps/web/src/games.ts`. */
export const GAMES: readonly GameDef[] = [
  reactionDuel as GameDef,
  sketchAndGuess as GameDef,
  tapDerby as GameDef,
  butterChurn as GameDef,
  puffPop as GameDef,
  fizzShake as GameDef,
  goGoFreeze as GameDef,
  memoryMatch as GameDef,
  bluffIt as GameDef,
  wordBomb as GameDef,
  passThePanic as GameDef,
  daydream as GameDef,
  burrowBlast as GameDef,
  peakPals as GameDef,
  liarsDice as GameDef,
  hotSeatPolls as GameDef,
  starScoop as GameDef,
  countUp as GameDef,
  updraft as GameDef,
  toyboxTussle as GameDef,
  licenseToCrash as GameDef,
  bumperBuddies as GameDef,
  jetskiDash as GameDef,
  paperPlanes as GameDef,
  boardwalkBowl as GameDef,
  thinIce as GameDef,
  starCrew as GameDef,
  hotPotatoQuiz as GameDef,
  tugOfWar as GameDef,
  conductor as GameDef,
  auctionHouse as GameDef,
  spyAmongUs as GameDef,
  sardines as GameDef,
  heist as GameDef,
];

export const gameById = (id: string): GameDef | undefined => GAMES.find((g) => g.id === id);
