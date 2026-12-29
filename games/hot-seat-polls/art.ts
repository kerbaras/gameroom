/**
 * The contestants, from the PNGs in `assets/` (see `CREDITS`): `character-<n>-<pose>.png`, one character per <n>
 * (0, 1, 2…) in each pose. Adding a character is dropping in its three files. The scenery is placed from the CSS.
 */
const files = import.meta.glob<string>('./assets/character-*.png', { eager: true, query: '?url', import: 'default' });

export type Pose = 'idle' | 'think' | 'cheer';

const cast = Object.keys(files).filter((file) => file.endsWith('-idle.png')).length;

/** Whether podium `seat` is past the last character, so it gets one of them again in a second colourway. */
export const recoloured = (seat: number): boolean => seat >= cast;

/**
 * The sprite for the contestant on podium `seat`. Podiums past the cast reuse it from the end (the zombie, then the
 * robot), the characters that still look right in another colour.
 */
export const character = (seat: number, pose: Pose): string =>
  files[`./assets/character-${recoloured(seat) ? cast - 1 - (seat % cast) : seat}-${pose}.png`]!;
