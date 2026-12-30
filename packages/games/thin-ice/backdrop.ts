/** The dusk sky behind the lake: the one part of Thin Ice the sprite kit has no sheet for, painted once in code. */
export const INK = '#1b0d3c';
/** The dusk laid over the kit's lagoon water, from the far shore to the near edge. */
export const DUSK = ['rgb(123 53 201 / 0.5)', 'rgb(31 23 115 / 0.78)'] as const;

/** A fixed number in [0, 1) for a pair of numbers. */
export const noise = (a: number, b = 0): number => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

export const SKY_W = 384;
/** The sky ends at the far shore, where the water starts. */
export const SKY_H = 58;

const SKY = ['#2a1273', '#40189a', '#6420b4', '#9328bd', '#c935b0', '#f0489c', '#ff6d86', '#ff9a70', '#ffc65e'];

export function paintSky(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = SKY_W;
  c.height = SKY_H;
  const g = c.getContext('2d')!;
  const px = (x: number, y: number, w: number, h: number, colour: string) => {
    g.fillStyle = colour;
    g.fillRect(Math.round(x), Math.round(y), w, h);
  };
  const band = SKY_H / SKY.length;
  SKY.forEach((colour, i) => {
    px(0, i * band, SKY_W, Math.ceil(band) + 1, colour);
    // A checkered row softens each step without leaving the pixel grid.
    if (i > 0) for (let x = 0; x < SKY_W; x += 2) px(x, i * band - 1, 1, 1, colour);
  });
  for (let i = 0; i < 46; i++) px(noise(i) * SKY_W, noise(i, 1) * 24, 1, 1, i % 4 ? '#ffd9f4' : '#fff');

  const sun = { x: 268, r: 21 };
  for (let y = -sun.r; y <= 0; y++) {
    const half = Math.round(Math.sqrt(sun.r ** 2 - y ** 2));
    px(sun.x - half, SKY_H - 8 + y, half * 2, 1, y < -13 ? '#fff6b0' : y < -6 ? '#ffe45c' : '#ffc53d');
  }

  const ridge = (height: number, step: number, seed: number, rock: string, shade: string, snow: string) => {
    for (let k = -1; k * step < SKY_W + step; k++) {
      const cx = (k + noise(k, seed) * 0.6) * step;
      const peak = height * (0.6 + noise(k, seed + 1) * 0.4);
      for (let y = 0; y < peak; y++) {
        const half = Math.round(y * 1.25 + noise(y, k + seed) * 2);
        const top = SKY_H - peak + y;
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
  ridge(42, 62, 3, '#6a3bbd', '#55309f', '#ffe3f3');
  ridge(25, 41, 9, '#452586', '#381d70', '#f4d8ff');
  return c;
}
