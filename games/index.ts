import type { GameDef } from '../shared/game-sdk';
import { countUp } from './count-up/logic';
import { liarsDice } from './liars-dice/logic';
import { hotSeatPolls } from './hot-seat-polls/logic';
import { memoryMatch } from './memory-match/logic';
import { reactionDuel } from './reaction-duel/logic';
import { sketchAndGuess } from './sketch-and-guess/logic';
import { starScoop } from './star-scoop/logic';
import { tapDerby } from './tap-derby/logic';

/** Every game the server can run, in menu order. A new game adds one line here and one in `client/games.ts`. */
export const GAMES: readonly GameDef[] = [
  reactionDuel as GameDef,
  sketchAndGuess as GameDef,
  tapDerby as GameDef,
  memoryMatch as GameDef,
  liarsDice as GameDef,
  hotSeatPolls as GameDef,
  starScoop as GameDef,
  countUp as GameDef,
];

export const gameById = (id: string): GameDef | undefined => GAMES.find((g) => g.id === id);
