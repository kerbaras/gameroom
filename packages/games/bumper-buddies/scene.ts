import { CELL, clips, colors, duration, frameAt, type Action, type Avatar } from '@tapup/engine/avatar';
import { avatarCanvas } from '@tapup/engine/client/avatar';
import { effectCanvas } from '@tapup/engine/client/sprites';
import type { Stage, Texture } from '@tapup/engine/client/stage';
import { effectClips, type Effect } from '@tapup/engine/sprites';
import { BUDDY_R, TICK_MS, aimAt, floorAt, powerOf, type Bump } from './logic';
import { EAST, NORTH, SOUTH, TILE, WEST, fish, fixture, ready, tile, type Fish, type Fixture, type PutPart } from './sprites';

/** The scene is a small picture, scaled up with hard pixels. */
export const W = 480;
export const H = 270;
const CX = 240;
const CY = 140;
/** Picture pixels per arena radius, and how much the floor is squashed by looking at it from the side. */
const S = 140;
const Q = 0.6;
const WALL = 14;
const INK = '#1b0d3c';
const TUBE = Math.round(BUDDY_R * S);
/** Going overboard: how far down the water is, how fast a buddy drops to it and so how long the drop takes. */
const DROP = WALL + 10;
const GRAVITY = 0.00028;
export const FALL_MS = Math.sqrt(DROP / GRAVITY);
const RIPPLE_MS = duration(effectClips.ripple);
/** A bump at least this fast gets a shock ring as well as the impact. */
const HARD = 1;
/** The rows of the picture a swimmer's tube keeps to: the score chips lie over the water above them, and who won is said below. */
export const SWIM = { top: 70, bottom: 220 };
/** How long a swimmer takes to get round the rim to them. */
export const ROUND_MS = 1_400;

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
  ice: boolean;
  hole: number;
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

/** A filled triangle with hard pixel edges, as one run of pixels for each of its rows. */
function tri(p: Array<[number, number]>, run: (x: number, y: number, w: number) => void): void {
  const [[ax, ay], [bx, by], [cx, cy]] = p as [[number, number], [number, number], [number, number]];
  const side = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2);
  for (let y = Math.floor(Math.min(ay, by, cy)); y <= Math.max(ay, by, cy); y++) {
    let from = 0;
    let wide = 0;
    for (let x = Math.floor(Math.min(ax, bx, cx)); x <= Math.max(ax, bx, cx); x++) {
      const d1 = side(x, y, ax, ay, bx, by);
      const d2 = side(x, y, bx, by, cx, cy);
      const d3 = side(x, y, cx, cy, ax, ay);
      if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)) && !wide++) from = x;
    }
    if (wide) run(from, y, wide);
  }
}

/**
 * Where a buddy that left the float at (`x`, `y`) is `age` ms later, as the middle of its tube in the picture: it slides
 * on outwards and drops to the water. `rim` is the float's radius when it left.
 */
function overboard(x: number, y: number, rim: number, age: number): [number, number] {
  const far = Math.hypot(x, y) || 1;
  const slide = age * 0.05;
  const sx = Math.min(W - 20, Math.max(20, Math.round(CX + x * S) + Math.round((x / far) * slide)));
  const sy = Math.min(H - DROP - 12, Math.round(CY + y * S * Q) + Math.round((y / far) * slide * Q)) + Math.round(GRAVITY * age * age);
  if (y >= 0) return [sx, sy];
  // The far side has no room to drop: land clear of the rim, so the float never hides a swimmer.
  const rx = rim * S + 2;
  const across = Math.min(1, Math.abs(sx - CX) / rx);
  const clear = Math.round(CY - (rx * Q + 2) * Math.sqrt(1 - across * across) - TUBE * Q - 8);
  // It is lifted there over the drop, not all at once.
  return [sx, sy + Math.round(Math.min(0, clear - sy) * (age / FALL_MS))];
}

/**
 * Where a buddy that went overboard at (`x`, `y`) is `age` ms later. Straight out from the float's far or near edge it
 * would swim under the score chips or under who won, so from there it drops and swims on round the rim, to the first
 * spot in open water.
 */
export function afloat(x: number, y: number, rim: number, age: number): [number, number] {
  const far = Math.hypot(x, y) || 1;
  /** The way out turned towards the float's side, all the way at 0. */
  const turned = (keep: number): [number, number] => {
    const v = (y / far) * keep;
    return [(x < 0 ? -far : far) * Math.sqrt(1 - v * v), far * v];
  };
  const open = (keep: number) => {
    const [, sy] = overboard(...turned(keep), rim, FALL_MS);
    return sy >= SWIM.top && sy <= SWIM.bottom;
  };
  let [least, most] = [0, 1];
  if (open(most)) least = most;
  else {
    for (let i = 0; i < 12; i++) {
      const keep = (least + most) / 2;
      if (open(keep)) least = keep;
      else most = keep;
    }
  }
  const [tx, ty] = turned(least);
  const swum = Math.min(1, age / ROUND_MS);
  const drift = swum * swum * (3 - 2 * swum);
  return overboard(x + (tx - x) * drift, y + (ty - y) * drift, rim, Math.min(age, FALL_MS));
}

/** The lagoon is a map of kit tiles, 15 by 9, sitting 9 px above the picture so the float is in the middle of it. */
const COLS = 15;
const ROWS = 9;
const MAP_Y = -9;
/** `#` is a sand bank, `.` open water. */
const MAP = [
  '###.........###',
  '#............##',
  '...............',
  '...............',
  '...............',
  '...............',
  '...............',
  '##...........##',
  '####.......####',
];
const sand = (x: number, y: number) => MAP[y]?.[x] === '#';
/** What stands on the banks and in the shallows, by where its foot is. */
const SCENERY: Array<[Fixture, number, number]> = [
  ['palm', 22, 26],
  ['rock', 16, 46],
  ['palm', 452, 22],
  ['rock', 408, 14],
  ['reed', 100, 30],
  ['coral', 410, 46],
  ['reed', 456, 66],
  ['coral', 30, 70],
  ['rock', 14, 246],
  ['palm', 44, 258],
  ['palm', 462, 250],
  ['rock', 420, 266],
  ['reed', 92, 240],
  ['coral', 398, 236],
];
/** Marker buoys around where the float starts, far side first. */
const BUOYS: Array<[number, number]> = [[112, 66], [368, 66], [240, 46], [68, 148], [412, 148], [130, 240], [350, 240]];
/** Fish swim to and fro in open water: which one, its row, the two ends of its run, its speed (px a second) and a head start (ms). */
const SHOAL: Array<[Fish, number, number, number, number, number]> = [
  ['koi', 78, -40, W + 40, 14, 0],
  ['puffer', 122, -40, W + 40, 9, 31_000],
  ['reefShark', 196, -40, W + 40, 18, 9_000],
  ['koi', 252, 146, 334, 12, 4_000],
];
export const WATER = '#27b6f0';

/** The lagoon's four drawings: its water tiles come in four variants, shown in turn to make the water move. */
function lagoon(): HTMLCanvasElement[] {
  return [0, 1, 2, 3].map((phase) => {
    const canvas = sized(W, H);
    const g = canvas.getContext('2d')!;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const here = sand(x, y);
        // Off the map counts as more of the same, so no shore is drawn along the picture's edge.
        const same = (dx: number, dy: number) => x + dx < 0 || x + dx >= COLS || y + dy < 0 || y + dy >= ROWS || sand(x + dx, y + dy) === here;
        const mask = (same(0, -1) ? NORTH : 0) | (same(1, 0) ? EAST : 0) | (same(0, 1) ? SOUTH : 0) | (same(-1, 0) ? WEST : 0);
        const variant = x * 7 + y * 13;
        tile(g, here ? 'dunes' : 'lagoon', mask, here ? variant : variant + phase, x * TILE, MAP_Y + y * TILE);
      }
    }
    return canvas;
  });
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
/** The box the float is painted in: its deck, its wall and the shade under it. */
const FLOAT = { x: CX - S - 10, y: CY - FLOOR_H / 2, w: S * 2 + 20, h: FLOOR_H + WALL + 16 };
/** The float shrinks and a tube swells in steps this many to a pixel, so each is painted again only when it would look different. */
const STEPS = 4;
/** Half the side of the square a fully swollen tube is painted in. */
const TUBE_BOX = TUBE + 8;
const packed = (hex: string) => parseInt(hex.slice(1), 16);
const rgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)] as const;
const FLOOR = {
  plank: rgb('#e8823c'),
  rimA: rgb('#ffdf4d'),
  rimB: rgb('#ff4f7b'),
  warn: rgb('#ffffff'),
  ink: rgb(INK),
  walls: ['#7c2f33', '#a3472d', '#c9642f'],
};
/** The floe of the ice level: the same deck frozen over, with a rim of the lagoon's own blues. */
const ICE = {
  ...FLOOR,
  plank: rgb('#c4ecff'),
  rimA: rgb('#ffffff'),
  rimB: rgb('#49b8f2'),
  warn: rgb('#ffdf4d'),
  walls: ['#2f6fa8', '#4a93cc', '#7cc0e6'],
};
/** The water seen through a float's hole, in the float's shade. */
const DEEP = '#178ad0';

export interface Scene {
  draw(snaps: { prev: Snap | null; cur: Snap }, players: Array<{ id: string; avatar: Avatar }>, serverNow: number): void;
}

function sized(w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

/** Draws the whole scene on `stage` each time `draw` is called. */
export function createScene(stage: Stage): Scene {
  // How far a hard bump has shaken the picture.
  let shakeX = 0;
  let shakeY = 0;
  const put = (texture: Texture, x: number, y: number, w: number, h: number) => stage.put(texture, x + shakeX, y + shakeY, w, h);
  const fill = (color: number, x: number, y: number, w: number, h: number) => stage.fill(color, x + shakeX, y + shakeY, w, h);
  const putPart: PutPart = (sheet, sx, sy, sw, sh, x, y, w = sw) => put(stage.part(sheet, sx, sy, sw, sh), x, y, w, sh);

  const painted = new Map<string, HTMLCanvasElement>();
  /** A piece of the picture `w` by `h` pixels, painted once. It is kept for good, so only for keys that are few. */
  function piece(key: string, w: number, h: number, paint: (g: Paint) => void): Texture {
    let canvas = painted.get(key);
    if (!canvas) {
      painted.set(key, (canvas = sized(w, h)));
      paint(canvas.getContext('2d')!);
    }
    return stage.image(canvas, true);
  }

  const floatCanvas = sized(FLOAT.w, FLOAT.h);
  const g = floatCanvas.getContext('2d')!;
  g.translate(-FLOAT.x, -FLOAT.y);
  let floatLook = '';
  const floorCanvas = sized(FLOOR_W, FLOOR_H);
  const floorPaint = floorCanvas.getContext('2d', { willReadFrequently: true })!;
  const floorPixels = floorPaint.createImageData(FLOOR_W, FLOOR_H);
  // The float's deck and the lagoon are laid from kit tiles as soon as the sheets have loaded.
  let planks: Uint8ClampedArray | null = null;
  let water: HTMLCanvasElement[] | null = null;
  function lay(): void {
    if (water || !ready()) return;
    water = lagoon();
    for (let y = 0; y * TILE < FLOOR_H; y++) for (let x = 0; x * TILE < FLOOR_W; x++) tile(floorPaint, 'timber', 15, x * 5 + y * 3, x * TILE, y * TILE);
    planks = floorPaint.getImageData(0, 0, FLOOR_W, FLOOR_H).data;
  }

  /** One frame of a kit effect, centred on (`x`, `y`), `age` ms into it. A one-shot draws nothing once it has played. */
  function fx(name: Effect, x: number, y: number, age: number): void {
    const clip = effectClips[name];
    if (age < 0 || (!clip.loop && age >= duration(clip))) return;
    put(stage.image(effectCanvas(name, frameAt(clip, age)), true), Math.round(x) - CELL / 2, Math.round(y) - CELL / 2, CELL, CELL);
  }

  function sea(t: number): void {
    if (water) put(stage.image(water[Math.floor(t / 214) % 4]!, true), 0, 0, W, H);
    for (const [name, y, from, to, speed, start] of SHOAL) {
      const run = to - from;
      const along = (((t + start) / 1000) * speed) % (run * 2);
      fish(putPart, name, from + (along < run ? along : run * 2 - along), y + Math.round(Math.sin(t / 600 + start) * 2), t + start, along >= run);
    }
  }

  function floor(radius: number, shrinking: boolean, t: number, ice: boolean, hole: number): void {
    const size = Math.round(radius * S * STEPS) / STEPS / S;
    const blink = shrinking && Math.floor(t / 180) % 2 === 0;
    const look = [size, blink, ice, hole, planks !== null].join();
    if (look !== floatLook) {
      floatLook = look;
      paintFloat(size, blink, ice, hole);
      stage.repainted(floatCanvas);
    }
    put(stage.image(floatCanvas, true), FLOAT.x, FLOAT.y, FLOAT.w, FLOAT.h);
  }

  function paintFloat(radius: number, blink: boolean, ice: boolean, hole: number): void {
    const look = ice ? ICE : FLOOR;
    g.clearRect(FLOAT.x, FLOAT.y, FLOAT.w, FLOAT.h);
    const inner = radius * hole;
    const rx = radius * S;
    const ry = rx * Q;
    disc(g, CX, CY + WALL + 9, rx + 8, ry + 5, 'rgba(27, 13, 60, 0.45)');
    disc(g, CX, CY + WALL + 2, rx + 2, ry + 2, INK);
    disc(g, CX, CY + WALL, rx, ry, look.walls[0]!);
    disc(g, CX, CY + WALL - 5, rx, ry, look.walls[1]!);
    disc(g, CX, CY + WALL - 10, rx, ry, look.walls[2]!);
    disc(g, CX, CY, rx + 2, ry + 2, INK);
    // Through the hole: the far side of the float's wall, and the water at its foot.
    if (inner > 0) {
      disc(g, CX, CY, inner * S, inner * S * Q, look.walls[1]!);
      g.save();
      g.beginPath();
      g.ellipse(CX, CY, inner * S, inner * S * Q, 0, 0, 2 * Math.PI);
      g.clip();
      disc(g, CX, CY + WALL, inner * S, inner * S * Q, DEEP);
      g.restore();
    }
    const px = floorPixels.data;
    for (let i = 0; i < floorDist.length; i++) {
      const d = floorDist[i]!;
      if (d > radius || d < inner) {
        px[i * 4 + 3] = 0;
        continue;
      }
      const turn = floorTurn[i]!;
      const rim =
        d > radius - 0.07 ? (Math.floor(turn * 32) % 2 ? (blink ? look.warn : look.rimA) : look.rimB)
        : d > radius - 0.085 || (inner > 0 && d < inner + 0.015) ? look.ink
        : inner > 0 && d < inner + 0.045 ? look.rimA
        : null;
      // The centre ring is the deck itself, a shade darker.
      const shade = d > 0.4 && d < 0.43 ? 0.78 : 1;
      // Ice keeps the grain of the planks under it, as light and shadow.
      const grain = planks && ice ? 0.8 + (planks[i * 4 + 1]! / 255) * 0.45 : 1;
      const c =
        rim ??
        (ice ? ([look.plank[0] * shade * grain, look.plank[1] * shade * grain, look.plank[2] * shade * grain] as const)
        : planks ? ([planks[i * 4]! * shade, planks[i * 4 + 1]! * shade, planks[i * 4 + 2]! * shade] as const)
        : look.plank);
      px[i * 4] = c[0];
      px[i * 4 + 1] = c[1];
      px[i * 4 + 2] = c[2];
      px[i * 4 + 3] = 255;
    }
    floorPaint.putImageData(floorPixels, 0, 0);
    g.drawImage(floorCanvas, CX - FLOOR_W / 2, CY - FLOOR_H / 2);
  }

  function arrow(sx: number, sy: number, aim: number, power: number, color: number): void {
    const dx = Math.cos(aim);
    const dy = Math.sin(aim) * Q;
    const far = TUBE + 13 + power * 12;
    const size = 6 + power * 4;
    for (const [d, r] of [[TUBE + 4, 2], [TUBE + 9 + power * 5, 3]] as const) {
      fill(packed(INK), Math.round(sx + dx * d) - r, Math.round(sy + dy * d) - r, r * 2, r * 2);
      fill(color, Math.round(sx + dx * d) - r + 1, Math.round(sy + dy * d) - r + 1, r * 2 - 2, r * 2 - 2);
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
    tri(head(2.5), (x, y, w) => fill(packed(INK), x, y, w, 1));
    tri(head(0), (x, y, w) => fill(color, x, y, w, 1));
  }

  function tube(sx: number, sy: number, swell: number, [name, main, shade, light]: (typeof colors)[number], front: boolean): void {
    const wide = Math.round(swell * STEPS) / STEPS;
    const side = TUBE_BOX * 2;
    const texture = piece(`tube:${name}:${wide}:${front}`, side, side, (g) => {
      const rx = TUBE + 2 + wide;
      const ry = Math.round(rx * Q);
      g.translate(TUBE_BOX, TUBE_BOX);
      if (front) {
        g.beginPath();
        g.rect(-TUBE_BOX, 3, side, ry + 6);
        g.clip();
      }
      disc(g, 0, 0, rx + 2, ry + 2, INK);
      disc(g, 0, 1, rx, ry, shade);
      disc(g, 0, -2, rx, ry - 2, main);
      disc(g, -rx * 0.45, -ry * 0.55, rx * 0.28, 2, light);
      if (!front) disc(g, 0, -1, rx * 0.5, ry * 0.45, INK);
    });
    put(texture, sx - TUBE_BOX, sy - TUBE_BOX, side, side);
  }

  /** The shade of a buddy on the deck. */
  function shadow(sx: number, sy: number): void {
    const side = TUBE_BOX * 2;
    const texture = piece('shadow', side, side, (g) => disc(g, TUBE_BOX, TUBE_BOX, TUBE + 5, (TUBE + 5) * Q, 'rgba(27, 13, 60, 0.3)'));
    put(texture, sx - TUBE_BOX, sy - TUBE_BOX, side, side);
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
      lay();
      if (shake) {
        // The sea also lies still under the shaken picture, so no gap opens along its edges.
        shakeX = shakeY = 0;
        sea(t);
      }
      shakeX = shake && Math.round(Math.sin(t / 17) * shake);
      shakeY = shake && Math.round(Math.cos(t / 13) * shake);
      sea(t);
      for (const [name, x, y] of SCENERY) if (y < CY) fixture(putPart, name, x, y, t + x * 9);
      for (const [x, y] of BUOYS) if (y < CY) fixture(putPart, 'buoy', x, y, t + x * 9);

      const cast = players
        .filter((p) => p.id in view.buddies)
        .map((p, seat) => {
          const b = view.buddies[p.id]!;
          const was = prev?.view.buddies[p.id];
          const x = was && b.out === null ? was.x + (b.x - was.x) * mix : b.x;
          const y = was && b.out === null ? was.y + (b.y - was.y) * mix : b.y;
          return { p, b, x, y, seat };
        })
        .sort((a, z) => a.y - z.y);

      // Arrows go on last, so no head or hat ever hides where a buddy is aiming.
      const arrows: Array<() => void> = [];
      const body = ({ p, b, x, y, seat }: (typeof cast)[number]) => {
        const look = colors[p.avatar.color]!;
        let sx = Math.round(CX + x * S);
        let sy = Math.round(CY + y * S * Q);
        let action: Action = view.phase === 'ready' ? 'ready' : 'idle';
        // Each seat bobs on its own beat, not all in step.
        let since = t + seat * 230;
        // How long ago an overboard buddy hit the water: it splashes, then swims where it landed.
        let wet: number | null = null;
        if (b.out !== null) {
          const age = Math.min(t - b.out, FALL_MS);
          const rim = floorAt(b.out - view.startsAt);
          if (Math.hypot(b.x, b.y) < rim * view.hole + 0.02) {
            // Into the hole: straight down into the water in the middle.
            sy += Math.round(GRAVITY * age * age);
          } else {
            // Off the edge: keep sliding outwards and drop into the lagoon.
            [sx, sy] = afloat(b.x, b.y, rim, t - b.out);
          }
          if (t - b.out >= FALL_MS) {
            wet = t - b.out - FALL_MS;
            sy += Math.round(Math.sin(t / 260 + sx));
            action = 'swim';
          } else {
            action = 'fall';
            since = age;
          }
        } else if (view.phase === 'over' && view.winners.includes(p.id)) {
          action = 'win';
          // The cheer starts from its first frame the moment the round is decided.
          since = Math.max(0, t - view.at);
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
        if (b.out === null) shadow(sx, sy + 5);
        if (wet !== null) fx('ripple', sx, sy + 6, wet % RIPPLE_MS);
        tube(sx, sy, power * 3, look, false);
        put(stage.image(avatarCanvas(p.avatar, action, frameAt(clips[action], since)), true), sx - 36, sy + 7 - 60 + Math.round(power * 2), CELL, CELL);
        tube(sx, sy, power * 3, look, true);
        if (wet !== null) fx('splash', sx, sy - 6, wet);
        if (action === 'hit') fx('stun', sx, sy - 44, since);
        if (action === 'win') fx('star', sx, sy - 52, t);
        if (aiming) arrows.push(() => arrow(sx, sy, aim, power, packed(pointer)));
      };

      // Whoever falls off the far side drops behind the float.
      for (const one of cast) if (one.b.out !== null && one.y < 0) body(one);
      floor(radius, shrinking, t, view.ice, view.hole);
      for (const [x, y] of BUOYS) if (y >= CY) fixture(putPart, 'buoy', x, y, t + x * 9);
      for (const one of cast) if (one.b.out === null) body(one);
      for (const one of cast) if (one.b.out !== null && one.y >= 0) body(one);
      for (const [name, x, y] of SCENERY) if (y >= CY) fixture(putPart, name, x, y, t + x * 9);
      for (const paint of arrows) paint();

      for (const [at, x, y, speed] of view.bumps) {
        const [sx, sy] = [CX + x * S, CY + y * S * Q - 14];
        if (speed > HARD) fx('shock', sx, sy, t - at);
        fx('impact', sx, sy, t - at);
      }
    },
  };
}
