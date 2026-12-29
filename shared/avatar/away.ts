import { Art, CELL, INK } from './pixel';

/** The badge's top-left corner in the sprite cell: the top-right corner of the standing character's square. */
const BADGE_X = 46;
const BADGE_Y = 17;
const BADGE = [
  '.#########.',
  '#ooooooooo#',
  '#o#######o#',
  '#o#######o#',
  '#oooo###oo#',
  '#ooo###ooo#',
  '#oo###oooo#',
  '#o#######o#',
  '#o#######o#',
  '#ooooooooo#',
  '###########',
  '.#########.',
];
const BADGE_COLORS = { '#': INK, o: '#ff9d92' };

/** Dusk violet from ink to pale, by how light a colour is: the character with its colour drained. */
const DARK = [0x1b, 0x0d, 0x3c];
const PALE = [0xd9, 0xcd, 0xf2];
function drained(packed: number): number {
  const light = (0.3 * (packed & 255) + 0.59 * ((packed >> 8) & 255) + 0.11 * ((packed >> 16) & 255)) / 255;
  const [r, g, b] = DARK.map((dark, i) => Math.round(dark + (PALE[i]! - dark) * light)) as [number, number, number];
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/**
 * A frame as it looks while its player's phone is away: colour drained, with the away badge in the top-right corner.
 * The console applies it to every avatar a game draws, so "away" reads the same in every game.
 */
export function awayArt(art: Art): Art {
  const away = new Art();
  for (let i = 0; i < CELL * CELL; i++) away.pixels[i] = art.pixels[i] ? drained(art.pixels[i]!) : 0;
  away.origin(0, 0);
  away.stamp(BADGE_X, BADGE_Y, BADGE, BADGE_COLORS);
  return away;
}
