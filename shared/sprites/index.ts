import { fxClips, fxNames, type FxName } from './fx';
import { cues, props, type Item } from './items';

export { effect } from './fx';
export { item, cues, props, type Item } from './items';

/**
 * The console's sprites besides the avatars, from the same Sunset Club kit: effects (a puff of dust, a splash, a
 * burst), props (a coin, a trophy, a glove) and the cues that show a phone gesture. Like the avatars they are drawn by
 * code into a `CELL` × `CELL` cell, here with the pivot in the middle, at (`X`, `X`).
 */
export const effects = fxNames;
export type Effect = FxName;
export type Prop = (typeof props)[number];
export type Cue = (typeof cues)[number];

export interface Clip {
  loop: boolean;
  frames: { ms: number }[];
}

/** Each effect's timing, ten frames. One-shots (`loop` false) are played once and removed. */
export const effectClips: Record<Effect, Clip> = fxClips;

const ITEM_FRAMES = 8;
const itemMs = (name: Item) => (name === 'stoplight' ? 300 : name === 'wings' ? 64 : 105);

/** A prop's or cue's timing: eight frames, looping. The stoplight spends two frames on each lamp and two dark. */
export const itemClip = (name: Item): Clip => ({
  loop: true,
  frames: Array.from({ length: ITEM_FRAMES }, () => ({ ms: itemMs(name) })),
});
