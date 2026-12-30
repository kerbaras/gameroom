declare module 'virtual:game-catalog' {
  import type { GameCard } from '../../../packages/engine/game-sdk';

  /** Every game, in menu order. Built by `apps/web/game-catalog.ts`. */
  export const GAMES: readonly GameCard[];
}
