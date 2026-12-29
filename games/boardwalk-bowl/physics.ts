/**
 * The lane, seen from above, in lane widths: `x` runs from the foul line (0) to the pit, `y` across
 * the lane from the bowler's left (-0.5) to their right (0.5). One throw is simulated in fixed steps
 * with nothing but arithmetic, so the server (which decides the pins) and the TV (which draws the
 * roll) get the same answer from the same throw.
 */

export const PIN_COUNT = 10;
export const ALL_PINS = (1 << PIN_COUNT) - 1;
/** Where the head pin stands. */
export const HEAD_PIN_X = 4.1;
/** The back edge of the pin deck: anything past it drops into the pit. */
export const LANE_END = 5.15;
export const BALL_RADIUS = 0.104;
export const PIN_RADIUS = 0.057;
/** A pin lying down sweeps a wider path than one standing. */
const FALLEN_RADIUS = 0.1;
const ROW_GAP = 0.25;
const PIN_GAP = 0.29;

const BALL_MASS = 4.5;
const BOUNCE = 0.72;
/** How fast a sliding pin loses speed, in lane widths per second squared. */
const PIN_DRAG = 2.6;
const STOPPED = 0.12;
const SLOWEST = 2.3;
const FASTEST = 6.2;
/** At full aim the ball leaves for the gutter a little past half way down the lane. */
const WIDEST_ANGLE = 0.16;
const GUTTER_Y = 0.57;

const STEP = 1 / 240;
/** The TV keeps one position in four: 60 a second. */
const KEEP_EVERY = 4;
export const FRAME_MS = 1000 * STEP * KEEP_EVERY;
const LONGEST_S = 4;

/** The ten spots, head pin first, row by row, each row from the bowler's left. */
export const PIN_SPOTS: ReadonlyArray<{ x: number; y: number }> = [0, 1, 2, 3].flatMap((row) =>
  Array.from({ length: row + 1 }, (_, k) => ({ x: HEAD_PIN_X + row * ROW_GAP, y: (k - row / 2) * PIN_GAP })),
);

export interface Throw {
  /** 0 is a gentle roll, 1 the hardest. */
  power: number;
  /** -1 is hard to the bowler's left, 1 hard to their right. */
  aim: number;
}

/** `gone`: off the lane (in the pit or a gutter's end). `fallen`: a pin that has been knocked over. */
export interface Body {
  x: number;
  y: number;
  gone: boolean;
  fallen: boolean;
}

export interface Roll {
  /** The pins left standing, as a bit per spot. */
  standing: number;
  /** How long the roll takes, until the ball is gone and the pins lie still. */
  ms: number;
  /** With `record`: the ball then each pin of `before` in spot order, every `FRAME_MS`. */
  frames: Body[][];
  /** With `record`: the spots of the pins in `frames`, in order. */
  pins: number[];
}

interface Moving extends Body {
  vx: number;
  vy: number;
  r: number;
  m: number;
  spot: number;
}

function collide(a: Moving, b: Moving): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const reach = a.r + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= reach * reach || d2 === 0) return;
  const d = Math.sqrt(d2);
  const nx = dx / d;
  const ny = dy / d;
  const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  // Push them apart by their masses, so the ball ploughs on and the pin gives way.
  const overlap = reach - d;
  const share = a.m / (a.m + b.m);
  a.x -= nx * overlap * (1 - share);
  a.y -= ny * overlap * (1 - share);
  b.x += nx * overlap * share;
  b.y += ny * overlap * share;
  if (closing <= 0) return;
  const impulse = ((1 + BOUNCE) * closing) / (1 / a.m + 1 / b.m);
  a.vx -= (impulse / a.m) * nx;
  a.vy -= (impulse / a.m) * ny;
  b.vx += (impulse / b.m) * nx;
  b.vy += (impulse / b.m) * ny;
  for (const pin of [a, b]) {
    if (pin.spot < 0 || pin.fallen) continue;
    pin.fallen = true;
    pin.r = FALLEN_RADIUS;
  }
}

/** The spot across the lane's centre line from this one. */
const MIRROR: readonly number[] = [0, 1, 2, 3].flatMap((row) =>
  Array.from({ length: row + 1 }, (_, k) => (row * (row + 1)) / 2 + row - k),
);

/**
 * Rolls one ball at the pins of `before` (a bit per spot). A ball to the left is rolled as its mirror
 * image to the right and turned back over, so the two sides of the lane play exactly alike.
 */
export function roll(shot: Throw, before: number, record = false): Roll {
  const flip = shot.aim < 0;
  const side = flip ? -1 : 1;
  const spotOf = (spot: number) => (flip ? MIRROR[spot]! : spot);
  const snapshot = () => bodies.map(({ x, y, gone, fallen }) => ({ x, y: side * y, gone, fallen }));
  const power = Math.max(0, Math.min(1, shot.power));
  const angle = Math.min(1, Math.abs(shot.aim)) * WIDEST_ANGLE;
  const speed = SLOWEST + power * (FASTEST - SLOWEST);
  const ball: Moving = {
    x: 0, y: 0, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
    r: BALL_RADIUS, m: BALL_MASS, spot: -1, gone: false, fallen: false,
  };
  const pins: Moving[] = PIN_SPOTS.flatMap((spot, i) =>
    before & (1 << spotOf(i)) ? [{ ...spot, vx: 0, vy: 0, r: PIN_RADIUS, m: 1, spot: i, gone: false, fallen: false }] : [],
  );
  const bodies = [ball, ...pins];
  const frames: Body[][] = [];
  let inGutter = false;
  let steps = 0;

  for (; steps < LONGEST_S / STEP; steps++) {
    if (record && steps % KEEP_EVERY === 0) frames.push(snapshot());
    let moving = !ball.gone;
    for (const body of bodies) {
      if (body.gone) continue;
      body.x += body.vx * STEP;
      body.y += body.vy * STEP;
      if (body === ball) {
        if (!inGutter && Math.abs(ball.y) > 0.5) {
          inGutter = true;
          ball.y = Math.sign(ball.y) * GUTTER_Y;
          ball.vx = Math.hypot(ball.vx, ball.vy);
          ball.vy = 0;
        }
      } else {
        const v = Math.hypot(body.vx, body.vy);
        if (v > 0) {
          const slowed = Math.max(0, v - PIN_DRAG * STEP);
          body.vx *= slowed / v;
          body.vy *= slowed / v;
          if (slowed < STOPPED) body.vx = body.vy = 0;
          else moving = true;
        }
        // A pin pushed over the side lands in the gutter.
        if (Math.abs(body.y) > 0.5 + body.r) body.gone = true;
      }
      if (body.x > LANE_END + body.r) body.gone = true;
    }
    if (!moving) break;
    for (let i = inGutter ? 1 : 0; i < bodies.length; i++) {
      const a = bodies[i]!;
      if (a.gone) continue;
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j]!;
        if (!b.gone && (a.vx !== 0 || a.vy !== 0 || b.vx !== 0 || b.vy !== 0)) collide(a, b);
      }
    }
  }
  if (record) frames.push(snapshot());

  let standing = 0;
  for (const pin of pins) if (!pin.fallen && !pin.gone) standing |= 1 << spotOf(pin.spot);
  return { standing, ms: Math.round(steps * STEP * 1000), frames, pins: pins.map((pin) => spotOf(pin.spot)) };
}

export const pinsIn = (mask: number): number => {
  let n = 0;
  for (let i = 0; i < PIN_COUNT; i++) if (mask & (1 << i)) n++;
  return n;
};
