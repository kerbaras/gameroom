/**
 * The TV scene's sprites. Drop PNGs into `assets/` under these names and they appear; no code change needed:
 *   character-<n>-<pose>.png   one contestant per <n> (0, 1, 2…), in each pose: idle, think, cheer
 *   emote-thinking.png         bubble over a contestant who has not voted yet
 *   emote-voted.png            bubble once their vote is in
 * Any slot without a file falls back to a drawn stand-in. Record every pack used in `CREDITS`.
 */
const files = import.meta.glob<string>('./assets/*.png', { eager: true, query: '?url', import: 'default' });
const art = (name: string): string | undefined => files[`./assets/${name}.png`];

export type Pose = 'idle' | 'think' | 'cheer';

const cast = new Set(Object.keys(files).flatMap((f) => /character-(\d+)-idle\.png$/.exec(f)?.[1] ?? [])).size;

/** The sprite for the contestant on podium `seat`; characters repeat when there are more players than characters. */
export const character = (seat: number, pose: Pose): string | undefined =>
  cast > 0 ? (art(`character-${seat % cast}-${pose}`) ?? art(`character-${seat % cast}-idle`)) : undefined;

export const emote = (name: 'thinking' | 'voted'): string | undefined => art(`emote-${name}`);
