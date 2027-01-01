// Temporary: see legacy.tsx.
import { HEAD_PIN_X, LANE_END, PIN_SPOTS, bumperY, type Setup } from './physics';
import type { Alleys } from './racks';

/**
 * The lane and the sky, painted here for this game, plank by plank and band by band. Canvases are a few hundred
 * pixels wide and shown with `image-rendering: pixelated`. The pins, the balls and everything that pops off them are
 * the console's sprites, laid over the lane by `ui.tsx`; `laneMap` says where.
 */

const INK = '#1b0d3c';

// ---------- The lane ----------

export const LANE_H = 44;
/** The bowler's run-up, left of the foul line. */
export const APPROACH = 40;
const PIT = 16;
const LANE_TOP = 7;
const LANE_BOTTOM = 37;
const ACROSS = LANE_BOTTOM - LANE_TOP;
const MID = (LANE_TOP + LANE_BOTTOM) / 2;
/** Where the pin deck starts, a little ahead of the head pin. */
const DECK_X = HEAD_PIN_X - 0.45;
const DECK_SCALE_MIN = 30;
const DECK_SCALE_MAX = 46;

/** How lane positions land on a canvas `width` px wide: the long run stretches, the pin deck keeps its shape. */
export function laneMap(width: number) {
  const room = width - APPROACH - PIT;
  const deck = Math.max(DECK_SCALE_MIN, Math.min(DECK_SCALE_MAX, room / LANE_END));
  const run = (room - (LANE_END - DECK_X) * deck) / DECK_X;
  return {
    x: (x: number) => APPROACH + (x <= DECK_X ? x * run : DECK_X * run + (x - DECK_X) * deck),
    y: (y: number) => MID + y * ACROSS,
  };
}

/** The boards from one side of the lane to the other, and the lines between them. */
const BOARDS: Record<Alleys | 'pins', { boards: string[]; grain: string }> = {
  pins: { boards: ['#f6b85e', '#fbc56c', '#ffd27a', '#fbc56c', '#f6b85e', '#efaa50'], grain: '160 84 28' },
  racks: { boards: ['#7fd6cf', '#95e2d8', '#aeeee0', '#95e2d8', '#7fd6cf', '#6cc7c4'], grain: '28 98 122' },
  bumpers: { boards: ['#5a48b8', '#6856c8', '#7766d8', '#6856c8', '#5a48b8', '#4e3da8'], grain: '30 16 84' },
};

/** The lane with nothing on it. Painted once per size and rack. */
export function paintLane(g: CanvasRenderingContext2D, width: number, look?: Alleys, { rack = PIN_SPOTS, bumpers = [] }: Setup = {}): void {
  const { boards, grain } = BOARDS[look ?? 'pins'];
  const at = laneMap(width);
  const foul = APPROACH;
  const end = Math.round(at.x(LANE_END));
  g.fillStyle = INK;
  g.fillRect(0, 0, width, LANE_H);

  // The approach: darker boards, laid across.
  for (let x = 1; x < foul; x += 5) {
    g.fillStyle = (x / 5) % 2 ? '#c9743a' : '#d5823f';
    g.fillRect(x, 2, 4, LANE_H - 4);
  }
  g.fillStyle = '#ffd98a';
  for (const y of [14, 22, 30]) g.fillRect(foul - 12, y, 2, 2);

  // The gutters.
  for (const top of [2, LANE_BOTTOM + 1]) {
    g.fillStyle = '#3a2a7c';
    g.fillRect(foul, top, end - foul, 4);
    g.fillStyle = '#5a45b0';
    g.fillRect(foul, top + (top === 2 ? 3 : 0), end - foul, 1);
  }

  // Rails in place of the gutters, with a light every so often.
  if (bumpers.length) {
    for (const top of [2, LANE_BOTTOM + 1]) {
      g.fillStyle = '#ff4f8b';
      g.fillRect(foul, top, end - foul, 4);
      g.fillStyle = '#ffb3d1';
      g.fillRect(foul, top + 1, end - foul, 1);
      g.fillStyle = '#fff3a6';
      for (let x = foul + 5; x < end - 2; x += 12) g.fillRect(x, top + 1, 2, 2);
    }
  }

  // The boards, laid along the lane, lighter down the middle.
  const each = ACROSS / boards.length;
  boards.forEach((color, i) => {
    g.fillStyle = color;
    g.fillRect(foul, LANE_TOP + i * each, end - foul, each);
    g.fillStyle = `rgb(${grain} / 0.35)`;
    g.fillRect(foul, LANE_TOP + (i + 1) * each - 1, end - foul, 1);
  });
  // Board ends, staggered.
  g.fillStyle = `rgb(${grain} / 0.4)`;
  for (let x = foul + 17, i = 0; x < end; x += 23, i++) g.fillRect(x, LANE_TOP + ((i * 2) % boards.length) * each, 1, each);

  // The foul line, the aiming arrows and the pin spots.
  g.fillStyle = INK;
  g.fillRect(foul, LANE_TOP, 2, ACROSS);
  g.fillStyle = '#ff4f6d';
  const arrows = Math.round(at.x(1.5));
  for (const [dy, dx] of [[0, 4], [-6, 0], [6, 0], [-11, -4], [11, -4]] as const) {
    const y = Math.round(MID + dy);
    g.fillRect(arrows + dx, y - 1, 4, 2);
    g.fillRect(arrows + dx + 4, y - 1, 1, 1);
    g.fillRect(arrows + dx - 1, y - 2, 2, 4);
  }
  g.fillStyle = `rgb(${grain} / 0.55)`;
  for (const spot of rack) g.fillRect(Math.round(at.x(spot.x)) - 1, Math.round(at.y(spot.y)) - 1, 3, 2);

  // The slots the bumpers slide in.
  for (const { x } of bumpers) {
    const reach = bumperY({ x, start: 0 }, 0);
    const left = Math.round(at.x(x));
    const top = Math.round(at.y(-reach));
    g.fillStyle = INK;
    g.fillRect(left - 2, top - 1, 4, Math.round(at.y(reach)) - top + 2);
    g.fillStyle = '#57f5ce';
    g.fillRect(left - 1, top, 2, Math.round(at.y(reach)) - top);
  }

  // The pit: a dark drop with a striped curtain behind it.
  g.fillStyle = '#24184f';
  g.fillRect(end, 2, width - end - 1, LANE_H - 4);
  for (let y = 2; y < LANE_H - 2; y += 4) {
    g.fillStyle = (y / 4) % 2 < 1 ? '#ff7a59' : '#ffdf4d';
    g.fillRect(width - 7, y, 6, 4);
  }
  g.fillStyle = INK;
  g.fillRect(width - 8, 2, 1, LANE_H - 4);
}

/** The sweep bar across the lane at `x`, in lane widths, over `paintLane`'s picture. */
export function paintSweep(g: CanvasRenderingContext2D, width: number, x: number): void {
  const left = Math.round(laneMap(width).x(x));
  g.fillStyle = INK;
  g.fillRect(left - 1, LANE_TOP - 4, 5, ACROSS + 8);
  g.fillStyle = '#57f5ce';
  g.fillRect(left, LANE_TOP - 3, 3, ACROSS + 6);
  g.fillStyle = '#c9fff1';
  g.fillRect(left, LANE_TOP - 3, 1, ACROSS + 6);
}

// ---------- The sky over the boardwalk ----------

export const SKY_H = 64;

const SKIES: Record<Alleys | 'pins', { bands: string[]; sun: [rim: string, face: string]; sunAt: number; stars: boolean; sea: [string, string]; path: [string, string] }> = {
  pins: {
    bands: ['#3b2a8f', '#5a35a8', '#8a3fb0', '#c2479f', '#f0597f', '#ff8a5c', '#ffb84d'],
    sun: ['#fff3a6', '#ffdf4d'], sunAt: 44, stars: true, sea: ['#2f2a8c', '#3a35a3'], path: ['#ff8a5c', '#ffdf4d'],
  },
  racks: {
    bands: ['#2f7fe6', '#3f97f0', '#55b2f8', '#74ccfb', '#97e0fa', '#bdeff2', '#e6f8dc'],
    sun: ['#ffffff', '#fff3a6'], sunAt: 26, stars: false, sea: ['#1f9fc4', '#2fb4d2'], path: ['#7fe3ea', '#fff8ec'],
  },
  bumpers: {
    bands: ['#120c3a', '#1a144a', '#251a5c', '#33206e', '#4a2882', '#6a2f92', '#8c3a9c'],
    sun: ['#ffffff', '#d9e6ff'], sunAt: 26, stars: true, sea: ['#1a1450', '#231b63'], path: ['#8f7fe0', '#e6e0ff'],
  },
};

/** The big wheel on the pier: cabins on a rim, by day in fairground paint, by night lit up. */
function paintWheel(g: CanvasRenderingContext2D, cx: number, night: boolean): void {
  const [cy, r] = [27, 17];
  const steel = night ? '#6f5fd0' : '#fff8ec';
  const dot = (x: number, y: number, size: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(Math.round(x - size / 2), Math.round(y - size / 2), size, size);
  };
  // Its legs, down to the pier.
  for (let y = cy; y < 46; y++) for (const side of [-1, 1]) dot(cx + side * (y - cy) * 0.5, y, 2, night ? '#3d2f8f' : '#e2587c');
  for (let k = 0; k < 10; k++) {
    const angle = (Math.PI * k) / 5 + 0.3;
    for (let d = 2; d < r; d += 1) dot(cx + Math.cos(angle) * d, cy + Math.sin(angle) * d, 1, steel);
  }
  for (let k = 0; k < 120; k++) dot(cx + Math.cos((Math.PI * k) / 60) * r, cy + Math.sin((Math.PI * k) / 60) * r, 1, steel);
  const cabins = night ? ['#ff4f8b', '#57f5ce', '#ffdf4d'] : ['#ff5d73', '#ffcf4d', '#7a5ce0'];
  for (let k = 0; k < 10; k++) {
    const angle = (Math.PI * k) / 5 + 0.3;
    const [x, y] = [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r + 1];
    dot(x, y, 5, INK);
    dot(x, y, 3, cabins[k % cabins.length]!);
  }
  dot(cx, cy, 5, INK);
  dot(cx, cy, 3, night ? '#fff3a6' : '#ffcf4d');
}

/**
 * The sky over the sea, with a string of lights: the backdrop above the lanes. A striped sunset, a fairground morning
 * or a moonlit night. The palms and lamps in front of it are the kit's.
 */
export function paintSky(g: CanvasRenderingContext2D, width: number, look?: Alleys): void {
  const { bands, sun, sunAt, stars, sea, path } = SKIES[look ?? 'pins'];
  const horizon = 44;
  bands.forEach((color, i) => {
    const top = Math.round((i * horizon) / bands.length);
    g.fillStyle = color;
    g.fillRect(0, top, width, horizon - top);
    // Dither one band into the next.
    if (i > 0) for (let x = i % 2; x < width; x += 2) g.fillRect(x, top - 1, 1, 1);
  });

  // The sun, cut by stripes as it meets the water.
  const cx = Math.round(width * (look ? 0.67 : 0.5));
  const r = look ? 11 : 22;
  for (let y = -r; y <= (look ? r : 0); y++) {
    const half = Math.round(Math.sqrt(r * r - y * y));
    const row = sunAt + y;
    if (!look && y > -9 && (y + 9) % 3 === 2) continue;
    g.fillStyle = sun[y < -r / 2 - 1 ? 0 : 1];
    g.fillRect(cx - half, row, half * 2, 1);
  }

  // Stars, more of them higher up.
  if (stars) for (let i = 0; i < width / 5; i++) {
    const x = (i * 97 + 13) % width;
    const y = (i * 41) % 20;
    g.fillStyle = i % 3 ? '#c9b9ff' : '#ffffff';
    g.fillRect(x, y, 1, 1);
  }

  // The sea, with the sun's path on it.
  for (let y = horizon; y < SKY_H; y++) {
    g.fillStyle = (y - horizon) % 4 < 2 ? sea[0] : sea[1];
    g.fillRect(0, y, width, 1);
  }
  for (let y = horizon + 1, i = 0; y < SKY_H; y += 2, i++) {
    const half = 20 - i * 1.5 + (i % 2) * 4;
    g.fillStyle = path[i % 2 ? 0 : 1];
    g.fillRect(Math.round(cx - half), y, Math.round(half * 2), 1);
  }

  if (look) paintWheel(g, Math.round(width * 0.29), look === 'bumpers');

  // A string of lights, sagging between posts.
  const lights = ['#ffdf4d', '#57f5ce', '#ff4f6d', '#fff8ec'];
  const span = 46;
  for (let x = 0; x < width; x++) {
    const sag = Math.round(5 * Math.sin((Math.PI * (x % span)) / span));
    g.fillStyle = INK;
    g.fillRect(x, 3 + sag, 1, 1);
    if (x % 8 === 4) {
      g.fillRect(x - 1, 4 + sag, 3, 3);
      g.fillStyle = lights[Math.floor(x / 8) % lights.length]!;
      g.fillRect(x, 5 + sag, 1, 1);
      g.fillRect(x - 1, 5 + sag, 3, 1);
      g.fillRect(x, 4 + sag, 1, 3);
    }
  }
}
