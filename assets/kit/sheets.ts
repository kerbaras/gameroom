import {
  actions, animals, CELL, character, clips, colors, cues, duration, effect, extras, fxClips, fxNames, item, itemNames, outfits,
  props, X, Y,
} from './sprites';
import {
  createField, createMap, creatureSheet, fieldView, gearNames, kitSheet, landscapeSheet, lifeNames, looks, scene,
  species, vehicleSheet, vehicles, worlds,
} from './worlds/index.js';

/** One generated file: a PNG when it has `art`, and a JSON file beside it when it has `meta`. */
export interface Sheet {
  path: string;
  art?: Pixels;
  meta?: unknown;
}

export interface Pixels {
  w: number;
  h: number;
  bytes(): Uint8Array | Uint8ClampedArray;
}

interface Look {
  animal: number;
  color: number;
  outfit: number;
  accessory: number;
}

interface Frame {
  pixels: Uint32Array;
  ms: number;
  info: object;
}

interface Clip {
  name: string;
  loop: boolean;
  duration: number;
  frames: Frame[];
}

class Canvas implements Pixels {
  private readonly pixels: Uint32Array;
  constructor(readonly w: number, readonly h: number) {
    this.pixels = new Uint32Array(w * h);
  }
  cell(pixels: Uint32Array, x: number, y: number): void {
    for (let row = 0; row < CELL; row++) {
      this.pixels.set(pixels.subarray(row * CELL, (row + 1) * CELL), (y + row) * this.w + x);
    }
  }
  doubled(): Canvas {
    const out = new Canvas(this.w * 2, this.h * 2);
    for (let y = 0; y < out.h; y++) {
      for (let x = 0; x < out.w; x++) out.pixels[y * out.w + x] = this.pixels[(y >> 1) * this.w + (x >> 1)]!;
    }
    return out;
  }
  bytes(): Uint8Array {
    return new Uint8Array(this.pixels.buffer);
  }
}

function avatarClips(look: Look): Clip[] {
  return actions.map((name) => ({
    name,
    loop: clips[name].loop,
    duration: duration(clips[name]),
    frames: clips[name].frames.map(({ ms, event }, i) => {
      const { art, sockets, body } = character(look, name, i);
      return { pixels: art.pixels, ms, info: { bounds: art.bounds(), ms, ...(event && { event }), sockets, body } };
    }),
  }));
}

const effectClips = (): Clip[] =>
  fxNames.map((name) => ({
    name,
    loop: fxClips[name].loop,
    duration: duration(fxClips[name]),
    frames: fxClips[name].frames.map(({ ms }, i) => {
      const art = effect(name, i);
      return { pixels: art.pixels, ms, info: { bounds: art.bounds(), ms } };
    }),
  }));

const ITEM_FRAMES = 8;
const itemMs = (name: string) => (name === 'stoplight' ? 300 : name === 'wings' ? 64 : 105);

const itemClips = (names: readonly (typeof itemNames)[number][]): Clip[] =>
  names.map((name) => ({
    name,
    loop: true,
    duration: itemMs(name) * ITEM_FRAMES,
    frames: Array.from({ length: ITEM_FRAMES }, (_, i) => {
      const art = item(name, i);
      return { pixels: art.pixels, ms: itemMs(name), info: { bounds: art.bounds(), ms: itemMs(name) } };
    }),
  }));

/** Packs clips into one sheet, a square one unless `columns` is given. */
function pack(bank: string, list: Clip[], look?: Look, columns?: number): { art: Canvas; meta: object } {
  const count = list.reduce((sum, clip) => sum + clip.frames.length, 0);
  const cols = columns ?? Math.ceil(Math.sqrt(count));
  const art = new Canvas(cols * CELL, Math.ceil(count / cols) * CELL);
  const index: Record<string, object> = {};
  const frames: object[] = [];
  for (const clip of list) {
    index[clip.name] = { start: frames.length, count: clip.frames.length, loop: clip.loop, duration: clip.duration };
    for (const frame of clip.frames) {
      const x = (frames.length % cols) * CELL;
      const y = Math.floor(frames.length / cols) * CELL;
      art.cell(frame.pixels, x, y);
      frames.push({ rect: [x, y, CELL, CELL], ...frame.info });
    }
  }
  const pivot = look ? [X, Y] : [X, X];
  const meta = { version: 3, bank, cell: CELL, columns: cols, width: art.w, height: art.h, pivot };
  return { art, meta: { ...meta, ...(look && { look }), clips: index, frames } };
}

/** A bank's full sheet, the same at twice the size, and one strip per clip. */
function* bank(folder: string, name: string, kind: string, list: Clip[], look?: Look): Generator<Sheet> {
  const full = pack(kind, list, look);
  yield { path: `${folder}/${name}`, ...full };
  yield { path: `${folder}/${name}@2x`, art: full.art.doubled() };
  for (const clip of list) {
    yield { path: `${folder}/Clips/${clip.name}`, art: pack(kind, [clip], look, clip.frames.length).art };
  }
}

const slug = (label: string) => label.toLowerCase().replaceAll(' ', '-');

function* cast(): Generator<Sheet> {
  for (const look of looks as Look[]) {
    const name = slug(animals[look.animal]!);
    yield* bank(`Cast/${name}`, name, 'Characters', avatarClips(look), look);
  }
}

/** Every outfit and accessory on every animal, and one sheet with all looks in all colours standing still. */
function* wardrobe(): Generator<Sheet> {
  const wall = new Canvas(animals.length * extras.length * CELL, colors.length * outfits.length * CELL);
  for (let animal = 0; animal < animals.length; animal++) {
    for (let outfit = 0; outfit < outfits.length; outfit++) {
      for (let accessory = 0; accessory < extras.length; accessory++) {
        const look = { animal, outfit, accessory, color: 0 };
        const name = `${slug(outfits[outfit]!)}_${slug(extras[accessory]!)}`;
        yield { path: `Wardrobe/${slug(animals[animal]!)}/${name}`, ...pack('Characters', avatarClips(look), look) };
        colors.forEach((_, color) => {
          const x = (animal * extras.length + accessory) * CELL;
          const y = (color * outfits.length + outfit) * CELL;
          wall.cell(character({ ...look, color }, 'idle', 0).art.pixels, x, y);
        });
      }
    }
  }
  yield { path: 'Wardrobe/All-looks', art: wall };
}

function* life(): Generator<Sheet> {
  for (const name of lifeNames) {
    yield { path: `Life/${(species as Record<string, string[]>)[name]![0]}/${name}`, ...creatureSheet(name) };
  }
}

function* gear(): Generator<Sheet> {
  for (const name of gearNames) {
    for (const part of ['hand', 'projectile', 'equipped']) yield { path: `Gear/${name}/${part}`, ...kitSheet(name, part) };
  }
}

function* garage(): Generator<Sheet> {
  for (const name of vehicles) {
    for (const layer of ['front', 'rear', 'crew']) yield { path: `Garage/${name}/${layer}`, ...vehicleSheet(name, layer) };
    for (const team of [1, 2, 3]) {
      for (const layer of ['front', 'rear']) {
        yield { path: `Garage/${name}/${layer}-${team}`, ...vehicleSheet(name, layer, team) };
      }
    }
  }
}

function* terrain(): Generator<Sheet> {
  for (const view of ['top', 'side', 'face', 'isometric']) {
    for (const variant of [0, 1, 2, 3]) {
      yield { path: `Terrain/${view}${variant ? `-${variant}` : ''}`, ...landscapeSheet(view, variant) };
    }
  }
  for (const view of ['roads', 'props']) yield { path: `Terrain/${view}`, ...landscapeSheet(view, 0) };
}

/** A still and the map data of every seeded scene and tile field, to look at. */
function* examples(): Generator<Sheet> {
  for (const kind of worlds) {
    const map = createMap(kind, 171, 3);
    yield { path: `Examples/${kind}`, art: scene(map, 725), meta: map };
  }
  for (const view of ['side', 'face', 'top', 'roads', 'isometric']) {
    const map = createField(view, 171);
    yield { path: `Examples/field-${view}`, art: fieldView(map, 0), meta: map };
  }
}

/** Every sheet of the kit, by folder. */
export const banks = {
  Cast: cast,
  Wardrobe: wardrobe,
  Effects: () => bank('Effects', 'Effects', 'Effects', effectClips()),
  Props: () => bank('Props', 'Props', 'Props', itemClips(props)),
  Controls: () => bank('Controls', 'Controls', 'Controls', itemClips(cues)),
  Life: life,
  Gear: gear,
  Garage: garage,
  Terrain: terrain,
  Examples: examples,
} satisfies Record<string, () => Iterable<Sheet>>;

export type Bank = keyof typeof banks;
