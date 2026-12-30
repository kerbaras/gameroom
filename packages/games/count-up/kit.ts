/**
 * Where each piece is on the sheets in `art/`, which `art/cut.ts` cuts from the Sunset Club sprite kit. Everything is
 * in the kit's own pixels: a tile is 32 across and an avatar stands in a box of 44.
 */

/** `ground.png`: the top `h` rows of `tiles` meadow tiles in a row. `ground-start.png` and `ground-end.png` are the two ends. */
export const GROUND = { tile: 32, tiles: 8, h: 16 };

/** `fixtures.png`: a row of eight frames for each, in cells of 80 × 96 that stand on (40, 80). */
export const FIXTURES = ['spruce', 'oak', 'bush', 'flower', 'checkpoint'] as const;
export type Fixture = (typeof FIXTURES)[number];
export const FIXTURE = { w: 80, h: 96, frames: 8, ms: 130 };
