import gold from './assets/gold.svg';
import planet from './assets/planet.svg';
import rock from './assets/rock.svg';
import ship from './assets/ship.svg';
import sky from './assets/sky.svg';
import star from './assets/star.svg';
import type { Kind } from './logic';

/** Every image the scene draws. Sprites are square and face up; `sky` tiles. */
export const SPRITES = { ship, planet, sky } as const;
export const DROP_SPRITES: Record<Kind, string> = { star, gold, rock };
