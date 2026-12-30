import { useEffect, useState, type CSSProperties } from 'react';
import { kit } from './kit';

/**
 * The game's art: sheets copied from the Sunset Club sprite kit (see `CREDITS`), by file name without extension.
 * `kit.ts` is the part of the kit's own notes these sheets are read by.
 */
const urls = import.meta.glob<string>('./art/*.png', { eager: true, query: '?url', import: 'default' });
export const sheetUrl = (name: string): string => urls[`./art/${name}.png`]!;

const images = new Map<string, HTMLImageElement>();
/** The sheet called `name`, once it has loaded. */
export function sheet(name: string): HTMLImageElement | undefined {
  let image = images.get(name);
  if (!image) {
    image = new Image();
    image.src = sheetUrl(name);
    images.set(name, image);
  }
  return image.complete && image.naturalWidth > 0 ? image : undefined;
}

export type Rect = readonly [x: number, y: number, w: number, h: number];
const cellAt = (index: number, columns: number, [w, h]: readonly [number, number]): Rect => [(index % columns) * w, Math.floor(index / columns) * h, w, h];

export type RoadStyle = (typeof kit.roads.styles)[number];
/** A road tile. `mask` says which sides the road leaves by: 1 north, 2 east, 4 south, 8 west. */
export const roadTile = (style: RoadStyle, lanes: number, mask: number): Rect =>
  cellAt(kit.roads.styles.indexOf(style) * 64 + (lanes - 1) * 16 + mask, kit.roads.columns, kit.roads.cell);

export type Material = (typeof kit.terrain.materials)[number];
/** A ground tile seen from above. `mask` says which neighbours are the same material, by the same sides as a road. */
export const groundTile = (material: Material, mask: number): Rect =>
  cellAt(kit.terrain.materials.indexOf(material) * kit.terrain.columns + mask, kit.terrain.columns, kit.terrain.cell);
/** The four terrain sheets are the same tiles in four variants: that is how the kit varies grass and animates water. */
export const groundSheet = (variant: number) => sheet(variant % 4 ? `terrain-top-${variant % 4}` : 'terrain-top');

export type Fixture = keyof typeof kit.fixtures.clips;
/** The kit's map fixtures (trees, the crate, the finish): cells standing on `fixtures.pivot`. */
export const fixtures = {
  pivot: kit.fixtures.pivot,
  cell(name: Fixture, ms: number): Rect {
    const { start, count, ms: each } = kit.fixtures.clips[name];
    return cellAt(start + (Math.floor(ms / each) % count), kit.fixtures.columns, kit.fixtures.cell);
  },
};

/** The kit's creatures: cells with the feet at `life.pivot`. */
export const life = {
  pivot: kit.life.pivot,
  cell(clip: keyof typeof kit.life.clips, ms: number): Rect {
    const { start, count, duration } = kit.life.clips[clip];
    return cellAt(start + (Math.floor((ms / duration) * count) % count), kit.life.columns, kit.life.cell);
  },
};

export type Model = 'rallyCar' | 'kart';
export type View = (typeof kit.rallyCar.views)[number];
/** The view of a car heading `a` (0 points right, a quarter turn points down the screen). `was` wins a close call. */
export function viewOf(a: number, was?: View): View {
  const [x, y] = [Math.cos(a), Math.sin(a)];
  const side = was === 'left' || was === 'right';
  if (Math.abs(x) * (side ? 1.25 : 1) > Math.abs(y) * (was && !side ? 1.25 : 1)) return x > 0 ? 'right' : 'left';
  return y > 0 ? 'front' : 'back';
}
/** The cell of a car sheet for a view and one of its eight frames, and where that frame seats the crew. */
export function carFrame(model: Model, view: View, frame: number) {
  const index = kit[model].views.indexOf(view) * kit[model].columns + (frame % kit[model].columns);
  return { index, seats: kit[model].frames[index]! as ReadonlyArray<readonly [x: number, y: number, scale: number]> };
}
/** CSS that shows cell `index` of a car sheet in a box of the cell's shape. */
export const carCell = (model: Model, url: string, index: number): CSSProperties => {
  const { columns, views } = kit[model];
  return {
    backgroundImage: `url(${url})`,
    backgroundSize: `${columns * 100}% ${views.length * 100}%`,
    backgroundPosition: `${((index % columns) / (columns - 1)) * 100}% ${(Math.floor(index / columns) / (views.length - 1)) * 100}%`,
  };
};

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i]! - v) * t));
const painted = new Map<string, Promise<string>>();

/** A car sheet with the kit's paint swapped for a player's colour, its shade and its shine. */
function paint(name: string, colour: string): Promise<string> {
  const key = name + colour;
  let done = painted.get(key);
  if (!done) {
    const image = new Image();
    image.src = sheetUrl(name);
    done = image.decode().then(() => {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const c = canvas.getContext('2d')!;
      c.drawImage(image, 0, 0);
      const pixels = c.getImageData(0, 0, canvas.width, canvas.height);
      const to = rgb(colour);
      const swaps = [to, mix(to, rgb('#1b0d3c'), 0.38), mix(to, rgb('#ffffff'), 0.45)].map((next, i) => [rgb(kit.paint[i]!), next] as const);
      for (let i = 0; i < pixels.data.length; i += 4) {
        const swap = swaps.find(([from]) => from[0] === pixels.data[i] && from[1] === pixels.data[i + 1] && from[2] === pixels.data[i + 2]);
        if (swap) pixels.data.set(swap[1], i);
      }
      c.putImageData(pixels, 0, 0);
      return canvas.toDataURL();
    });
    painted.set(key, done);
  }
  return done;
}

/** The sheet `name` in a player's colour; the kit's own paint until that is ready. */
export function usePainted(name: string, colour: string): string {
  const [url, setUrl] = useState(sheetUrl(name));
  useEffect(() => {
    let live = true;
    if (/^#[0-9a-f]{6}$/i.test(colour)) paint(name, colour).then((next) => live && setUrl(next), () => undefined);
    return () => {
      live = false;
    };
  }, [name, colour]);
  return url;
}
