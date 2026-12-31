/**
 * Burrow Blast's art from the Sunset Club sprite kit's Worlds set: the sheets in `assets/`, cut from the kit as
 * `CREDITS.md` records. Kit sheets are rows of equal cells, one frame each; a kit pixel is half a world unit, the
 * size of an avatar's pixel on the TV.
 */
const files = import.meta.glob<string>('./assets/*.png', { eager: true, query: '?url', import: 'default' });
const file = (name: string): string => files[`./assets/${name}.png`]!;

/** World units per kit pixel. */
export const PIXEL = 0.5;

export interface Sheet {
  href: string;
  /** One frame, in kit pixels. */
  cell: readonly [number, number];
  frames: number;
  /** The point of a frame that is placed: a hand grip, a centre, a base. */
  pivot: readonly [number, number];
}

const sheet = (name: string, cell: readonly [number, number], pivot: readonly [number, number]): Sheet => ({ href: file(name), cell, frames: 8, pivot });

export interface Gear {
  name: string;
  /** In the hand: ready, windup, aim, commit, contact, follow, recover, rest. */
  held: Sheet;
  /** In the air, pointing right. */
  shot: Sheet;
  /** A launcher is shouldered and turns with the aim, and so does what it fires; anything else is held up and lobbed. */
  launcher: boolean;
}

const gear = (name: string, launcher: boolean, grip: readonly [number, number]): Gear => ({
  name,
  held: sheet(`gear-${name}`, [64, 64], grip),
  shot: sheet(`shot-${name}`, [40, 40], [20, 20]),
  launcher,
});

const SHOULDERED = [16, 42] as const;
const IN_HAND = [25, 35] as const;

/** What each seat fights with, so a room of eight has eight different weapons. */
const GEAR: readonly Gear[] = [
  gear('rocketPod', true, SHOULDERED),
  gear('cherryBomb', false, IN_HAND),
  gear('peaCannon', true, SHOULDERED),
  gear('catapult', false, SHOULDERED),
  gear('plasmaBlaster', true, SHOULDERED),
  gear('sparkFlask', false, IN_HAND),
  gear('beehive', false, IN_HAND),
  gear('boomerang', false, IN_HAND),
];
export const gearOf = (seat: number): Gear => GEAR[((seat % GEAR.length) + GEAR.length) % GEAR.length]!;

/** How long a held or flying frame shows, the kit's own pace. */
export const GEAR_FRAME_MS = 100;

const fixture = (name: string): Sheet => sheet(`fixture-${name}`, [80, 96], [40, 80]);
export const FIXTURES = {
  oak: fixture('oak'),
  spruce: fixture('spruce'),
  bush: fixture('bush'),
  flower: fixture('flower'),
  mushroom: fixture('mushroom'),
  rock: fixture('rock'),
  sign: fixture('sign'),
  buoy: fixture('buoy'),
  cloud: fixture('cloud'),
  palm: fixture('palm'),
  coral: fixture('coral'),
  reed: fixture('reed'),
  cactus: fixture('cactus'),
  ore: fixture('oreVein'),
};
export const FIXTURE_FRAME_MS = 130;

type Growth = readonly (readonly [keyof typeof FIXTURES, number])[];
interface Scenery {
  background: string;
  /** A seamless 32 px tile, and what caps it. */
  ground: string;
  turf: string;
  /** What the depths of the ground fade to. */
  deep: string;
  /** Where things stand, in world units from the left. They ride the ground down as craters open under them. */
  growth: Growth;
  /** Said of a shot that never came down. */
  lost: string;
}

/** How each level looks. */
export const SCENERY: Record<'hills' | 'islands' | 'canyon', Scenery> = {
  hills: {
    background: file('background'), ground: file('ground'), turf: file('turf'), deep: '#2a1245', lost: 'Lost in the night sky.',
    growth: [
      ['oak', 22], ['flower', 50], ['bush', 78], ['mushroom', 104], ['spruce', 132], ['rock', 160],
      ['flower', 186], ['sign', 210], ['bush', 238], ['oak', 268], ['mushroom', 296],
    ],
  },
  islands: {
    background: file('background-islands'), ground: file('ground-islands'), turf: file('turf-islands'), deep: '#7a2f3e', lost: 'Lost out at sea.',
    growth: [
      ['palm', 20], ['reed', 32], ['coral', 48], ['palm', 60], ['palm', 100], ['reed', 110], ['coral', 128], ['palm', 140], ['rock', 160],
      ['palm', 180], ['coral', 192], ['reed', 210], ['palm', 220], ['palm', 260], ['coral', 272], ['reed', 288], ['palm', 300],
    ],
  },
  canyon: {
    background: file('background-canyon'), ground: file('ground-canyon'), turf: file('turf-canyon'), deep: '#2a1030', lost: 'Lost to the canyon wind.',
    growth: [
      ['cactus', 10], ['rock', 40], ['cactus', 52], ['ore', 70], ['sign', 82], ['cactus', 102], ['rock', 126], ['cactus', 148],
      ['rock', 172], ['ore', 194], ['cactus', 218], ['rock', 238], ['cactus', 251], ['ore', 272], ['cactus', 310],
    ],
  },
};

/** The sea, everywhere the same. */
export const TILES = { water: file('water'), surf: file('surf') };
export const TILE = 32 * PIXEL;
export const TURF = { width: 32, height: 16 };
