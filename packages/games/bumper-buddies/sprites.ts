/**
 * The Sunset Club kit sheets this game ships, copied from `dist/kit` (see `CREDITS.md`), and where each sprite sits
 * on them. The numbers are the ones in the JSON file beside each sheet.
 */
const urls = import.meta.glob<string>('./art/*.png', { eager: true, query: '?url', import: 'default' });

const images = new Map<string, HTMLImageElement>();
for (const [path, url] of Object.entries(urls)) {
  const image = new Image();
  image.src = url;
  images.set(path.slice('./art/'.length, -'.png'.length), image);
}

function sheet(name: string): HTMLImageElement | undefined {
  const image = images.get(name);
  return image?.complete && image.naturalWidth > 0 ? image : undefined;
}

/** True once every sheet can be drawn. */
export const ready = (): boolean => [...images.keys()].every(sheet);

type Paint = CanvasRenderingContext2D;

/** Terrain: 32 px tiles, a row per material, a column per mask of the sides that touch the same material. */
export const TILE = 32;
const MATERIALS = { dunes: 2, timber: 8, lagoon: 10 };
export type Material = keyof typeof MATERIALS;
export const NORTH = 1;
export const EAST = 2;
export const SOUTH = 4;
export const WEST = 8;

/** One tile with its top left corner at (`x`, `y`); `variant` 0 to 3 picks one of the four drawings of it. */
export function tile(g: Paint, material: Material, mask: number, variant: number, x: number, y: number): void {
  const image = sheet(`top-${variant & 3}`);
  if (image) g.drawImage(image, mask * TILE, MATERIALS[material] * TILE, TILE, TILE, x, y, TILE, TILE);
}

/** One tile as an image address, for CSS to repeat; `done` gets it once the sheet has loaded. */
export function tileUrl(material: Material, mask: number, done: (url: string) => void): () => void {
  const image = images.get('top-0')!;
  const cut = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = TILE;
    tile(canvas.getContext('2d')!, material, mask, 0, 0, 0);
    done(canvas.toDataURL());
  };
  if (sheet('top-0')) cut();
  else image.addEventListener('load', cut);
  return () => image.removeEventListener('load', cut);
}

/** Fixtures: eight looping frames each, standing on (`x`, `y`). */
const FIXTURES = { palm: 18, rock: 21, coral: 24, reed: 25, buoy: 27 };
export type Fixture = keyof typeof FIXTURES;
const FIXTURE = { w: 80, h: 96, px: 40, py: 80, columns: 16, frames: 8, ms: 130 };

export function fixture(g: Paint, name: Fixture, x: number, y: number, ms: number): void {
  const image = sheet('props');
  if (!image) return;
  const at = FIXTURES[name] * FIXTURE.frames + (Math.floor(ms / FIXTURE.ms) % FIXTURE.frames);
  const [sx, sy] = [(at % FIXTURE.columns) * FIXTURE.w, Math.floor(at / FIXTURE.columns) * FIXTURE.h];
  g.drawImage(image, sx, sy, FIXTURE.w, FIXTURE.h, Math.round(x) - FIXTURE.px, Math.round(y) - FIXTURE.py, FIXTURE.w, FIXTURE.h);
}

/** Fish, in their swim loop. The sheets face right; `left` mirrors them. */
export type Fish = 'koi' | 'puffer' | 'reefShark';
const SWIM = { cell: 72, px: 36, py: 44, columns: 18, start: 145, frames: 6, ms: 128 };

export function fish(g: Paint, name: Fish, x: number, y: number, ms: number, left: boolean): void {
  const image = sheet(name);
  if (!image) return;
  const at = SWIM.start + (Math.floor(ms / SWIM.ms) % SWIM.frames);
  const [sx, sy] = [(at % SWIM.columns) * SWIM.cell, Math.floor(at / SWIM.columns) * SWIM.cell];
  g.save();
  g.translate(Math.round(x), Math.round(y));
  if (left) g.scale(-1, 1);
  g.drawImage(image, sx, sy, SWIM.cell, SWIM.cell, -SWIM.px, -SWIM.py, SWIM.cell, SWIM.cell);
  g.restore();
}
