/**
 * The contestants, from the PNGs in `assets/` (see `CREDITS`): `character-<n>-<pose>.png`, one character per <n>
 * (0, 1, 2…) in each pose. Adding a character is dropping in its three files. The scenery is placed from the CSS.
 */
const files = import.meta.glob<string>('./assets/character-*.png', { eager: true, query: '?url', import: 'default' });

export type Pose = 'idle' | 'think' | 'cheer';

const cast = Object.keys(files).filter((file) => file.endsWith('-idle.png')).length;

/** The sprite for the contestant on podium `seat`; characters repeat when there are more players than characters. */
export const character = (seat: number, pose: Pose): string => files[`./assets/character-${seat % cast}-${pose}.png`]!;
