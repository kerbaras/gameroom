/**
 * Sprite slots for the TV scene. Drop a PNG, WebP or SVG with a slot's name into `art/` and the scene
 * draws it in place of the built-in vector drawing; record its pack and licence in `CREDITS.md`.
 *
 * - `runner-<1..5>-<idle|run-a|run-b|caught|cheer>`: one set per runner skin, square, facing right
 * - `hills`: a strip that tiles sideways along the horizon
 * - `flag`: the finish flag
 */
const files = import.meta.glob<string>('./art/*.{png,webp,svg}', { eager: true, query: '?url', import: 'default' });

const bySlot = new Map(Object.entries(files).map(([path, url]) => [path.replace(/^.*\/|\.\w+$/g, ''), url]));

export const sprite = (slot: string): string | undefined => bySlot.get(slot);

/** How many runner skins have been dropped in; 0 means the built-in runner is drawn. */
export const SKINS = [1, 2, 3, 4, 5].filter((n) => bySlot.has(`runner-${n}-idle`)).length;
