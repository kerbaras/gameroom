import type { Plugin } from 'vite';
import type { GameCard } from '../../packages/engine/game-sdk';
import { GAMES } from '../../packages/games';

const ID = 'virtual:game-catalog';

/**
 * Gives the pages `virtual:game-catalog`: what the console shows of every game, read from the registry when the client
 * is built. The pages list games from it, so no game's logic or screens are in the file every TV and phone starts with.
 */
export const gameCatalog = (): Plugin => ({
  name: 'game-catalog',
  resolveId: (id) => (id === ID ? `\0${ID}` : undefined),
  load(id) {
    if (id !== `\0${ID}`) return undefined;
    const cards = GAMES.map(
      ({ id, name, blurb, minPlayers, maxPlayers, controls }): GameCard => ({ id, name, blurb, minPlayers, maxPlayers, controls }),
    );
    return `export const GAMES = ${JSON.stringify(cards)};`;
  },
});
