// A small integer rasterizer shared by the atlas exporter, TV and phone.
// The 44px logical costume has overscan for ears, props and movement.
export const CELL = 72,
  X = 36,
  Y = 60,
  INK = "#211132",
  IVORY = "#fff8de",
  WHITE = "#ffffff",
  ROSE = "#ff6786",
  GOLD = "#ffcb25",
  LEMON = "#fff591";
export type Point = [number, number];
export type Bounds = [number, number, number, number];
const rgba = new Map<string, number>();
export function pack(hex: string) {
  const hit = rgba.get(hex);
  if (hit !== undefined) return hit;
  const n = parseInt(hex.slice(1), 16);
  const color =
    ((255 << 24) | ((n & 255) << 16) | (n & 65280) | (n >> 16)) >>> 0;
  rgba.set(hex, color);
  return color;
}
export class Art {
  pixels = new Uint32Array(CELL * CELL);
  ox = X;
  oy = Y;
  dir = 1;
  origin(x: number, y: number, dir = 1) {
    this.ox = x;
    this.oy = y;
    this.dir = dir;
  }
  point(x: number, y: number): Point {
    return [this.ox + this.dir * Math.round(x), this.oy + Math.round(y)];
  }
  rect = (x: number, y: number, w: number, h: number, c: string) => {
    x = this.ox + (this.dir > 0 ? Math.round(x) : -Math.round(x) - w);
    y = this.oy + Math.round(y);
    if (w <= 0 || h <= 0) return;
    if (x < 0 || y < 0 || x + w > CELL || y + h > CELL)
      throw new RangeError("Outside sprite cell " + [x, y, w, h]);
    const v = pack(c);
    for (let i = 0; i < h; i++) {
      let p = (y + i) * CELL + x;
      for (let j = 0; j < w; j++) this.pixels[p++] = v;
    }
  };
  // Stepped corners, with the steeper run reserved for the cheek line.
  box = (x: number, y: number, w: number, h: number, c: string, r = 2) => {
    r = Math.min(r, Math.floor((Math.min(w, h) - 1) / 2));
    this.rect(x, y + r, w, h - r * 2, c);
    for (let j = 0; j < r; j++) {
      const z =
        (r === 5 ? [5, 3, 2, 1, 1][j] : r === 4 ? [4, 2, 1, 1][j] : r - j)!;
      this.rect(x + z, y + j, w - 2 * z, 1, c);
      this.rect(x + z, y + h - j - 1, w - 2 * z, 1, c);
    }
  };
  line = (
    x: number,
    y: number,
    x2: number,
    y2: number,
    w: number,
    c: string,
  ) => {
    const steps = Math.max(1, Math.abs(x2 - x), Math.abs(y2 - y));
    for (let i = 0; i <= steps; i++)
      this.rect(
        x + ((x2 - x) * i) / steps - Math.floor(w / 2),
        y + ((y2 - y) * i) / steps - Math.floor(w / 2),
        w,
        w,
        c,
      );
  };
  stamp = (
    x: number,
    y: number,
    rows: string[],
    palette: Record<string, string>,
  ) => {
    for (let j = 0; j < rows.length; j++)
      for (let i = 0; i < rows[j]!.length; i++) {
        const c = palette[rows[j]![i]!];
        if (c) this.rect(x + i, y + j, 1, 1, c);
      }
  };
  outline() {
    const p = this.pixels,
      q = p.slice(),
      ink = pack(INK);
    for (let i = CELL; i < q.length - CELL; i++)
      if (!q[i] && (q[i - 1] || q[i + 1] || q[i - CELL] || q[i + CELL]))
        p[i] = ink;
  }
  bounds() {
    let x = CELL,
      y = CELL,
      x2 = -1,
      y2 = -1;
    for (let i = 0; i < this.pixels.length; i++)
      if (this.pixels[i]) {
        const u = i % CELL,
          v = Math.floor(i / CELL);
        if (u < x) x = u;
        if (u > x2) x2 = u;
        if (v < y) y = v;
        if (v > y2) y2 = v;
      }
    return (x2 < 0 ? [0, 0, 0, 0] : [x, y, x2 - x + 1, y2 - y + 1]) as Bounds;
  }
  bytes() {
    return new Uint8ClampedArray(this.pixels.buffer);
  }
}
