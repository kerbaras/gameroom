/**
 * The sheets in `assets/` are cut from the Sunset Club sprite kit (see CREDITS): this is where each piece is on them,
 * and where it stands on the stage. The stage is 100vw wide and a kit tile is 5vw of it.
 */

/** `terrain.png`: the kit's moon ground, a column for each of its four variants; the top row has open air above it. */
export const GROUND = { cols: 20, rows: 2, variants: 4 };

/** Which variant a tile is drawn with: the same every time, and mixed along a row. */
export const variantAt = (x: number, y: number) => ((x * 7 + y * 13 + ((x * y) % 5)) >>> 0) % GROUND.variants;

/** `fixtures.png`: a row of eight frames for each. */
export const FIXTURES = ['spruce', 'oak', 'cactus', 'reed', 'coral', 'lantern'] as const;
export type Fixture = (typeof FIXTURES)[number];

/** A fixture on the shore: `x` is where its foot is, in vw, and `delay` puts its sway out of step with its neighbours. */
export interface Planted {
  name: Fixture;
  x: number;
  scale?: number;
  delay?: number;
}

/** Trees and lanterns frame the stage; the middle of the shore is the cast's, and eight players fill it. */
export const SHORE: Planted[] = [
  { name: 'spruce', x: 3.5, scale: 1.25 },
  { name: 'lantern', x: 8.5, delay: -0.4 },
  { name: 'oak', x: 13.5, delay: -0.2 },
  { name: 'reed', x: 17, delay: -0.3 },
  { name: 'coral', x: 19 },
  { name: 'cactus', x: 21, delay: -0.6 },
  { name: 'cactus', x: 79, delay: -0.1 },
  { name: 'coral', x: 82 },
  { name: 'spruce', x: 86, scale: 0.9, delay: -0.5 },
  { name: 'reed', x: 84.2, delay: -0.7 },
  { name: 'lantern', x: 90.5, delay: -0.8 },
  { name: 'oak', x: 95.5, scale: 1.2, delay: -0.35 },
];

/** `wisp.png`: the wisp's idle clip. Where each one floats, in vw from the left and the bottom, and how far into its drift it starts. */
export const WISPS = [
  { x: 0.5, y: 21, delay: 0 },
  { x: 83.5, y: 25, delay: -1.3 },
];

/**
 * `subjects.png`: what a card is a picture of, one still each, centred in an 80 px cell with clear pixels around it, so no neighbour
 * shows at its edge, and read row by row, the heroes first. A hero is what the card is about and a companion is the small thing that keeps it company. The number
 * is how many card units one of its pixels is drawn as: whole, so its pixels stay square, and larger for a smaller
 * sprite, so every hero fills about half the card's width and every companion about a quarter.
 */
export const SUBJECT_CELL = 80;
export const SUBJECT_COLUMNS = 10;
export const HEROES = {
  bluebird: 2, gull: 2, bee: 2, beetle: 3, spider: 3, koi: 3, puffer: 3, reefShark: 3, bat: 3, drone: 3, imp: 4,
  jelly: 4, mimic: 4, wisp: 3, barrel: 4, boulder: 3, crystal: 3, iceBlock: 4, stump: 4, chick: 3, corgi: 3, tabby: 3,
  turtle: 4, snapper: 4, buzzsaw: 4, coil: 3, axe: 3, beehive: 4, boomerang: 4, boxingMitt: 3, bubbleGun: 4,
  catapult: 4, cherryBomb: 4, fishingRod: 3, hammer: 3, net: 3, pickaxe: 3, saber: 3, shovel: 3, sparkFlask: 4,
  starBow: 3, wand: 3, wateringCan: 2, wrench: 3, gate: 3, portal: 3, lamp: 2, spruce: 2, oak: 2, palm: 2, cactus: 3, cloud: 2,
  buoy: 3, snowPine: 2, checkpoint: 3, sign: 4, ladder: 4, soda: 4, flag: 4, stoplight: 4, balloon: 4, trophy: 4,
  bomb: 4, potion: 4, chest: 4, gift: 4, bell: 4,
} as const;
export const COMPANIONS = {
  sunStar: 4, storm: 4, heart: 3, key: 3, gem: 2, coin: 3, ball: 3, shield: 3, lily: 2, spring: 2, crate: 2,
  flower: 2, mushroom: 2, lantern: 2, coral: 2, reed: 3,
} as const;
export type Subject = keyof typeof HEROES | keyof typeof COMPANIONS;
