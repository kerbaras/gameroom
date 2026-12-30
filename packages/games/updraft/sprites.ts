/**
 * The game's art: sheets cut from the Sunset Club sprite kit (see `CREDITS`), by file name without extension, and the
 * cells in them. A kit pixel is a pixel of the scene's stage, like an avatar's.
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

export type Rect = readonly [x: number, y: number, w: number, h: number];

export const TILE = 32;
const MATERIALS = ['meadow', 'dunes', 'frost'] as const;
export type Material = (typeof MATERIALS)[number];
const VARIANTS = 4;
/**
 * A side-view tile of `material`, in one of four variants. `mask` says which neighbours are ground too: 1 north, 2 east,
 * 4 south, 8 west.
 */
export const tile = (material: Material, variant: number, mask: number): Rect => [
  mask * TILE,
  (MATERIALS.indexOf(material) * VARIANTS + variant) * TILE,
  TILE,
  TILE,
];

const FIXTURES = ['bush', 'flower', 'mushroom', 'cactus', 'rock', 'palm', 'snowPine', 'oreVein', 'lantern', 'finish'] as const;
export type Fixture = (typeof FIXTURES)[number];
/** Things that stand on the ground, on `pivot`: eight frames each. */
export const fixtures = {
  pivot: [40, 80] as const,
  cell: (name: Fixture, ms: number): Rect => [(Math.floor(ms / 130) % 8) * 80, FIXTURES.indexOf(name) * 96, 80, 96],
};

const BIRDS = ['bluebird', 'gull', 'bat'] as const;
export type Bird = (typeof BIRDS)[number];
const CLIPS = { idle: { start: 0, count: 10, ms: 288 }, flap: { start: 10, count: 6, ms: 72 } };
/** What perches on the spires, with its feet on `pivot`. */
export const birds = {
  pivot: [36, 60] as const,
  cell(name: Bird, clip: keyof typeof CLIPS, ms: number): Rect {
    const { start, count, ms: each } = CLIPS[clip];
    return [(start + (Math.floor(ms / each) % count)) * 72, BIRDS.indexOf(name) * 72, 72, 72];
  },
};
