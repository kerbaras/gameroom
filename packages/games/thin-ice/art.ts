/** Original pixel art for Thin Ice, painted once into small canvases and drawn enlarged with smoothing off. */
export const INK = '#1b0d3c';

type Paint = (x: number, y: number, w: number, h: number, colour: string) => void;

function canvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D; px: Paint } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  return {
    c,
    g,
    px: (x, y, pw, ph, colour) => {
      g.fillStyle = colour;
      g.fillRect(Math.round(x), Math.round(y), pw, ph);
    },
  };
}

/** A fixed number in [0, 1) for a pair of numbers. */
export const noise = (a: number, b = 0): number => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

// ---------- The lake at dusk ----------

export const SCENE_W = 384;
export const SCENE_H = 216;
/** Where the water starts, in scene pixels. */
export const SHORE = 58;

const SKY = ['#2a1273', '#40189a', '#6420b4', '#9328bd', '#c935b0', '#f0489c', '#ff6d86', '#ff9a70', '#ffc65e'];
const WATER = ['#7b35c9', '#5a2fc0', '#4129ac', '#30239a', '#261c86', '#1f1773'];

export function paintLake(): HTMLCanvasElement {
  const { c, px } = canvas(SCENE_W, SCENE_H);
  const band = SHORE / SKY.length;
  SKY.forEach((colour, i) => {
    px(0, i * band, SCENE_W, Math.ceil(band) + 1, colour);
    // A checkered row softens each step without leaving the pixel grid.
    if (i > 0) for (let x = 0; x < SCENE_W; x += 2) px(x, i * band - 1, 1, 1, colour);
  });
  for (let i = 0; i < 46; i++) px(noise(i) * SCENE_W, noise(i, 1) * 24, 1, 1, i % 4 ? '#ffd9f4' : '#fff');

  const sun = { x: 268, r: 21 };
  for (let y = -sun.r; y <= 0; y++) {
    const half = Math.round(Math.sqrt(sun.r ** 2 - y ** 2));
    px(sun.x - half, SHORE - 8 + y, half * 2, 1, y < -13 ? '#fff6b0' : y < -6 ? '#ffe45c' : '#ffc53d');
  }

  const ridge = (base: number, height: number, step: number, seed: number, rock: string, shade: string, snow: string) => {
    for (let k = -1; k * step < SCENE_W + step; k++) {
      const cx = (k + noise(k, seed) * 0.6) * step;
      const peak = height * (0.6 + noise(k, seed + 1) * 0.4);
      for (let y = 0; y < peak; y++) {
        const half = Math.round(y * 1.25 + noise(y, k + seed) * 2);
        const top = base - peak + y;
        px(cx - half, top, half * 2 + 1, 1, rock);
        px(cx, top, half + 1, 1, shade);
        // The snow cap ends in teeth.
        const cap = peak * 0.42;
        if (y < cap || (y < cap + 4 && noise(y, k) > 0.5)) {
          px(cx - half, top, half + 1, 1, snow);
          if (y < cap * 0.75) px(cx, top, Math.ceil(half * 0.7), 1, '#c9b9ff');
        }
      }
    }
  };
  ridge(SHORE, 42, 62, 3, '#6a3bbd', '#55309f', '#ffe3f3');
  ridge(SHORE, 25, 41, 9, '#452586', '#381d70', '#f4d8ff');

  // Snowy pines along the far shore, thinning out in front of the sun.
  for (let x = -4; x < SCENE_W + 6; x += 6) {
    const s = 7 + Math.floor(noise(x, 5) * 8) - (Math.abs(x - sun.x) < 26 ? 5 : 0);
    const cx = x + Math.floor(noise(x, 6) * 4);
    for (let y = 0; y < s; y++) {
      const half = Math.floor((y % 5) * 0.7 + y * 0.22);
      px(cx - half, SHORE - s + y, half * 2 + 1, 1, '#1f1250');
      if (y % 5 === 4 || y === 0) px(cx - half, SHORE - s + y, half + 1, 1, '#e8dcff');
    }
  }
  px(0, SHORE - 2, SCENE_W, 2, '#f4e8ff');
  px(0, SHORE, SCENE_W, 1, '#a98be8');

  const deep = (SCENE_H - SHORE - 1) / WATER.length;
  WATER.forEach((colour, i) => {
    const y = SHORE + 1 + i * deep;
    px(0, y, SCENE_W, Math.ceil(deep) + 1, colour);
    if (i > 0) for (let x = 0; x < SCENE_W; x += 2) px(x, y - 1, 1, 1, colour);
  });
  for (let y = SHORE + 2; y < SCENE_H; y += 3) {
    const half = 9 + (y - SHORE) * 0.12 + noise(y) * 9;
    px(sun.x - half + noise(y, 2) * 6, y, Math.round(half * 1.7), 1, y < SHORE + 40 ? '#ff9a70' : '#d14bb4');
  }
  return c;
}

// ---------- Ice ----------

export const TILE_W = 36;
export const TILE_H = 24;
/** The front face below a tile's top, in tile pixels. */
export const TILE_LIP = 7;

export interface IceArt {
  /** The whole tile with no crack, one fissure, and cracked all over. */
  whole: HTMLCanvasElement[];
  /** The same tile in pieces, each with its middle, for when it breaks up. */
  chunks: Array<{ c: HTMLCanvasElement; dx: number; dy: number }>;
}

const SEEDS = [[0.2, 0.25], [0.52, 0.2], [0.82, 0.32], [0.22, 0.76], [0.55, 0.62], [0.84, 0.8]] as const;

function paintIce(variant: number): IceArt {
  const seeds = SEEDS.map(([x, y], i) => ({
    x: (x + (noise(i, variant) - 0.5) * 0.2) * TILE_W,
    y: (y + (noise(i, variant + 9) - 0.5) * 0.24) * TILE_H,
  }));
  /** Which piece a pixel of the top face belongs to; -1 outside the tile, whose corners are cut. */
  const piece = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= TILE_W || y >= TILE_H) return -1;
    const corner = Math.min(x, TILE_W - 1 - x) + Math.min(y, TILE_H - 1 - y);
    if (corner < 3) return -1;
    let best = 0;
    let least = Infinity;
    seeds.forEach((s, i) => {
      const d = Math.hypot(x - s.x, (y - s.y) * 1.4) + noise(Math.floor(x / 2) + variant * 7, Math.floor(y / 2)) * 2.4;
      if (d < least) [best, least] = [i, d];
    });
    return best;
  };
  const edge = (x: number, y: number) => piece(x - 1, y) < 0 || piece(x + 1, y) < 0 || piece(x, y - 1) < 0 || piece(x, y + 1) < 0;
  const face = (x: number, y: number, cracks: number): string => {
    if (edge(x, y)) return INK;
    const shine = (x + y * 1.5 + variant * 9) % 34;
    let colour = cracks === 2 ? '#8fcdf2' : cracks === 1 ? '#b0e6fb' : '#c9f5ff';
    if (piece(x, y - 2) < 0 || piece(x - 2, y) < 0) colour = '#ffffff';
    else if (piece(x, y + 2) < 0) colour = '#7fc4f0';
    else if (cracks < 2 && (shine < 4 || (shine > 6 && shine < 8))) colour = '#f2fdff';
    else if (noise(x * 3 + variant, y) > 0.965) colour = '#ffffff';
    return colour;
  };
  /** Two pieces with a crack between them once the tile has this many: the first splits left from right. */
  const split = (a: number, b: number, cracks: number) =>
    a !== b && a >= 0 && b >= 0 && (cracks >= 2 || (cracks === 1 && (a % 3 === 0) !== (b % 3 === 0)));

  const paint = (cracks: number, only?: number): HTMLCanvasElement => {
    const { c, px } = canvas(TILE_W, TILE_H + TILE_LIP);
    for (let x = 0; x < TILE_W; x++) {
      for (let y = TILE_H - 1; y >= 0; y--) {
        const p = piece(x, y);
        if (p < 0 || (only !== undefined && p !== only)) continue;
        const front = piece(x, y + 1) < 0 || (only !== undefined && piece(x, y + 1) !== only);
        if (front) {
          for (let d = 1; d <= TILE_LIP; d++) px(x, y + d, 1, 1, d === TILE_LIP ? INK : d < 3 ? '#5fb4f5' : d < 5 ? '#3d86e0' : '#2f5fc4');
        }
        const crack = split(p, piece(x + 1, y), cracks) || split(p, piece(x, y + 1), cracks);
        const lit = split(p, piece(x - 1, y), cracks) || split(p, piece(x, y - 1), cracks);
        px(x, y, 1, 1, crack ? '#21489f' : lit ? '#ffffff' : face(x, y, cracks));
      }
    }
    return c;
  };
  return {
    whole: [0, 1, 2].map((cracks) => paint(cracks)),
    chunks: seeds.map((s, i) => ({ c: paint(2, i), dx: s.x / TILE_W - 0.5, dy: s.y / TILE_H - 0.5 })),
  };
}

export const paintIces = (): IceArt[] => [0, 1, 2, 3].map(paintIce);

/** What a phone shows under its skater: the tile they stand on, broken up once it is going, or open water. */
export function paintFooting(cracks: number, broken: boolean, wet: boolean): HTMLCanvasElement {
  const { c, g, px } = canvas(TILE_W + 8, TILE_H + TILE_LIP + 8);
  for (let y = 0; y < c.height; y++) {
    const inset = Math.max(0, 5 - Math.min(y, c.height - 1 - y));
    const rim = y === 0 || y === c.height - 1;
    px(inset, y, c.width - inset * 2, 1, INK);
    if (!rim) px(inset + 1, y, c.width - inset * 2 - 2, 1, WATER[1 + Math.floor((y / c.height) * 4)]!);
  }
  for (let i = 0; i < 9; i++) px(6 + noise(i, 3) * 28, 3 + noise(i, 4) * 32, 3, 1, '#8f6bff');
  if (wet) return c;
  const ice = paintIce(1);
  if (broken) for (const { c: chunk, dx, dy } of ice.chunks) g.drawImage(chunk, Math.round(4 + dx * 7), Math.round(4 + dy * 5));
  else g.drawImage(ice.whole[Math.min(cracks, 2)]!, 4, 4);
  return c;
}
