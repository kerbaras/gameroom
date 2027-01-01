import { kit } from './kit';

/**
 * The game's art: sheets copied from the Sunset Club sprite kit (see `CREDITS`), by file name without extension.
 * `kit.ts` is the part of the kit's own notes these sheets are read by.
 */
const urls = import.meta.glob<string>('./art/*.png', { eager: true, query: '?url', import: 'default' });

const images = new Map<string, HTMLImageElement>();
for (const [path, url] of Object.entries(urls)) {
  const image = new Image();
  image.src = url;
  images.set(path.slice('./art/'.length, path.lastIndexOf('.')), image);
}

/** The sheet called `name`, once it has loaded. */
export function sheet(name: string): HTMLImageElement | undefined {
  const image = images.get(name);
  return image?.complete && image.naturalWidth > 0 ? image : undefined;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const repainted = new Map<string, HTMLCanvasElement>();
/** The sheet called `name` with each colour of `from` swapped for the one at the same place in `to`, once it has loaded. */
export function painted(name: string, from: readonly string[], to: readonly string[]): HTMLCanvasElement | undefined {
  const key = `${name}:${to.join()}`;
  const done = repainted.get(key);
  if (done) return done;
  const image = sheet(name);
  if (!image) return undefined;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
  const g = canvas.getContext('2d')!;
  g.drawImage(image, 0, 0);
  const pixels = g.getImageData(0, 0, canvas.width, canvas.height);
  const swaps = from.map((hex, i) => [rgb(hex), rgb(to[i]!)] as const);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const swap = swaps.find(([[r, g, b]]) => pixels.data[i] === r && pixels.data[i + 1] === g && pixels.data[i + 2] === b);
    if (swap) pixels.data.set(swap[1], i);
  }
  g.putImageData(pixels, 0, 0);
  repainted.set(key, canvas);
  return canvas;
}

export type Rect = readonly [x: number, y: number, w: number, h: number];
const cellAt = (index: number, columns: number, [w, h]: readonly number[]): Rect => [(index % columns) * w!, Math.floor(index / columns) * h!, w!, h!];

/** The kit's creatures and obstacles: 72 × 72 cells with the feet at `life.pivot`. */
export const life = {
  clips: kit.life.clips,
  /** The cell of `clip` showing `ms` into it. */
  cell(clip: keyof typeof kit.life.clips, ms: number): Rect {
    const { start, count, duration } = kit.life.clips[clip];
    return cellAt(start + (Math.floor((ms / duration) * count) % count), kit.life.columns, kit.life.cell);
  },
};

const FRAMES = kit.dropship.columns;
/** The kit's dropship flying right: a layer behind its crew and one in front, in eight bobbing frames. */
export const dropship = {
  /** The paint the sheets come in (main, shade, highlight); each ship swaps it for its own livery. */
  paint: kit.dropship.paint,
  seats: kit.dropship.frames[0]!.seats.length,
  /** The cell at `ms`, with where each of the crew's feet go (and how big they are drawn) and where the wake leaves the hull. */
  frame(ms: number) {
    const index = Math.floor(ms / 100) % FRAMES;
    return { rect: cellAt(index, FRAMES, kit.dropship.cell), ...kit.dropship.frames[index]! };
  },
};

/** The kit's plasma blaster, held by its grip: eight frames of one shot, the fourth to the sixth being the kick. */
export const blaster = {
  origin: kit.blaster.origin,
  /** How far the muzzle is from the grip, and the angle it is at when the sheet is drawn unturned. */
  reach: Math.hypot(kit.blaster.tip[0]! - kit.blaster.origin[0]!, kit.blaster.tip[1]! - kit.blaster.origin[1]!),
  rest: Math.atan2(kit.blaster.tip[1]! - kit.blaster.origin[1]!, kit.blaster.tip[0]! - kit.blaster.origin[0]!),
  cell: (frame: number): Rect => cellAt(frame, 8, kit.blaster.cell),
};

/** The kit's projectiles (the plasma and the rocket): eight spinning frames around `shot.pivot`. */
export const shot = {
  pivot: kit.shot.pivot,
  /** The colour the plasma comes in; each ship's bolts swap it for its own. */
  paint: kit.plasma.paint,
  cell: (ms: number): Rect => cellAt(Math.floor(ms / kit.shot.ms) % 8, 8, kit.shot.cell),
};

export const TILE = kit.terrain.cell[0]!;
/**
 * A side-on tile of moon rock. `mask` says which neighbours are rock too: 1 above, 2 right, 4 below, 8 left.
 */
export const moonTile = (mask: number): Rect => cellAt(kit.terrain.materials.indexOf('moon') * kit.terrain.columns + mask, kit.terrain.columns, kit.terrain.cell);
