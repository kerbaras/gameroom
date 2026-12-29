import { clips, colors, frameAt, type Action, type Avatar } from '../../engine/avatar';
import { avatarCanvas } from '../../engine/client/avatar';
import { BUDDY_R, TICK_MS, aimAt, floorAt, powerOf, type Bump } from './logic';

/** The stage is painted on a small canvas and scaled up with hard pixels. */
export const W = 480;
export const H = 270;
const CX = 240;
const CY = 140;
/** Canvas pixels per arena radius, and how much the floor is squashed by looking at it from the side. */
const S = 140;
const Q = 0.6;
const HORIZON = 118;
const WALL = 14;
const INK = '#1b0d3c';
const TUBE = Math.round(BUDDY_R * S);

export interface BuddyView {
  x: number;
  y: number;
  base: number;
  spin: number;
  charge: number | null;
  out: number | null;
  hit: number | null;
}
export interface SceneView {
  phase: 'ready' | 'play' | 'over';
  startsAt: number;
  at: number;
  buddies: Record<string, BuddyView>;
  winners: string[];
  bumps: Bump[];
}
/** One snapshot from the server and when this screen got it (`performance.now()`). */
export interface Snap {
  view: SceneView;
  got: number;
}

type Paint = CanvasRenderingContext2D;

/** A filled ellipse with hard pixel edges. */
function disc(g: Paint, cx: number, cy: number, rx: number, ry: number, fill: string): void {
  g.fillStyle = fill;
  for (let dy = -Math.floor(ry); dy <= ry; dy++) {
    const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry))));
    if (half > 0) g.fillRect(Math.round(cx) - half, Math.round(cy) + dy, half * 2, 1);
  }
}

/** A filled triangle with hard pixel edges. */
function tri(g: Paint, p: Array<[number, number]>, fill: string): void {
  const [[ax, ay], [bx, by], [cx, cy]] = p as [[number, number], [number, number], [number, number]];
  const side = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2);
  g.fillStyle = fill;
  for (let y = Math.floor(Math.min(ay, by, cy)); y <= Math.max(ay, by, cy); y++) {
    for (let x = Math.floor(Math.min(ax, bx, cx)); x <= Math.max(ax, bx, cx); x++) {
      const d1 = side(x, y, ax, ay, bx, by);
      const d2 = side(x, y, bx, by, cx, cy);
      const d3 = side(x, y, cx, cy, ax, ay);
      if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) g.fillRect(x, y, 1, 1);
    }
  }
}

const SKY = ['#2a1466', '#3b1a7c', '#5a2194', '#86299c', '#bb3a92', '#ea567e', '#ff8261', '#ffae55', '#ffd45e'];

/** The dusk behind everything: painted once. */
function backdrop(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  const band = HORIZON / SKY.length;
  SKY.forEach((fill, i) => {
    g.fillStyle = fill;
    g.fillRect(0, Math.round(i * band), W, Math.ceil(band) + 1);
    // A dithered row softens each step, the way pixel skies do.
    if (i > 0) for (let x = i % 2; x < W; x += 2) g.fillRect(x, Math.round(i * band) - 1, 1, 1);
  });
  for (const [x, y, big] of [[38, 14, 1], [96, 34, 0], [150, 9, 0], [331, 22, 1], [402, 12, 0], [452, 40, 0], [210, 26, 0], [284, 6, 0]] as const) {
    g.fillStyle = '#fff6c9';
    g.fillRect(x, y, 1 + big, 1 + big);
  }
  // The sun, sliced the way a sunset poster slices it.
  disc(g, CX, HORIZON - 4, 50, 50, '#fff0a0');
  disc(g, CX, HORIZON - 4, 44, 44, '#ffe066');
  g.fillStyle = SKY[7]!;
  for (const [y, h] of [[HORIZON - 34, 1], [HORIZON - 24, 2], [HORIZON - 13, 3]] as const) g.fillRect(CX - 52, y, 104, h);
  const cloud = (x: number, y: number, w: number, top: string, belly: string) => {
    disc(g, x, y, w, 7, belly);
    disc(g, x - w * 0.35, y - 5, w * 0.4, 8, top);
    disc(g, x + w * 0.2, y - 7, w * 0.45, 10, top);
    disc(g, x, y - 2, w * 0.9, 5, top);
    g.fillStyle = belly;
    g.fillRect(Math.round(x - w), y + 3, Math.round(w * 2), 3);
  };
  cloud(70, 62, 44, '#ff9fb5', '#c0489c');
  cloud(398, 48, 52, '#ffb38f', '#d4517f');
  cloud(322, 88, 26, '#ffc98a', '#e86a74');
  cloud(150, 96, 22, '#ffb08c', '#d85a80');
  // Far islands on the horizon.
  disc(g, 54, HORIZON + 2, 60, 15, '#4a1d86');
  disc(g, 20, HORIZON + 2, 34, 23, '#4a1d86');
  disc(g, 440, HORIZON + 2, 70, 12, '#4a1d86');
  disc(g, 462, HORIZON + 2, 26, 20, '#4a1d86');
  const SEA = ['#8f3aa6', '#6c2c9a', '#4f2488', '#3a1d76', '#2b1763', '#211252'];
  SEA.forEach((fill, i) => {
    const y = HORIZON + Math.round(((H - HORIZON) * i * i) / (SEA.length * SEA.length) + i * 4);
    g.fillStyle = fill;
    g.fillRect(0, y, W, H - y);
    if (i > 0) for (let x = i % 2; x < W; x += 2) g.fillRect(x, y - 1, 1, 1);
  });
  return canvas;
}

/** Every floor pixel's distance from the middle (in arenas) and its angle, worked out once. */
const FLOOR_W = S * 2 + 2;
const FLOOR_H = Math.ceil(S * Q) * 2 + 2;
const floorDist = new Float32Array(FLOOR_W * FLOOR_H);
const floorTurn = new Float32Array(FLOOR_W * FLOOR_H);
for (let py = 0; py < FLOOR_H; py++) {
  for (let px = 0; px < FLOOR_W; px++) {
    const u = (px - FLOOR_W / 2 + 0.5) / S;
    const v = (py - FLOOR_H / 2 + 0.5) / (S * Q);
    floorDist[py * FLOOR_W + px] = Math.hypot(u, v);
    floorTurn[py * FLOOR_W + px] = Math.atan2(v, u) / (2 * Math.PI) + 0.5;
  }
}
const rgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)] as const;
const FLOOR = {
  a: rgb('#ffe9b8'),
  b: rgb('#ffd590'),
  ring: rgb('#ff9a5c'),
  hub: rgb('#ff6f91'),
  star: rgb('#ffdf4d'),
  rimA: rgb('#ffdf4d'),
  rimB: rgb('#ff4f7b'),
  warn: rgb('#ffffff'),
  ink: rgb(INK),
};

export interface Scene {
  draw(snaps: { prev: Snap | null; cur: Snap }, players: Array<{ id: string; avatar: Avatar }>, serverNow: number): void;
}

/** Paints the whole stage onto `canvas` each time `draw` is called. */
export function createScene(canvas: HTMLCanvasElement): Scene {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  const sky = backdrop();
  const floorCanvas = document.createElement('canvas');
  floorCanvas.width = FLOOR_W;
  floorCanvas.height = FLOOR_H;
  const floorPaint = floorCanvas.getContext('2d')!;
  const floorPixels = floorPaint.createImageData(FLOOR_W, FLOOR_H);

  function sea(t: number): void {
    // The sun's path on the water, and a few glints either side.
    for (let y = HORIZON + 3, row = 0; y < H; y += 3 + Math.floor(row / 3), row++) {
      const wide = 10 + row * 3;
      const sway = Math.round(Math.sin(t / 700 + row * 1.3) * 4);
      g.fillStyle = row % 2 ? '#ffb054' : '#ff7f68';
      g.fillRect(CX - wide / 2 + sway, y, wide, 1);
      g.fillStyle = '#b65ad1';
      for (const side of [-1, 1]) {
        const x = CX + side * (70 + ((row * 53) % 150)) + Math.round(Math.sin(t / 900 + row) * 6);
        g.fillRect(x, y, 6 + (row % 3) * 3, 1);
      }
    }
  }

  function floor(radius: number, shrinking: boolean, t: number): void {
    const rx = radius * S;
    const ry = rx * Q;
    disc(g, CX, CY + WALL + 9, rx + 8, ry + 5, 'rgba(27, 13, 60, 0.45)');
    disc(g, CX, CY + WALL + 2, rx + 2, ry + 2, INK);
    disc(g, CX, CY + WALL, rx, ry, '#7c1d63');
    disc(g, CX, CY + WALL - 5, rx, ry, '#b52a72');
    disc(g, CX, CY + WALL - 10, rx, ry, '#e2487f');
    disc(g, CX, CY, rx + 2, ry + 2, INK);
    const px = floorPixels.data;
    const blink = shrinking && Math.floor(t / 180) % 2 === 0;
    for (let i = 0; i < floorDist.length; i++) {
      const d = floorDist[i]!;
      if (d > radius) {
        px[i * 4 + 3] = 0;
        continue;
      }
      const turn = floorTurn[i]!;
      const c =
        d > radius - 0.07
          ? Math.floor(turn * 32) % 2
            ? blink ? FLOOR.warn : FLOOR.rimA
            : FLOOR.rimB
          : d > radius - 0.085
            ? FLOOR.ink
            : d < 0.05
              ? FLOOR.star
              : d < 0.11
                ? FLOOR.hub
                : d > 0.4 && d < 0.43
                  ? FLOOR.ring
                  : Math.floor(turn * 12) % 2
                    ? FLOOR.a
                    : FLOOR.b;
      px[i * 4] = c[0];
      px[i * 4 + 1] = c[1];
      px[i * 4 + 2] = c[2];
      px[i * 4 + 3] = 255;
    }
    floorPaint.putImageData(floorPixels, 0, 0);
    g.drawImage(floorCanvas, CX - FLOOR_W / 2, CY - FLOOR_H / 2);
  }

  function arrow(sx: number, sy: number, aim: number, power: number, fill: string): void {
    const dx = Math.cos(aim);
    const dy = Math.sin(aim) * Q;
    const far = TUBE + 13 + power * 12;
    const size = 6 + power * 4;
    for (const [d, r] of [[TUBE + 4, 2], [TUBE + 9 + power * 5, 3]] as const) {
      g.fillStyle = INK;
      g.fillRect(Math.round(sx + dx * d) - r, Math.round(sy + dy * d) - r, r * 2, r * 2);
      g.fillStyle = fill;
      g.fillRect(Math.round(sx + dx * d) - r + 1, Math.round(sy + dy * d) - r + 1, r * 2 - 2, r * 2 - 2);
    }
    const head = (grow: number): Array<[number, number]> => {
      const s = size + grow;
      const len = Math.hypot(dx, dy) || 1;
      const [ux, uy] = [dx / len, dy / len];
      const [cx, cy] = [sx + dx * far, sy + dy * far];
      return [
        [cx + ux * s, cy + uy * s],
        [cx - ux * s * 0.5 - uy * s * 0.9, cy - uy * s * 0.5 + ux * s * 0.9],
        [cx - ux * s * 0.5 + uy * s * 0.9, cy - uy * s * 0.5 - ux * s * 0.9],
      ];
    };
    tri(g, head(2.5), INK);
    tri(g, head(0), fill);
  }

  function tube(sx: number, sy: number, wide: number, [, main, shade, light]: (typeof colors)[number], front: boolean): void {
    const rx = TUBE + 2 + wide;
    const ry = Math.round(rx * Q);
    g.save();
    if (front) {
      g.beginPath();
      g.rect(sx - rx - 3, sy + 3, rx * 2 + 6, ry + 6);
      g.clip();
    }
    disc(g, sx, sy, rx + 2, ry + 2, INK);
    disc(g, sx, sy + 1, rx, ry, shade);
    disc(g, sx, sy - 2, rx, ry - 2, main);
    disc(g, sx - rx * 0.45, sy - ry * 0.55, rx * 0.28, 2, light);
    if (!front) disc(g, sx, sy - 1, rx * 0.5, ry * 0.45, INK);
    g.restore();
  }

  function splash(sx: number, sy: number, age: number): void {
    const k = age / 700;
    if (k >= 1) return;
    disc(g, sx, sy, 10 + k * 26, 3 + k * 6, k < 0.5 ? '#ffffff' : '#ffc4e1');
    disc(g, sx, sy, 6 + k * 24, 2 + k * 5, '#4f2488');
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI + 0.2;
      const up = Math.sin(k * Math.PI) * (18 + (i % 3) * 8);
      g.fillRect(Math.round(sx + Math.cos(a) * (8 + k * 22)), Math.round(sy - up), 2, 2);
    }
  }

  return {
    draw({ prev, cur }, players, serverNow) {
      const { view } = cur;
      const t = serverNow;
      const mix = prev ? Math.min(1, Math.max(0, (performance.now() - cur.got) / TICK_MS)) : 1;
      const elapsed = Math.min(view.at, t) - view.startsAt;
      const radius = floorAt(elapsed);
      const shrinking = view.phase === 'play' && radius < 1 && floorAt(elapsed + 100) < radius;

      const hardest = view.bumps.reduce((most, [at, , , speed]) => (t - at < 140 ? Math.max(most, speed) : most), 0);
      const shake = hardest > 1 ? Math.round(Math.min(3, hardest)) : 0;
      g.setTransform(1, 0, 0, 1, shake && Math.round(Math.sin(t / 17) * shake), shake && Math.round(Math.cos(t / 13) * shake));
      g.drawImage(sky, 0, 0);
      sea(t);

      const cast = players
        .filter((p) => p.id in view.buddies)
        .map((p) => {
          const b = view.buddies[p.id]!;
          const was = prev?.view.buddies[p.id];
          const x = was && b.out === null ? was.x + (b.x - was.x) * mix : b.x;
          const y = was && b.out === null ? was.y + (b.y - was.y) * mix : b.y;
          return { p, b, x, y };
        })
        .sort((a, z) => a.y - z.y);

      // Arrows go on last, so no head or hat ever hides where a buddy is aiming.
      const arrows: Array<() => void> = [];
      const body = ({ p, b, x, y }: (typeof cast)[number]) => {
        const look = colors[p.avatar.color]!;
        let sx = Math.round(CX + x * S);
        let sy = Math.round(CY + y * S * Q);
        let action: Action = view.phase === 'ready' ? 'ready' : 'idle';
        let since = t;
        if (b.out !== null) {
          // Off the edge: keep sliding outwards and drop into the sea.
          const age = t - b.out;
          const far = Math.hypot(b.x, b.y) || 1;
          sx += Math.round((b.x / far) * age * 0.05);
          sy += Math.round((b.y / far) * age * 0.05 * Q);
          const drop = 0.00028 * age * age;
          const water = WALL + 10;
          if (drop >= water) {
            splash(sx, Math.min(sy + water, H - 11), age - Math.sqrt(water / 0.00028));
            return;
          }
          sy += Math.round(drop);
          action = 'fall';
          since = age;
        } else if (view.phase === 'over' && view.winners.includes(p.id)) {
          action = 'win';
        } else if (b.hit !== null && t - b.hit < 480) {
          action = 'hit';
          since = t - b.hit;
        } else if (b.charge !== null && t >= b.charge) {
          action = 'crouch';
          since = t - b.charge;
        }
        const power = b.charge !== null && view.phase === 'play' ? powerOf(t - b.charge) : 0;
        const full = power >= 1;
        if (full) sx += Math.floor(t / 40) % 2 ? 1 : -1;
        const aim = aimAt(b, view.startsAt, t);
        const pointer = full && Math.floor(t / 90) % 2 ? '#ffffff' : power > 0 ? '#ffdf4d' : look[3];
        const aiming = b.out === null && view.phase !== 'over';
        if (b.out === null) disc(g, sx, sy + 5, TUBE + 5, (TUBE + 5) * Q, 'rgba(27, 13, 60, 0.3)');
        tube(sx, sy, power * 3, look, false);
        g.drawImage(avatarCanvas(p.avatar, action, frameAt(clips[action], since)), sx - 36, sy + 7 - 60 + Math.round(power * 2));
        tube(sx, sy, power * 3, look, true);
        if (aiming) arrows.push(() => arrow(sx, sy, aim, power, pointer));
      };

      // Whoever falls off the far side drops behind the float.
      for (const one of cast) if (one.b.out !== null && one.y < 0) body(one);
      floor(radius, shrinking, t);
      for (const one of cast) if (one.b.out === null) body(one);
      for (const one of cast) if (one.b.out !== null && one.y >= 0) body(one);
      for (const paint of arrows) paint();

      for (const [at, x, y, speed] of view.bumps) {
        const k = (t - at) / 320;
        if (k < 0 || k >= 1) continue;
        const sx = CX + x * S;
        const sy = CY + y * S * Q - 14;
        const reach = 6 + k * (12 + Math.min(3, speed) * 8);
        const size = k < 0.5 ? 3 : 2;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * 2 * Math.PI + 0.4;
          g.fillStyle = i % 2 ? '#ffffff' : '#ffdf4d';
          g.fillRect(Math.round(sx + Math.cos(a) * reach), Math.round(sy + Math.sin(a) * reach * 0.8), size, size);
        }
        if (k < 0.35) disc(g, sx, sy, 5, 5, '#ffffff');
      }
    },
  };
}
