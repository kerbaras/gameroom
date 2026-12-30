import type { GameCard } from '../../../packages/engine/game-sdk';
import { GAMES } from 'virtual:game-catalog';

export { GAMES };

export const gameById = (id: string): GameCard | undefined => GAMES.find((g) => g.id === id);
