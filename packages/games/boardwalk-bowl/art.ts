import { HEAD_PIN_X, LANE_END, PIN_SPOTS, type Body } from './physics';

/**
 * Every pixel of the alley, drawn here for this game: the sprites are small maps of palette letters
 * and the lane is painted plank by plank. Canvases are a few hundred pixels wide and shown with
 * `image-rendering: pixelated`.
 */

const INK = '#1b0d3c';
const PALETTE: Record<string, string> = {
  o: INK,
  w: '#fff8ec',
  s: '#d9cfe8',
  r: '#ff4f6d',
  h: '#ffffff',
  d: 'rgb(27 13 60 / 0.55)',
};

type Sprite = readonly string[];

const PIN: Sprite = [
  '..ooo..',
  '.owwso.',
  '.owwso.',
  '.orrro.',
  '..owo..',
  '.orrro.',
  '.owwso.',
  'owwwwso',
  'owwwwso',
  'owwwwso',
  'owwwsso',
  '.owsso.',
  '..ooo..',
];

const PIN_DOWN: Sprite = [
  '.oo..ooooo...',
  'owwooowwwwoo.',
  'owwrwrwwwwwwo',
  'owwrwrwwwwsso',
  'ossoooswssoo.',
  '.oo..ooooo...',
];

/** `c` is the bowler's colour, `k` a darker shade of it. */
const BALL: Sprite = [
  '..ooooo..',
  '.occccco.',
  'occhcccko',
  'ochccccko',
  'occccccko',
  'occccccko',
  'ockccckko',
  '.okkkkko.',
  '..ooooo..',
];
/** Where the finger holes show as the ball turns over. */
const HOLES: ReadonlyArray<ReadonlyArray<[number, number]>> = [
  [[5, 2], [6, 4], [4, 4]],
  [[4, 4], [5, 6], [3, 6]],
  [],
  [[3, 1], [5, 1]],
];

function stamp(g: CanvasRenderingContext2D, sprite: Sprite, left: number, top: number, colors = PALETTE): void {
  for (let y = 0; y < sprite.length; y++) {
    const row = sprite[y]!;
    for (let x = 0; x < row.length; x++) {
      const color = colors[row[x]!];
      if (!color) continue;
      g.fillStyle = color;
      g.fillRect(left + x, top + y, 1, 1);
    }
  }
}

/** A darker shade of a `#rrggbb` colour. */
export function shade(hex: string, by = 0.68): string {
  const n = parseInt(hex.slice(1), 16);
  const part = (shift: number) => Math.round(((n >> shift) & 255) * by);
  return `rgb(${part(16)} ${part(8)} ${part(0)})`;
}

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

/** The lane with nothing on it. Painted once per size. */
export function paintLane(g: CanvasRenderingContext2D, width: number): void {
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

  // The boards, laid along the lane, lighter down the middle.
  const boards = ['#f6b85e', '#fbc56c', '#ffd27a', '#fbc56c', '#f6b85e', '#efaa50'];
  const each = ACROSS / boards.length;
  boards.forEach((color, i) => {
    g.fillStyle = color;
    g.fillRect(foul, LANE_TOP + i * each, end - foul, each);
    g.fillStyle = 'rgb(160 84 28 / 0.35)';
    g.fillRect(foul, LANE_TOP + (i + 1) * each - 1, end - foul, 1);
  });
  // Board ends, staggered.
  g.fillStyle = 'rgb(160 84 28 / 0.4)';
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
  g.fillStyle = 'rgb(160 84 28 / 0.55)';
  for (const spot of PIN_SPOTS) g.fillRect(Math.round(at.x(spot.x)) - 1, Math.round(at.y(spot.y)) - 1, 3, 2);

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

export interface LaneScene {
  /** The bowler's colour, for the ball. */
  color: string;
  /** Standing or sliding pins, and the ball, in lane positions. */
  pins: Body[];
  ball: Body | null;
  /** How far the ball has rolled, in lane widths, to turn it over. */
  rolled: number;
  /** The sweep bar's position along the lane, or null when it is up. */
  sweep: number | null;
  /** A ball waiting on the approach for the bowler's next throw. */
  waiting: boolean;
}

/** Draws what stands and moves on a lane, over `paintLane`'s picture. */
export function paintScene(g: CanvasRenderingContext2D, width: number, scene: LaneScene): void {
  const at = laneMap(width);
  const ballColors = { ...PALETTE, c: scene.color, k: shade(scene.color) };
  const drawBall = (cx: number, cy: number, turn: number) => {
    g.fillStyle = PALETTE.d!;
    g.fillRect(cx - 3, cy + 4, 7, 2);
    stamp(g, BALL, cx - 4, cy - 5, ballColors);
    g.fillStyle = INK;
    for (const [x, y] of HOLES[turn % HOLES.length]!) g.fillRect(cx - 4 + x, cy - 5 + y, 1, 1);
  };

  const things: Array<{ depth: number; draw: () => void }> = [];
  for (const pin of scene.pins) {
    if (pin.gone) continue;
    const x = Math.round(at.x(pin.x));
    const y = Math.round(at.y(pin.y));
    things.push({
      depth: pin.y,
      draw: pin.fallen
        ? () => stamp(g, PIN_DOWN, x - 6, y - 4)
        : () => {
            g.fillStyle = PALETTE.d!;
            g.fillRect(x - 3, y, 7, 2);
            stamp(g, PIN, x - 3, y - 11);
          },
    });
  }
  if (scene.ball && !scene.ball.gone) {
    const { x, y } = scene.ball;
    things.push({ depth: y, draw: () => drawBall(Math.round(at.x(x)), Math.round(at.y(y)) - 2, Math.floor(scene.rolled * 5)) });
  }
  // Nearer the bottom of the screen is nearer the viewer, so it is drawn last.
  things.sort((a, b) => a.depth - b.depth).forEach((thing) => thing.draw());

  if (scene.waiting) drawBall(APPROACH - 6, LANE_H - 9, 0);
  if (scene.sweep !== null) {
    const x = Math.round(at.x(scene.sweep));
    g.fillStyle = INK;
    g.fillRect(x - 1, LANE_TOP - 4, 5, ACROSS + 8);
    g.fillStyle = '#57f5ce';
    g.fillRect(x, LANE_TOP - 3, 3, ACROSS + 6);
    g.fillStyle = '#c9fff1';
    g.fillRect(x, LANE_TOP - 3, 1, ACROSS + 6);
  }
}

// ---------- The sky over the boardwalk ----------

export const SKY_H = 64;

/** A striped sunset over the sea, with a string of lights: the backdrop above the lanes. */
export function paintSky(g: CanvasRenderingContext2D, width: number): void {
  const bands = ['#3b2a8f', '#5a35a8', '#8a3fb0', '#c2479f', '#f0597f', '#ff8a5c', '#ffb84d'];
  const horizon = 44;
  bands.forEach((color, i) => {
    const top = Math.round((i * horizon) / bands.length);
    g.fillStyle = color;
    g.fillRect(0, top, width, horizon - top);
    // Dither one band into the next.
    if (i > 0) for (let x = i % 2; x < width; x += 2) g.fillRect(x, top - 1, 1, 1);
  });

  // The sun, cut by stripes as it meets the water.
  const cx = Math.round(width / 2);
  const r = 22;
  for (let y = -r; y <= 0; y++) {
    const half = Math.round(Math.sqrt(r * r - y * y));
    const row = horizon + y;
    if (y > -9 && (y + 9) % 3 === 2) continue;
    g.fillStyle = y < -12 ? '#fff3a6' : '#ffdf4d';
    g.fillRect(cx - half, row, half * 2, 1);
  }

  // Stars, more of them higher up.
  for (let i = 0; i < width / 5; i++) {
    const x = (i * 97 + 13) % width;
    const y = (i * 41) % 20;
    g.fillStyle = i % 3 ? '#c9b9ff' : '#ffffff';
    g.fillRect(x, y, 1, 1);
  }

  // The sea, with the sun's path on it.
  for (let y = horizon; y < SKY_H; y++) {
    g.fillStyle = (y - horizon) % 4 < 2 ? '#2f2a8c' : '#3a35a3';
    g.fillRect(0, y, width, 1);
  }
  for (let y = horizon + 1, i = 0; y < SKY_H; y += 2, i++) {
    const half = 20 - i * 1.5 + (i % 2) * 4;
    g.fillStyle = i % 2 ? '#ff8a5c' : '#ffdf4d';
    g.fillRect(Math.round(cx - half), y, Math.round(half * 2), 1);
  }

  // Palms at both ends.
  const palm = (base: number, lean: number) => {
    g.fillStyle = INK;
    for (let i = 0; i < 30; i++) g.fillRect(Math.round(base + (lean * i * i) / 90), SKY_H - 1 - i, 2, 1);
    const top = { x: Math.round(base + lean * 10), y: SKY_H - 31 };
    for (const [dx, dy] of [[-1, 0.5], [1, 0.5], [-1, -0.2], [1, -0.2], [-0.4, -0.8], [0.4, -0.8]] as const) {
      for (let i = 0; i < 12; i++) {
        g.fillRect(Math.round(top.x + dx * i), Math.round(top.y + dy * i + (i * i) / 14), 2, 2);
      }
    }
  };
  palm(14, 1);
  palm(31, -0.6);
  palm(width - 16, -1);
  palm(width - 34, 0.6);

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
