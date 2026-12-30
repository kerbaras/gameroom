import { useEffect, useState, type CSSProperties } from 'react';
import { colors } from '@tapup/engine/avatar';

/** The game's art: sheets copied from the Sunset Club sprite kit (see `CREDITS.md`), by file name without extension. */
const urls = import.meta.glob<string>('./art/*.png', { eager: true, query: '?url', import: 'default' });
const url = (name: string) => urls[`./art/${name}.png`]!;

export const SKY = url('sky');

/**
 * The part of the kit's own notes (the JSON beside each sheet in `dist/kit`) that the sheets are read by: cell sizes,
 * pivots, clips, and where the starfighter seats its pilot in each of its eight bobbing frames.
 */
const kit = {
  starfighter: { cell: [224, 112], columns: 8, rows: 4, frontView: 2, frameMs: 100, pivot: [112, 96], seat: [112, 73], bob: [0, 1, 2, 1, 0, -1, -2, -1], paint: ['#ff4857', '#af204c', '#ff9981'] },
  life: { cell: [72, 72], columns: 18, rows: 18, pivot: [36, 60], idle: { start: 0, count: 10, duration: 2885 } },
  fixtures: { cell: [80, 96], columns: 16, rows: 16, pivot: [40, 80], frames: 8, frameMs: 130, start: { rock: 168, lantern: 240, oreVein: 120 } },
  terrain: { cell: [32, 32], columns: 16, materials: ['meadow', 'frost', 'dunes', 'orchard', 'copper', 'moon', 'dungeon', 'deck', 'timber', 'moss', 'lagoon', 'magma'] },
} as const;

interface Sheet {
  cell: readonly [number, number];
  columns: number;
  rows: number;
}
/** The style that shows cell `index` of `sheet` in a box with the cell's proportions. */
function cellOf(name: string, sheet: Sheet, index: number): CSSProperties {
  const column = index % sheet.columns;
  const row = Math.floor(index / sheet.columns);
  return {
    backgroundImage: `url("${url(name)}")`,
    backgroundSize: `${sheet.columns * 100}% ${sheet.rows * 100}%`,
    backgroundPosition: `${(column / (sheet.columns - 1)) * 100}% ${(row / (sheet.rows - 1)) * 100}%`,
  };
}

export type Creature = 'boulder' | 'crystal';
/** The kit's boulder or crystal at `ms`: a 72 × 72 cell standing on its pivot, (36, 60). */
export function creature(name: Creature, ms: number): CSSProperties {
  const { start, count, duration } = kit.life.idle;
  return cellOf(name, kit.life, start + (Math.floor((ms / duration) * count) % count));
}

export type Fixture = keyof typeof kit.fixtures.start;
/** A terrain fixture of the kit at `ms`: an 80 × 96 cell standing on its pivot, (40, 80). */
export function fixture(name: Fixture, ms: number): CSSProperties {
  return cellOf('terrain-props', kit.fixtures, kit.fixtures.start[name] + (Math.floor(ms / kit.fixtures.frameMs) % kit.fixtures.frames));
}

/** Which of the starfighter's eight frames shows at `ms`, and how many pixels its pilot's seat has sunk in it. */
export function shipFrame(ms: number): { frame: number; bob: number } {
  const frame = Math.floor(ms / kit.starfighter.frameMs) % kit.starfighter.columns;
  return { frame, bob: kit.starfighter.bob[frame]! };
}

const images = new Map<string, Promise<HTMLImageElement>>();
function image(name: string): Promise<HTMLImageElement> {
  let loading = images.get(name);
  if (!loading) {
    const img = new Image();
    img.src = url(name);
    loading = img.decode().then(() => img);
    images.set(name, loading);
  }
  return loading;
}

const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/** A piece of a sheet as an image of its own, with the colours in `swap` replaced. */
function cut(img: HTMLImageElement, [x, y, w, h]: readonly number[], swap: ReadonlyArray<readonly [from: string, to: string]> = []): string {
  const canvas = document.createElement('canvas');
  canvas.width = w!;
  canvas.height = h!;
  const pen = canvas.getContext('2d')!;
  pen.drawImage(img, x!, y!, w!, h!, 0, 0, w!, h!);
  if (swap.length) {
    const pairs = swap.map(([from, to]) => [rgb(from), rgb(to)] as const);
    const data = pen.getImageData(0, 0, w!, h!);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const pair = pairs.find(([from]) => px[i] === from[0] && px[i + 1] === from[1] && px[i + 2] === from[2]);
      if (pair) px.set(pair[1], i);
    }
    pen.putImageData(data, 0, 0);
  }
  return canvas.toDataURL();
}

const made = new Map<string, unknown>();
/** What `make` draws, once its sheets have loaded; drawn once per `key`. */
function useArt<T>(key: string, make: () => Promise<T>): T | undefined {
  const [art, setArt] = useState(() => made.get(key) as T | undefined);
  useEffect(() => {
    if (made.has(key)) return setArt(made.get(key) as T);
    let live = true;
    void make().then((drawn) => {
      made.set(key, drawn);
      if (live) setArt(drawn);
    });
    return () => {
      live = false;
    };
    // `make` draws the same thing for the same `key`.
  }, [key]);
  return art;
}

/**
 * The kit's starfighter seen from the front, in the paint of avatar colour `color`: a strip of its eight frames for
 * the layer behind the pilot and one for the layer in front.
 */
export function useShip(color: number): { rear: string; front: string } | undefined {
  return useArt(`ship.${color}`, async () => {
    const { cell, columns, frontView, paint } = kit.starfighter;
    const row = [0, frontView * cell[1], columns * cell[0], cell[1]];
    const swap = paint.map((from, i) => [from, colors[color]![i + 1]!] as const);
    const [rear, front] = await Promise.all([image('starfighter-rear'), image('starfighter-front')]);
    return { rear: cut(rear, row, swap), front: cut(front, row, swap) };
  });
}

/** The kit's moon tiles, seen from the side: the surface tile and the tile under it, each with ground on both sides. */
export function useGround(): { top: string; under: string } | undefined {
  return useArt('ground', async () => {
    const { cell, columns, materials } = kit.terrain;
    const sheet = await image('terrain-side');
    // A tile's column says which neighbours are ground too: 1 above, 2 right, 4 below, 8 left.
    const tile = (mask: number) => cut(sheet, [(mask % columns) * cell[0], materials.indexOf('moon') * cell[1], ...cell]);
    return { top: tile(2 | 4 | 8), under: tile(15) };
  });
}
