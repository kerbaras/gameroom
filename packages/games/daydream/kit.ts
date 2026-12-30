/**
 * The sheets in `assets/` are cut from the Sunset Club sprite kit (see CREDITS): this is where each piece is on them,
 * and where it stands on the stage. The stage is 100vw wide and a kit tile is 5vw of it.
 */

/** `terrain.png`: the kit's moon ground, a column for each of its four variants; the top row has open air above it. */
export const GROUND = { cols: 20, rows: 2, variants: 4 };

/** Which variant a tile is drawn with: the same every time, and mixed along a row. */
export const variantAt = (x: number, y: number) => ((x * 7 + y * 13 + ((x * y) % 5)) >>> 0) % GROUND.variants;

/** `fixtures.png`: a row of eight frames for each. */
export const FIXTURES = ['spruce', 'oak', 'bush', 'flower', 'mushroom', 'lantern'] as const;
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
  { name: 'flower', x: 17, delay: -0.3 },
  { name: 'mushroom', x: 19 },
  { name: 'bush', x: 21, delay: -0.6 },
  { name: 'bush', x: 79, delay: -0.1 },
  { name: 'mushroom', x: 82 },
  { name: 'spruce', x: 86, scale: 0.9, delay: -0.5 },
  { name: 'flower', x: 84.2, delay: -0.7 },
  { name: 'lantern', x: 90.5, delay: -0.8 },
  { name: 'oak', x: 95.5, scale: 1.2, delay: -0.35 },
];

/** `wisp.png`: the wisp's idle clip. Where each one floats, in vw from the left and the bottom, and how far into its drift it starts. */
export const WISPS = [
  { x: 0.5, y: 21, delay: 0 },
  { x: 83.5, y: 25, delay: -1.3 },
];
