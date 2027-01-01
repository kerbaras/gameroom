/**
 * The game's art: sheets copied from the Sunset Club sprite kit (see `CREDITS`), by file name without extension, and
 * the part of the kit's notes beside those sheets (the JSON in `dist/kit`) that they are read by.
 */
const urls = import.meta.glob<string>('./art/*.png', { eager: true, query: '?url', import: 'default' });

const images = new Map<string, HTMLImageElement>();
for (const [path, url] of Object.entries(urls)) {
  const image = new Image();
  image.src = url;
  images.set(path.slice('./art/'.length, path.lastIndexOf('.')), image);
}

/** Settles once every sheet has loaded, or failed to. */
export const sheetsReady: Promise<unknown> = Promise.allSettled([...images.values()].map((image) => image.decode()));

/** The sheet called `name`, once it has loaded. */
export function sheet(name: string): HTMLImageElement | undefined {
  const image = images.get(name);
  return image?.complete && image.naturalWidth > 0 ? image : undefined;
}

export type Rect = readonly [x: number, y: number, w: number, h: number];
const cellAt = (index: number, columns: number, w: number, h: number): Rect => [(index % columns) * w, Math.floor(index / columns) * h, w, h];

/** The side of a terrain tile, in kit pixels. Everything on the lake is drawn at the scale that fits a tile. */
export const TILE = 32;
const MATERIALS = ['meadow', 'frost', 'dunes', 'orchard', 'copper', 'moon', 'dungeon', 'deck', 'timber', 'moss', 'lagoon', 'magma'];
/**
 * A top-down tile of `material`. `mask` says which neighbours are the same material: 1 north, 2 east, 4 south,
 * 8 west. The four terrain sheets are the same tiles in four variants, which is how the kit animates water.
 */
export const tile = (material: 'frost' | 'lagoon', mask: number): Rect => cellAt(MATERIALS.indexOf(material) * 16 + mask, 16, TILE, TILE);
export const WATER_SHEETS = ['terrain-top', 'terrain-top-1', 'terrain-top-2', 'terrain-top-3'] as const;

const FIXTURES = { rock: 168, cloud: 208, snowPine: 232 };
export type Fixture = keyof typeof FIXTURES;
/** The kit's terrain fixtures: 80 × 96 cells standing on `fixture.pivot`, eight frames each. */
export const fixture = {
  pivot: [40, 80] as const,
  cell: (name: Fixture, ms: number): Rect => cellAt(FIXTURES[name] + (Math.floor(ms / 130) % 8), 16, 80, 96),
};

const BLOCK = { swim: { start: 145, count: 6, duration: 768 }, lose: { start: 319, count: 5, duration: 1140 } };
/** The kit's ice block: 72 × 72 cells with its foot at `iceBlock.pivot`, bobbing in water or cracked through. */
export const iceBlock = {
  pivot: [36, 60] as const,
  cell(clip: keyof typeof BLOCK, ms: number): Rect {
    const { start, count, duration } = BLOCK[clip];
    return cellAt(start + (Math.floor((ms / duration) * count) % count), 18, 72, 72);
  },
};

/** Where a floe splits: the first crack runs top to bottom, the second across. In tile pixels. */
const ZIG = [0, 1, 2, 2, 1, 0, -1, -2, -2, -1];
const CRACKS: Array<Array<[number, number]>> = [
  Array.from({ length: 24 }, (_, i) => [15 + ZIG[i % ZIG.length]!, 4 + i]),
  Array.from({ length: 24 }, (_, i) => [4 + i, 16 + ZIG[(i + 3) % ZIG.length]!]),
];
const floes: HTMLCanvasElement[] = [];
/** How much of the lake shows through thin ice. */
const THIN = 0.38;
/**
 * One tile of the rink, a floe of the kit's frost with 0, 1 or 2 cracks across it. A `thin` one lets the water
 * under it show through everywhere but its rim.
 */
export function floe(cracks: number, thin = false): HTMLCanvasElement | undefined {
  const drawn = Math.min(Math.max(cracks, 0), CRACKS.length);
  const n = drawn + (thin ? CRACKS.length + 1 : 0);
  const frost = sheet('terrain-top');
  if (!frost) return undefined;
  if (!floes[n]) {
    const c = document.createElement('canvas');
    c.width = c.height = TILE;
    const g = c.getContext('2d')!;
    g.drawImage(frost, ...tile('frost', 0), 0, 0, TILE, TILE);
    if (thin) {
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = `rgb(0 0 0 / ${THIN})`;
      g.fillRect(3, 3, TILE - 6, TILE - 6);
      g.globalCompositeOperation = 'source-over';
    }
    for (const crack of CRACKS.slice(0, drawn)) {
      // The kit's frost ink, with its rim light on the far side.
      for (const [colour, dx] of [['#ffffff', 1], ['#353c94', 0]] as const) {
        g.fillStyle = colour;
        for (const [x, y] of crack) g.fillRect(x + dx, y, 1, 1);
      }
    }
    floes[n] = c;
  }
  return floes[n];
}

const quarters = new Map<string, HTMLCanvasElement>();
/** One quarter of a floe, for the pieces it breaks into: `qx` and `qy` are 0 or 1, from its top left. */
export function floeQuarter(cracks: number, thin: boolean, qx: 0 | 1, qy: 0 | 1): HTMLCanvasElement | undefined {
  const whole = floe(cracks, thin);
  if (!whole) return undefined;
  const key = `${cracks}:${thin}:${qx}:${qy}`;
  let quarter = quarters.get(key);
  if (!quarter) {
    quarter = document.createElement('canvas');
    quarter.width = quarter.height = TILE / 2;
    quarter.getContext('2d')!.drawImage(whole, (-qx * TILE) / 2, (-qy * TILE) / 2);
    quarters.set(key, quarter);
  }
  return quarter;
}
