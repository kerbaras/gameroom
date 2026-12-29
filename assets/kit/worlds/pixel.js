// All sprites, maps and exports use the same integer renderer. Coordinates start
// at top left. The color buffer stores straight RGBA bytes on little-endian hosts.
import * as G from "../sprites.ts";
export { G };
export const ink = "#201439",
  line = "#392153",
  white = "#fff9e4",
  gold = "#ffcb27",
  lemon = "#fffa93",
  amber = "#f87c1f",
  red = "#ff4563",
  ruby = "#b92250",
  pink = "#ff91af",
  sky = "#68e6ff",
  ice = "#c4faff",
  blue = "#347cee",
  navy = "#3344a1",
  purple = "#8751d6",
  violet = "#cb9dff",
  green = "#44d886",
  mint = "#96ffaf",
  teal = "#128684",
  wood = "#a04a3f",
  tan = "#e78e46",
  tau = 2 * Math.PI;
export const { round: R, sin: S, cos: C, abs: A, min: lo, max: hi } = Math;
export const cap = (a, b = 0, c = 1) => hi(b, lo(a, c));
export const lerp = (a, b, t) => a + (b - a) * t;
export function rng(n) {
  let state = Number(n) >>> 0;
  return (m = 1) => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state / 4294967296) * m;
  };
}
export function blend(a, b, f) {
  const x = parseInt(a.slice(1), 16),
    y = parseInt(b.slice(1), 16);
  return (
    "#" +
    [16, 8, 0]
      .map((v) =>
        R(lerp((x >> v) & 255, (y >> v) & 255, cap(f)))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
const color = (c) => (typeof c === "number" ? c : G.pack(c));
export class Pic {
  constructor(w, h = w) {
    this.w = w;
    this.h = h;
    this.pixels = new Uint32Array(w * h);
  }
  clone() {
    const a = new Pic(this.w, this.h);
    a.pixels.set(this.pixels);
    return a;
  }
  bytes() {
    return new Uint8ClampedArray(this.pixels.buffer);
  }
  at(x, y) {
    x = R(x);
    y = R(y);
    return x >= 0 && y >= 0 && x < this.w && y < this.h
      ? this.pixels[y * this.w + x]
      : 0;
  }
  px(x, y, c) {
    x = R(x);
    y = R(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h)
      this.pixels[y * this.w + x] = color(c);
  }
  b(x, y, w, h, c) {
    x = R(x);
    y = R(y);
    const a = hi(0, x),
      e = lo(x + R(w), this.w),
      v = lo(y + R(h), this.h);
    if (e <= a) return;
    const p = color(c);
    for (let j = hi(y, 0); j < v; j++)
      this.pixels.fill(p, j * this.w + a, j * this.w + e);
  }
  q(x, y, w, h, c, r = 2) {
    r = lo(r, Math.floor(hi(0, lo(w, h) - 1) / 2));
    this.b(x, y + r, w, h - 2 * r, c);
    for (let k = 0; k < r; k++) {
      const m = hi(1, R(r - Math.sqrt(2 * r * k - k * k)));
      this.b(x + m, y + k, w - 2 * m, 1, c);
      this.b(x + m, y + h - k - 1, w - 2 * m, 1, c);
    }
  }
  dot(x, y, r, c, ry = r) {
    const n = hi(0, R(ry));
    if (!n) {
      this.px(x, y, c);
      return;
    }
    for (let j = -n; j <= n; j++) {
      const w = R(r * Math.sqrt(hi(0, 1 - (j * j) / (n + 0.24) ** 2)));
      this.b(x - w, y + j, w * 2 + 1, 1, c);
    }
  }
  l(x, y, u, v, w, c) {
    const d = hi(1, Math.ceil(hi(A(x - u), A(y - v)))),
      off = Math.floor(w / 2);
    for (let k = 0; k <= d; k++)
      this.b(lerp(x, u, k / d) - off, lerp(y, v, k / d) - off, w, w, c);
  }
  poly(points, c) {
    const yy = points.map((p) => p[1]),
      last = lo(this.h, Math.ceil(hi(...yy)));
    for (let j = hi(0, Math.floor(lo(...yy))); j < last; j++) {
      const xs = [],
        v = j + 0.5;
      for (let i = 0; i < points.length; i++) {
        const [x, y] = points[i],
          [u, z] = points[(i + 1) % points.length];
        if (v >= y !== v >= z) xs.push(x + ((u - x) * (v - y)) / (z - y));
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2)
        this.b(R(xs[i]), j, R(xs[i + 1]) - R(xs[i]), 1, c);
    }
  }
  // Bevel with lit rim and two steps of shadow.
  panel(x, y, w, h, c, d, light = white, r = 3) {
    this.q(x, y, w, h, ink, r);
    this.q(x + 1, y + 1, w - 2, h - 2, d, hi(1, r - 1));
    this.q(x + 1, y + 1, w - 3, h - 4, c, hi(1, r - 1));
    this.b(x + r, y + 1, w - 2 * r, 1, light);
  }
  star(x, y, r, c = gold) {
    this.l(x - r, y, x + r, y, 1, c);
    this.l(x, y - r, x, y + r, 1, c);
    if (r >= 3) {
      this.b(x - 1, y - 1, 3, 3, c);
      this.px(x, y, white);
    }
  }
  outline(c = ink) {
    const p = this.pixels.slice(),
      w = this.w,
      v = color(c);
    for (let k = 0; k < p.length; k++)
      if (
        !p[k] &&
        ((k % w && p[k - 1]) ||
          ((k + 1) % w && p[k + 1]) ||
          p[k - w] ||
          p[k + w])
      )
        this.pixels[k] = v;
    return this;
  }
  bounds() {
    let a = this.w,
      b = this.h,
      c = -1,
      d = -1;
    for (let i = 0; i < this.pixels.length; i++)
      if (this.pixels[i]) {
        let x = i % this.w,
          y = (i / this.w) | 0;
        a = lo(a, x);
        b = lo(b, y);
        c = hi(c, x);
        d = hi(d, y);
      }
    return c < 0 ? [0, 0, 0, 0] : [a, b, c - a + 1, d - b + 1];
  }
  blit(src, x, y, scale = 1, flip = false) {
    const sw = src.w || 72,
      sh = src.h || 72,
      w = R(sw * scale),
      h = R(sh * scale);
    x = R(x);
    y = R(y);
    for (let j = hi(0, -y); j < lo(h, this.h - y); j++) {
      const srcRow = Math.floor(((j + 0.5) * sh) / h) * sw,
        dstRow = (y + j) * this.w + x;
      for (let i = hi(0, -x); i < lo(w, this.w - x); i++) {
        const u = Math.floor(((i + 0.5) * sw) / w),
          v = src.pixels[srcRow + (flip ? sw - 1 - u : u)];
        if (v) this.pixels[dstRow + i] = v;
      }
    }
  }
  place(src, x, y, px = 36, py = 36, scale = 1, flip = false) {
    this.blit(
      src,
      x - (flip ? (src.w || 72) - px : px) * scale,
      y - py * scale,
      scale,
      flip,
    );
  }
  // Nearest-neighbor rotation about a local hand socket, used for aiming gear.
  rotate(src, x, y, px, py, r, flip = false) {
    const c = C(r),
      s = S(r),
      rad = Math.ceil(Math.hypot(hi(px, src.w - px), hi(py, src.h - py)));
    for (let i = -rad; i <= rad; i++)
      for (let j = -rad; j <= rad; j++) {
        const v = src.at(px + i * c + j * s, py - i * s + j * c);
        if (v) this.px(x + (flip ? -i : i), y + j, v);
      }
  }
}
export const looks = G.animals.map((_, animal) => ({
  animal,
  color: animal,
  outfit: [1, 2, 3, 4, 5, 1, 2, 3][animal],
  accessory: [0, 1, 2, 3, 4, 5, 0, 0][animal],
}));
export const frame = (a, ms) => G.frameAt(G.clips[a], ms);
export function actor(pic, p, a, time, x, y, scale = 1, flip = false) {
  const f = G.character(p, a, frame(a, time));
  pic.place(f.art, x, y, 36, 60, scale, flip);
  return f;
}
export function shadow(pic, x, y, w = 13) {
  pic.dot(x, y, w, "#342050", hi(2, R(w * 0.19)));
}
export function effect(pic, name, x, y, time, scale = 1) {
  if (time < 0) return;
  const v = G.fxClips[name];
  if (!v.loop && time >= G.duration(v)) return;
  pic.place(G.effect(name, G.frameAt(v, time)), x, y, 36, 36, scale);
}
export function cache(fn, max = 256) {
  const mem = new Map();
  return (...args) => {
    const k = JSON.stringify(args);
    if (!mem.has(k)) {
      if (mem.size >= max) mem.delete(mem.keys().next().value);
      mem.set(k, fn(...args));
    }
    return mem.get(k);
  };
}
