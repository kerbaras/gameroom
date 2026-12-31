import { kit } from './kit';

/**
 * The game's art: sheets copied from the Sunset Club sprite kit (see `CREDITS`), by file name without extension.
 * `kit.ts` is the part of the kit's own notes these sheets are read by: cell sizes, pivots, clips, the jetski's seat.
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

type Rect = readonly [x: number, y: number, w: number, h: number];
const cellAt = (index: number, columns: number, [w, h]: readonly number[]): Rect => [(index % columns) * w!, Math.floor(index / columns) * h!, w!, h!];

/** The kit's creatures and obstacles: 72 × 72 cells with the feet at `life.pivot`. */
export const life = {
  pivot: kit.life.pivot as [number, number],
  /** The cell of `clip` showing `ms` into it. */
  cell(clip: keyof typeof kit.life.clips, ms: number): Rect {
    const { start, count, duration } = kit.life.clips[clip];
    return cellAt(start + (Math.floor((ms / duration) * count) % count), kit.life.columns, kit.life.cell);
  },
};

export type Fixture = keyof typeof kit.fixtures.clips;
/** The kit's terrain fixtures (trees, rocks, the buoy, the finish): 80 × 96 cells standing on `fixtures.pivot`. */
export const fixtures = {
  pivot: kit.fixtures.pivot as [number, number],
  cell(name: Fixture, ms: number): Rect {
    const { start, count, ms: each } = kit.fixtures.clips[name];
    return cellAt(start + (Math.floor(ms / each) % count), kit.fixtures.columns, kit.fixtures.cell);
  },
};

export const TILE = kit.terrain.cell[0]!;
export type Material = 'lagoon' | 'dunes' | 'meadow';
/**
 * A top-down tile of `material`. `mask` says which neighbours are the same material: 1 north, 2 east, 4 south,
 * 8 west. The four terrain sheets are the same tiles in four variants, which is how the kit animates water.
 */
export const tile = (material: Material, mask: number): Rect => cellAt(kit.terrain.materials.indexOf(material) * kit.terrain.columns + mask, kit.terrain.columns, kit.terrain.cell);
export const TILE_SHEETS = ['terrain-top', 'terrain-top-1', 'terrain-top-2', 'terrain-top-3'] as const;

export type View = 'right' | 'left' | 'front' | 'back';
const FRAMES = kit.jetski.columns;
/** The kit's jetski: a layer behind the rider and one in front, in four views of eight bobbing frames. */
export const jetski = {
  pivot: kit.jetski.pivot as [number, number],
  /** The paint the sheets come in (main, shade, highlight); a rider's jetski swaps it for their own colour. */
  paint: ['#ff4857', '#af204c', '#ff9981'] as const,
  /** The cell for `view` at `ms`, with where the rider's feet go and where the wake leaves the hull, in the cell. */
  frame(view: View, ms: number) {
    const index = kit.jetski.views.indexOf(view) * FRAMES + (Math.floor(ms / 100) % FRAMES);
    const { seat, wake } = kit.jetski.frames[index]!;
    return { rect: cellAt(index, FRAMES, kit.jetski.cell), seat: seat as [number, number], wake: wake as [number, number] };
  },
};
