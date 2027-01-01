import { avatarCanvas } from '@tapup/engine/client/avatar';
import { effectCanvas, itemCanvas } from '@tapup/engine/client/sprites';
import type { Stage } from '@tapup/engine/client/stage';
import { CELL, character, clips, duration, frameAt, type Action, type Avatar } from '@tapup/engine/avatar';
import { effectClips, itemClip, type Effect } from '@tapup/engine/sprites';
import { APPROACH, LANE_H, SKY_H, SWEEP, laneMap, paintLane, paintSky } from './art';
import { RELEASE_MS, SWEEP_MS, type Bowler } from './logic';
import { FRAME_MS, HEAD_PIN_X, LANE_END, PIN_COUNT, PIN_SPOTS, bumperY, roll, type Body, type Spot } from './physics';
import { setupOf, type Alleys } from './racks';
import { sprite } from './sprites';

/** A box on the screen, in CSS pixels from the stage's top left corner. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LaneFrame {
  id: string;
  box: Box;
  bowler: Bowler;
  avatar: Avatar;
  action: Action;
  /** A ball waits on the approach for the bowler's next throw. */
  open: boolean;
  /** The winner's trophy stands on the lane. */
  champion: boolean;
}

/** What one frame shows: the game as of `t` on its own clock, and where the page has laid the scene out. */
export interface SceneFrame {
  look?: Alleys;
  frame: number;
  startsAt: number;
  t: number;
  sky: Box;
  alley: Box;
  lanes: LaneFrame[];
}

const INK = 0x1b0d3c;
/** The square of a sprite cell that a sprite's box shows, as in `AvatarSprite` and `PropSprite`. */
const VIEW = 44;
/** Where that square starts in an avatar's cell: its feet stand 9 pixels above the square's foot. */
const AVATAR_LEFT = (CELL - VIEW) / 2;
const AVATAR_TOP = CELL - VIEW - 9;
/** How long a bumper stays lit once a ball has hit it. */
const LIT_MS = 260;
/** How long a pin takes to be lifted clear of the sweep, and to be set down again. */
const LIFT_MS = 120;
const SPOTS = Array.from({ length: PIN_COUNT }, (_, spot) => spot);
/** The middle of the pin deck, in lane widths, where a strike goes off. */
const DECK_MIDDLE: Spot = { x: (HEAD_PIN_X + LANE_END) / 2, y: 0 };
/** The kit's palms and lamps along the rail: eight frames in a strip, 80 by 96 each, a sixth of it below the rail. */
const FIXTURE = { w: 80, h: 96, frames: 8, ms: 1_040, sunk: 0.167 };
const FIXTURES = [
  { art: 'palm', left: -1, delay: 0 },
  { art: 'lamp', left: 13, delay: 0 },
  { art: 'lamp', right: 20, delay: 0 },
  { art: 'palm', right: 8, delay: 400 },
] as const;
/** The boards under the lanes, and how many hundredths of the screen's height one tile of them covers. */
const FLOORS: Record<Alleys | 'pins', { art: string; tile: number }> = {
  pins: { art: 'deck', tile: 8 },
  racks: { art: 'sand', tile: 16 },
  bumpers: { art: 'stone', tile: 16 },
};
const RELEASE_FRAME = clips.bowl.frames.findIndex((frame) => 'event' in frame && frame.event === 'release');

interface Fx {
  name: Effect;
  /** Where its middle is, in lane boxes from the lane's corner, and how tall it is in lane heights. */
  at: Spot;
  size: number;
  since: number;
}

interface LaneState {
  replay: { n: number; frames: Body[][]; spots: number[]; fallen: Set<number>; bumps: Array<{ bumper: number; ms: number }>; bumped: number; landed: boolean } | null;
  fx: Fx[];
  /** How far each pin is lifted, 0 to 1. */
  lift: number[];
  pose: { key: string; since: number };
  /** The throw whose release has kicked up its dust. */
  released: number;
  championSince: number | null;
}

/** The same cell with every pixel white, to tint into a shadow. */
function silhouettes() {
  const made = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
  return (cell: HTMLCanvasElement): HTMLCanvasElement => {
    let shade = made.get(cell);
    if (!shade) {
      shade = document.createElement('canvas');
      shade.width = cell.width;
      shade.height = cell.height;
      const g = shade.getContext('2d')!;
      g.drawImage(cell, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, shade.width, shade.height);
      made.set(cell, shade);
    }
    return shade;
  };
}

/**
 * Draws the boardwalk: the sky, the deck and, on every lane, the boards, the bowler, the pins and the ball moved
 * through the bowler's latest throw as it is replayed. Pins that go over kick up dust, the first hit lands with an
 * impact and a cleared deck bursts.
 */
export function createScene(stage: Stage) {
  const states = new Map<string, LaneState>();
  const silhouette = silhouettes();
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let last = performance.now();

  /** Pixel art painted `w` by `h` of its own pixels, stretched over a box with hard edges. */
  const stretched = (g: CanvasRenderingContext2D, w: number, h: number, box: Box, paint: (low: CanvasRenderingContext2D) => void) => {
    const low = document.createElement('canvas');
    low.width = w;
    low.height = h;
    paint(low.getContext('2d')!);
    g.imageSmoothingEnabled = false;
    g.drawImage(low, 0, 0, box.w, box.h);
  };

  /**
   * One cell of the kit, so that the `VIEW` square around its pivot is `side` wide with its middle at (x, y). `drop`
   * is how far below it its shadow falls.
   */
  function cell(art: HTMLCanvasElement, x: number, y: number, side: number, drop = 0, rotate?: number) {
    const full = (side * CELL) / VIEW;
    const how = rotate === undefined ? undefined : { rotate, ox: -full / 2, oy: -full / 2 };
    const [left, top] = how ? [x, y] : [x - full / 2, y - full / 2];
    if (drop) stage.put(stage.image(silhouette(art), true), left, top + drop, full, full, { ...how, tint: INK, alpha: 0.4 });
    stage.put(stage.image(art, true), left, top, full, full, how);
  }

  function backdrop({ look, sky, alley }: SceneFrame, now: number, vw: number, vh: number) {
    const rail = 0.7 * vh;
    const art: Box = { ...sky, h: sky.h - rail };
    if (art.h > 0) {
      const texture = stage.baked(`sky:${look}:${art.w}x${art.h}`, art.w, art.h, (g) => {
        const width = Math.round((SKY_H * art.w) / art.h);
        stretched(g, width, SKY_H, art, (low) => paintSky(low, width, look));
      });
      stage.put(texture, art.x, art.y, art.w, art.h);
    }

    const floor = FLOORS[look ?? 'pins'];
    const boards = sprite(floor.art);
    if (boards && alley.h > 0) {
      const tile = floor.tile * vh;
      const texture = stage.baked(`floor:${floor.art}:${tile}:${alley.w}x${alley.h}`, alley.w, alley.h, (g) => {
        g.imageSmoothingEnabled = false;
        for (let y = 0; y < alley.h; y += tile) for (let x = 0; x < alley.w; x += tile) g.drawImage(boards, x, y, tile, tile);
      });
      stage.put(texture, alley.x, alley.y, alley.w, alley.h);
    }
    stage.fill(INK, sky.x, art.y + art.h, sky.w, rail);

    const h = 26 * vh;
    const w = (h * FIXTURE.w) / FIXTURE.h;
    const top = art.y + art.h - h * (1 - FIXTURE.sunk);
    for (const fixture of FIXTURES) {
      const strip = sprite(fixture.art);
      if (!strip) continue;
      const frame = still ? 0 : Math.floor(((now + fixture.delay) % FIXTURE.ms) / (FIXTURE.ms / FIXTURE.frames));
      const texture = stage.part(strip, frame * FIXTURE.w, 0, FIXTURE.w, FIXTURE.h);
      // The ones on the right face the other way.
      if ('left' in fixture) stage.put(texture, sky.x + fixture.left * vw, top, w, h);
      else stage.put(texture, sky.x + sky.w - fixture.right * vw, top, -w, h);
    }
  }

  function lane(frame: SceneFrame, { id, box, bowler, avatar, action, open, champion }: LaneFrame, now: number, dt: number, vw: number, vh: number) {
    const state = states.get(id) ?? { replay: null, fx: [], lift: SPOTS.map(() => 0), pose: { key: '', since: now }, released: -1, championSince: null };
    states.set(id, state);
    const { look, t: clock } = frame;
    const setup = setupOf(look, frame.frame);
    const rack = setup.rack ?? PIN_SPOTS;
    const painted = Math.max(160, Math.round((LANE_H * box.w) / box.h));
    const map = laneMap(painted);
    const [sx, sy] = [box.w / painted, box.h / LANE_H];
    /** A lane position as fractions of the lane's box. */
    const within = (at: Spot): Spot => ({ x: map.x(at.x) / painted, y: map.y(at.y) / LANE_H });
    const start = (name: Effect, at: Spot, size = 1.1) => {
      if (!still) state.fx.push({ name, at, size, since: now });
    };
    const shot = bowler.shot;
    const t = shot ? clock - shot.at - RELEASE_MS : Infinity;

    const radius = 0.6 * vw;
    // Only the trick racks change the boards from one frame to the next.
    const boards = stage.baked(`lane:${look}:${look === 'racks' ? frame.frame : 0}:${box.w}x${box.h}:${radius}`, box.w, box.h, (g) => {
      // Rounded corners by hand: `roundRect` is missing on older TV browsers.
      g.beginPath();
      g.moveTo(radius, 0);
      g.arcTo(box.w, 0, box.w, box.h, radius);
      g.arcTo(box.w, box.h, 0, box.h, radius);
      g.arcTo(0, box.h, 0, 0, radius);
      g.arcTo(0, 0, box.w, 0, radius);
      g.closePath();
      g.clip();
      stretched(g, painted, LANE_H, box, (low) => paintLane(low, painted, look, setup));
    });
    stage.put(boards, box.x, box.y, box.w, box.h);

    // Everything standing on the lane, at lane pixels: nearer the viewer is drawn over what is behind.
    const things: Array<{ y: number; draw: () => void }> = [];
    const pin = (spot: number, at: Spot | null, fallen = false, lifted = false) => {
      const lift = (state.lift[spot] = Math.max(0, Math.min(1, state.lift[spot]! + ((lifted ? 1 : -1) * dt) / LIFT_MS)));
      if (!at) return;
      const [x, y, side] = [box.x + at.x * sx, box.y + at.y * sy, box.h * 0.66];
      const art = itemCanvas('pin');
      // A standing pin's foot is 18 hundredths of its box under the middle; lifted, it rises 24 more, easing out.
      const raised = 0.18 + 0.24 * (1 - (1 - lift) ** 2);
      things.push({ y: at.y, draw: fallen ? () => cell(art, x, y, side, 0, Math.PI / 2) : () => cell(art, x, y - side * raised, side, 0.3 * vh) });
    };
    const ball = (at: Spot, rolling = false) => {
      const side = box.h * 0.44;
      const art = itemCanvas('ball', rolling && !still ? frameAt(itemClip('ball'), t) : 0, avatar.color);
      things.push({ y: at.y, draw: () => cell(art, box.x + at.x * sx, box.y + at.y * sy - side * 0.06, side, 0.3 * vh) });
    };

    let rollingBall: Spot | null = null;
    let waiting = false;
    if (!shot || t < 0 || t >= shot.ms + SWEEP_MS) {
      // Between balls: the pins as they stand, or as they stood while the bowler runs up.
      const standing = shot && t < 0 ? shot.before : bowler.standing;
      SPOTS.forEach((spot) => pin(spot, standing & (1 << spot) ? { x: map.x(rack[spot]!.x), y: map.y(rack[spot]!.y) } : null));
      waiting = open && t >= 0;
    } else {
      const index = Math.floor(t / FRAME_MS);
      if (state.replay?.n !== shot.n) {
        const rolled = roll(shot, shot.before, true, { ...setup, from: shot.at - frame.startsAt + RELEASE_MS });
        state.replay = { n: shot.n, frames: rolled.frames, spots: rolled.pins, fallen: new Set(), bumps: rolled.bumps, bumped: 0, landed: false };
        // A lane first seen part way through a roll shows where things are, without replaying what was missed.
        if (t > 4 * FRAME_MS) {
          const missed = rolled.frames[Math.min(rolled.frames.length - 1, index)]!;
          rolled.pins.forEach((spot, i) => missed[i + 1]!.fallen && state.replay!.fallen.add(spot));
          state.replay.bumped = rolled.bumps.filter(({ ms }) => t >= ms).length;
          state.replay.landed = t >= shot.ms;
        }
      }
      const replay = state.replay;
      const bodies = replay.frames[Math.min(replay.frames.length - 1, index)]!;
      // After the roll the sweep comes down the deck and takes the fallen pins with it.
      const swept = t > shot.ms ? HEAD_PIN_X - 0.4 + ((t - shot.ms) / (SWEEP_MS * 0.7)) * (LANE_END - HEAD_PIN_X + 0.6) : null;
      const sweeping = swept !== null && swept < LANE_END + 0.2;
      if (sweeping) {
        const left = Math.round(map.x(swept));
        for (const bar of SWEEP) stage.fill(bar.color, box.x + (left + bar.x) * sx, box.y + bar.y * sy, bar.w * sx, bar.h * sy);
      }

      const rolling = bodies[0]!;
      const impact = look === 'bumpers' ? 0.66 : 1.1;
      for (let bump = replay.bumps[replay.bumped]; bump && t >= bump.ms; bump = replay.bumps[++replay.bumped]) start('impact', within(rolling), impact);
      // A ball too slow to reach the pit is swept off the deck with the fallen pins.
      const cleared = (body: Body) => swept !== null && body.x <= swept;
      const onLane = ({ x, y }: Spot): Spot => ({ x: map.x(x), y: map.y(y) });
      if (!rolling.gone && !cleared(rolling)) rollingBall = onLane(rolling);
      SPOTS.forEach((spot) => {
        // The ball is first in a frame, then the pins that stood for this throw.
        const at = replay.spots.indexOf(spot);
        const body = at < 0 ? undefined : bodies[at + 1];
        const there = body && !body.gone && !(body.fallen && cleared(body));
        // The pins left standing are lifted clear while the sweep goes under them.
        pin(spot, there ? onLane(body) : null, body?.fallen, sweeping);
        if (!body?.fallen || replay.fallen.has(spot)) return;
        if (replay.fallen.size === 0) start('impact', within(body), impact);
        replay.fallen.add(spot);
        start('dust', within(body), 0.34);
      });
      if (t >= shot.ms && !replay.landed) {
        replay.landed = true;
        if (shot.after === 0) start(shot.fresh ? 'burst' : 'spark', within(DECK_MIDDLE));
      }
    }

    const sheet = sprite('bumper');
    setup.bumpers?.forEach((bumper, i) => {
      if (!sheet) return;
      const lit = state.replay?.n === shot?.n && state.replay?.bumps.some((bump) => bump.bumper === i && t >= bump.ms && t < bump.ms + LIT_MS);
      const at = { x: map.x(bumper.x), y: map.y(bumperY(bumper, clock - frame.startsAt)) };
      // Two pictures side by side, dark and lit; its skirt is 23 hundredths of its box under the middle.
      const half = sheet.naturalWidth / 2;
      const side = box.h * 0.58;
      const texture = stage.part(sheet, lit ? half : 0, 0, half, sheet.naturalHeight);
      things.push({ y: at.y, draw: () => stage.put(texture, box.x + at.x * sx - side / 2, box.y + at.y * sy - side * 0.73, side, side) });
    });
    if (rollingBall) ball(rollingBall, true);
    // A ball waits on the approach for the bowler's next throw.
    if (waiting) ball({ x: APPROACH - 7, y: LANE_H - 8 });

    // The bowler stands on the approach. A throw plays on the game's clock; any other pose from when it was struck.
    const key = action === 'bowl' && shot ? `bowl${shot.n}` : action;
    if (state.pose.key !== key) state.pose = { key, since: now };
    const clip = clips[action];
    // Everyone has a colour of their own, so no two of them stand there breathing and blinking as one.
    const lead = action === 'idle' ? duration({ frames: clip.frames.slice(0, (avatar.color * 3) % clip.frames.length) }) : 0;
    const shown = still ? 0 : frameAt(clip, action === 'bowl' && shot ? clock - shot.at : now - state.pose.since + lead);
    const side = box.h * 0.66;
    const dot = side / VIEW;
    const [left, top] = [box.x + box.h * 0.04 - AVATAR_LEFT * dot, box.y + box.h * 0.84 - side - AVATAR_TOP * dot];
    const body = avatarCanvas(avatar, action, shown);
    stage.put(stage.image(silhouette(body), true), left, top + 0.4 * vh, CELL * dot, CELL * dot, { tint: INK, alpha: 0.4 });
    stage.put(stage.image(body, true), left, top, CELL * dot, CELL * dot);
    // The ball leaves the hand on the clip's release frame, with a scuff of dust off the boards.
    if (action === 'bowl' && shot && shown >= RELEASE_FRAME && state.released !== shot.n) {
      state.released = shot.n;
      const [x, y] = character(avatar, 'bowl', RELEASE_FRAME).sockets.footA;
      start('dust', { x: (left + x * dot - box.x) / box.w, y: (top + y * dot - box.y) / box.h }, 0.66);
    }

    things.sort((a, b) => Math.round(a.y) - Math.round(b.y));
    for (const thing of things) thing.draw();

    state.fx = state.fx.filter((fx) => effectClips[fx.name].loop || now - fx.since < duration(effectClips[fx.name]));
    // Dust lies under everything else that pops.
    for (const under of [true, false]) {
      for (const fx of state.fx) {
        if ((fx.name === 'dust') !== under) continue;
        cell(effectCanvas(fx.name, frameAt(effectClips[fx.name], now - fx.since)), box.x + fx.at.x * box.w, box.y + fx.at.y * box.h, box.h * fx.size);
      }
    }

    // The winner's trophy stands on the lane under a fall of confetti.
    state.championSince = champion ? (state.championSince ?? now) : null;
    if (state.championSince !== null) {
      const [x, y, size] = [box.x + box.w * 0.62, box.y + box.h / 2, box.h * 1.1];
      const since = now - state.championSince;
      cell(itemCanvas('trophy', still ? 0 : frameAt(itemClip('trophy'), since)), x, y, size);
      const confetti = effectClips.confetti;
      if (!still && (confetti.loop || since < duration(confetti))) cell(effectCanvas('confetti', frameAt(confetti, since)), x, y, size * 2);
    }
  }

  return {
    draw(frame: SceneFrame) {
      const now = performance.now();
      const dt = now - last;
      last = now;
      const [vw, vh] = [window.innerWidth / 100, window.innerHeight / 100];
      backdrop(frame, now, vw, vh);
      for (const one of frame.lanes) if (one.box.w > 0 && one.box.h > 0) lane(frame, one, now, dt, vw, vh);
      for (const id of states.keys()) if (!frame.lanes.some((one) => one.id === id)) states.delete(id);
    },
  };
}
