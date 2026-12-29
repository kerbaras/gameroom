/**
 * The TV scene's sprites, from the PNGs in `assets/` (see `CREDITS`):
 *   character-<n>-<pose>.png   one contestant per <n> (0, 1, 2…), in each pose: idle, think, cheer
 * Adding a character is dropping in its three files; a contestant with no sprite gets a drawn stand-in.
 */
const files = import.meta.glob<string>('./assets/*.png', { eager: true, query: '?url', import: 'default' });
const art = (name: string): string | undefined => files[`./assets/${name}.png`];

export type Pose = 'idle' | 'think' | 'cheer';

const cast = new Set(Object.keys(files).flatMap((f) => /character-(\d+)-idle\.png$/.exec(f)?.[1] ?? [])).size;

/** The sprite for the contestant on podium `seat`; characters repeat when there are more players than characters. */
export const character = (seat: number, pose: Pose): string | undefined =>
  cast > 0 ? (art(`character-${seat % cast}-${pose}`) ?? art(`character-${seat % cast}-idle`)) : undefined;
