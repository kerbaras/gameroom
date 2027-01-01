import { avatarCanvas } from '@tapup/engine/client/avatar';
import { effectCanvas, itemCanvas } from '@tapup/engine/client/sprites';
import { CELL, clips, duration, frameAt } from '@tapup/engine/avatar';
import { effectClips, itemClip, type Effect } from '@tapup/engine/sprites';
import type { Stage, Texture } from '@tapup/engine/client/stage';
import type { Player } from '@tapup/shared/protocol';
import { nudges, pointsAt } from './layout';
import { FIRE_GAP_MS, PLAY_MS, PIVOT, RADIUS, SHIELD_MS, SKY_H, SKY_W, moveFoe, moveShip, type Flash } from './logic';
import { TILE, blaster, dropship, life, moonTile, painted, sheet, shot, type Rect } from './sprites';

export interface SceneShip {
  id: number;
  x: number;
  y: number;
  a: number;
  dx: number;
  dy: number;
  rot: number;
  till?: number;
  score: number;
  hitAt: number;
  firedAt: number;
  crew: string[];
  /** Aboard, but their phone is away and somebody else has their station. */
  away: string[];
}
export interface SceneView {
  startsAt: number;
  t: number;
  ships: SceneShip[];
  /** id, kind, x, y, vx, vy, hp */
  foes: number[][];
  /** id, x, y, vx, vy, ship */
  bolts: number[][];
  flashes: Flash[];
}

const INK = 0x1b0d3c;
/** Hull, shade and light for each ship, from the console's own player colours: the dropship is repainted in them. */
export const LIVERY = [
  ['#ff9535', '#f35427', '#ffcc57'],
  ['#36e6ce', '#119fae', '#95fff1'],
] as const;
const FLASH_MS = 700;
/** The view is flown on by at most this much: past it the server has gone quiet and the sky waits. */
const AHEAD_MS = 400;

/** The kit's space backdrop is this many of its pixels across and down, and the moon rock under it scrolls this fast. */
const SPACE = { w: 640, h: 352 };
const GROUND_SPEED = 0.05;
/** One pixel of a sheet drawn at its smallest, in sky units: every sprite is a whole number of these to a pixel. */
const PX = 1 / 120;
const SCALE = { ship: 2 * PX, shot: 3 * PX, fx: 3 * PX };
/** Each foe's sheet and clip, how big its pixels are, and the middle of its body in its cell. */
const FOES = [
  { sheet: 'bat', px: 3 * PX, mid: [36, 40] },
  { sheet: 'drone', px: 4 * PX, mid: [38, 40] },
  { sheet: 'rocket', px: 3 * PX, mid: shot.pivot },
  { sheet: 'boulder', px: 5 * PX, mid: [37, 47] },
  { sheet: 'sunStar', px: 5 * PX, mid: [35, 35] },
  // The boss is the drone at twice the size, behind a force field as wide as it is hit.
  { sheet: 'drone', px: 8 * PX, mid: [38, 40] },
] as const;
const TANK = 1, DART = 2, ROCK = 3, STAR = 4, BOSS = 5;
/** The boss's strength, shown over it: how wide and tall the bar is, in sky units, and its colours. */
const BAR = { w: 2.4, h: 0.16, edge: 0.05, full: 0xff5d73, spent: 0x3a2a66 };
/** The frame of the kit's shield in which its ring is whole. */
const FIELD_FRAME = 3;
/** The middle of the dropship's hull and crew in its cell: where the game says the ship is. */
const SHIP_MID = [112, 62];
/** The effect each flash plays. */
const FLASHES: Record<Flash['k'], Effect> = { pop: 'impact', hit: 'pop', spark: 'spark', star: 'burst' };
/** The points of a flash: how tall the letters are in sky units, their outline as a share of that, and how far above the line they stand on their middle is. */
const POINTS = { size: 0.52, outline: 12 / 52, rise: 0.31 };
/** The streaks of light drifting past, and the dusk over the moon rock. */
const STREAKS = [0xfff9e4, 0x68e6ff];
const DUSK = 0.45;

/** Somewhere on the stage to draw around: a point in CSS pixels, and how far everything drawn there is turned about it. */
interface Spot {
  x: number;
  y: number;
  turn: number;
}

/** A number in 0..1 that is always the same for the same `n`. */
const noise = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

/** Everyone aboard a ship, in the order they sit. */
export const aboard = (ship: { crew: string[]; away: string[] }, players: Player[]) => players.filter(({ id }) => ship.crew.includes(id) || ship.away.includes(id));

/** Draws the battle on a stage. Flies everything on from the last view so it moves every frame. */
export function createScene(stage: Stage) {
  /** Where each ship is drawn: it eases to where the server says, so a late correction slides instead of jumping. */
  const shown = new Map<number, { x: number; y: number; a: number; tilt: number; nudge: number }>();
  /** Each tank's strength when it was first and last drawn, and when it last lost some: it flinches. */
  const tanks = new Map<number, { full: number; hp: number; hurtAt: number }>();
  let last = 0;
  /** The time of the view drawn last, and how many ms after its time the TV gets one: the least of late, so one slow view does not count. */
  let seen = 0;
  let delay = Infinity;
  /** CSS px per sky unit, and the sky's top-left corner. */
  let u = 1, ox = 0, oy = 0;

  /** The spot at (x, y) of the sky, in sky units. */
  const spot = (x: number, y: number, turn = 0): Spot => ({ x: ox + x * u, y: oy + y * u, turn });
  /** The spot (dx, dy) sky units from `at`, measured along its turn, and turned `turn` more. */
  const from = (at: Spot, dx: number, dy: number, turn = 0): Spot => {
    const [cos, sin] = [Math.cos(at.turn), Math.sin(at.turn)];
    return { x: at.x + (dx * cos - dy * sin) * u, y: at.y + (dx * sin + dy * cos) * u, turn: at.turn + turn };
  };

  /** The cell `rect` of a pixel art sheet. */
  const cut = (art: HTMLImageElement | HTMLCanvasElement | undefined, [x, y, w, h]: Rect) => art && stage.part(art, x, y, w, h);
  /** Puts a picture `w` by `h` of its own pixels with its point `mid` on `at`, `px` sky units to a pixel: `mirrored` is facing the other way. */
  const stamp = (texture: Texture | undefined, at: Spot, [, , w, h]: Rect, mid: readonly number[], px: number, alpha = 1, mirrored = false) => {
    if (!texture) return;
    const k = px * u;
    const way = mirrored ? -1 : 1;
    stage.put(texture, at.x, at.y, way * w * k, h * k, { rotate: at.turn, ox: -way * mid[0]! * k, oy: -mid[1]! * k, alpha });
  };
  const whole: Rect = [0, 0, CELL, CELL];
  const fx = (name: Effect, frame: number, at: Spot, px: number, alpha?: number) => stamp(stage.image(effectCanvas(name, frame), true), at, whole, [CELL / 2, CELL / 2], px, alpha);
  /** A box of one colour, its corner (x, y) sky units from `at`. */
  const box = (color: number, at: Spot, x: number, y: number, w: number, h: number) => stage.fill(color, at.x + x * u, at.y + y * u, w * u, h * u);

  /** The kit's space scene: its sky, its streaks of light drifting past, and a strip of its moon rock along the bottom. */
  function backdrop(w: number, h: number, ms: number) {
    const px = Math.max(w / SPACE.w, h / SPACE.h);
    const left = (w - SPACE.w * px) / 2;
    const top = (h - SPACE.h * px) / 2;
    const sky = sheet('space');
    if (sky) stage.put(stage.image(sky, true), left, top, SPACE.w * px, SPACE.h * px);
    for (let i = 0; i < 82; i++) {
      const x = (((noise(i) * SPACE.w - ms * (0.02 + (i % 4) * 0.035)) % SPACE.w) + SPACE.w) % SPACE.w;
      stage.fill(STREAKS[i % 2]!, left + Math.round(x) * px, top + Math.round(noise(i + 200) * SPACE.h) * px, (1 + (i % 6)) * px, px);
    }
    const far = ms * GROUND_SPEED;
    const first = Math.floor(far / TILE);
    // Flat, top edge showing, and in the dusk: far below the ships and nothing to fly around.
    const tile = cut(sheet('terrain-side'), moonTile(2 | 4 | 8));
    const ground = top + (SPACE.h - TILE) * px;
    for (let column = first; tile && (column - first - 1) * TILE < SPACE.w; column++) {
      const x = left + Math.round(column * TILE - far) * px;
      stage.put(tile, x, ground, TILE * px, TILE * px);
      stage.fill(INK, x, ground, TILE * px, TILE * px, { alpha: DUSK });
    }
  }

  /** Each foe is drawn around `at`, facing left. */
  function foe(at: Spot, kind: number, id: number, hp: number, vx: number, vy: number, ms: number) {
    const { sheet: name, px, mid } = FOES[kind]!;
    const age = ms + id * 214;
    if (kind === STAR) return stamp(stage.image(itemCanvas('sunStar', frameAt(itemClip('sunStar'), age)), true), at, whole, mid, px);
    if (kind === DART) {
      // The kit's rocket flies right: turned around, and tipped the way it is going.
      const cell = shot.cell(age);
      return stamp(cut(sheet(name), cell), from(at, 0, 0, -Math.atan2(vy, -vx)), cell, mid, px, 1, true);
    }
    if (kind === ROCK) {
      const cell = life.cell('idle', age);
      return stamp(cut(sheet(id % 3 ? name : 'crystal'), cell), at, cell, mid, px);
    }
    const tank = tanks.get(id) ?? { full: hp, hp, hurtAt: -Infinity };
    if (hp < tank.hp) [tank.hp, tank.hurtAt] = [hp, ms];
    tanks.set(id, tank);
    const flinch = ms - tank.hurtAt;
    // The drone is wide and flat but is hit as a ball: its force field shows how far it reaches.
    if (kind === TANK || kind === BOSS) fx('shield', FIELD_FRAME, at, px, 0.75);
    const cell = flinch < life.clips.hit.duration ? life.cell('hit', flinch) : life.cell('flap', age);
    stamp(cut(sheet(name), cell), at, cell, mid, px);
    if (kind !== BOSS) return;
    // What is left of the boss, over its head: the whole crew can see how much more it takes.
    const top = -RADIUS[BOSS]! - 0.45;
    box(INK, at, -BAR.w / 2 - BAR.edge, top - BAR.edge, BAR.w + 2 * BAR.edge, BAR.h + 2 * BAR.edge);
    box(BAR.spent, at, -BAR.w / 2, top, BAR.w, BAR.h);
    box(BAR.full, at, -BAR.w / 2, top, (BAR.w * hp) / tank.full, BAR.h);
  }

  /** A ship around `at`: the kit's dropship in the ship's own paint, its crew sat in it, and the blaster on its nose. */
  function ship(at: Spot, s: SceneShip, pose: { a: number }, crew: Player[], caught: number, t: number, ms: number) {
    const livery = LIVERY[s.id % LIVERY.length]!;
    const shielded = s.hitAt >= 0 && t - s.hitAt < SHIELD_MS;
    const alpha = shielded && Math.floor(ms / 90) % 2 ? 0.45 : 1;
    const { rect, seats, wake } = dropship.frame(ms);
    const px = SCALE.ship;
    // The streaks its engine leaves, only while it pushes forward.
    if (s.dx > 0) fx('boost', frameAt(effectClips.boost, ms), from(at, (wake[0]! - SHIP_MID[0]! - 24) * px, (wake[1]! - SHIP_MID[1]! - 12) * px), px, alpha);
    stamp(cut(painted('dropship-rear', dropship.paint, livery), rect), at, rect, SHIP_MID, px, alpha);
    const hurt = s.hitAt >= 0 ? t - s.hitAt : Infinity;
    crew.slice(0, dropship.seats).forEach((player, seat) => {
      const [x, y, size] = seats[seat]!;
      const action = hurt < duration(clips.hit) ? 'hit' : caught < duration(clips.cheer) || t >= PLAY_MS ? 'cheer' : 'idle';
      const age = { hit: hurt, cheer: Math.min(caught, ms), idle: ms + seat * 287 }[action];
      const sat = from(at, (x! - SHIP_MID[0]!) * px, (y! - SHIP_MID[1]!) * px);
      stamp(stage.image(avatarCanvas(player.avatar, action, frameAt(clips[action], age)), true), sat, whole, [36, 60], px * size!, alpha);
    });
    stamp(cut(painted('dropship-front', dropship.paint, livery), rect), at, rect, SHIP_MID, px, alpha);
    // The blaster turns with the gunner, its muzzle where the bolts leave, and kicks when it fires.
    const fired = s.firedAt >= 0 ? t - s.firedAt : Infinity;
    const cell = blaster.cell(fired < FIRE_GAP_MS ? 3 + Math.min(2, Math.floor((fired / FIRE_GAP_MS) * 3)) : 0);
    stamp(cut(sheet('blaster'), cell), from(at, PIVOT.x, PIVOT.y, pose.a - blaster.rest), cell, blaster.origin, px, alpha);
    if (shielded) fx('shield', frameAt(effectClips.shield, t - s.hitAt), at, 6 * PX);
  }

  function flash(f: Flash, age: number) {
    const name = FLASHES[f.k];
    fx(name, frameAt(effectClips[name], age), spot(f.x, f.y), f.k === 'spark' ? SCALE.fx : 4 * PX);
    if (!f.pts) return;
    const k = age / FLASH_MS;
    const at = pointsAt(f.x, f.y, k);
    const size = POINTS.size * u;
    stage.text(f.pts > 0 ? `+${f.pts}` : `${f.pts}`, ox + at.x * u, oy + at.y * u - POINTS.rise * size, {
      size,
      fill: f.pts < 0 ? '#ff9d92' : '#fff36b',
      outline: POINTS.outline,
      alpha: Math.min(1, 2 - 2 * k),
      font: 'Lilita, sans-serif',
    });
  }

  return {
    /** `now` is server ms. */
    draw(view: SceneView, players: Player[], now: number) {
      const { width: w, height: h } = stage;
      u = Math.min(w / SKY_W, h / SKY_H);
      ox = (w - SKY_W * u) / 2;
      oy = (h - SKY_H * u) / 2;
      const ms = now - view.startsAt;
      const ahead = Math.min(AHEAD_MS, Math.max(0, ms - view.t));
      const t = view.t + ahead;
      if (view.t !== seen) delay = Math.max(0, Math.min(delay + 5, ms - view.t));
      seen = view.t;
      const frame = Math.min(100, now - last);
      last = now;
      const clock = now % 3_600_000;

      backdrop(w, h, clock);

      for (const [id, kind, x, y, vx, vy, hp] of view.foes as Array<[number, number, number, number, number, number, number]>) {
        const at = { x, y, vx, vy, k: kind };
        moveFoe(at, ahead);
        foe(spot(at.x, at.y), kind, id, hp, vx, vy, clock);
      }
      for (const id of tanks.keys()) if (!view.foes.some((one) => one[0] === id)) tanks.delete(id);
      for (const [, x, y, vx, vy, owner] of view.bolts as Array<[number, number, number, number, number, number]>) {
        const cell = shot.cell(clock);
        const plasma = painted('plasma', [shot.paint], [LIVERY[owner % LIVERY.length]![2]]);
        stamp(cut(plasma, cell), spot(x + (vx * ahead) / 1000, y + (vy * ahead) / 1000), cell, shot.pivot, SCALE.shot);
      }
      // A ship can stop at any moment, so it is drawn where it was as the view left and not guessed on to now: it would have to come back.
      const known = Math.min(ahead, Math.max(0, ms - view.t - delay));
      const going = view.ships.map((s) => {
        const to = { x: s.x, y: s.y, a: s.a };
        moveShip(to, s.dx, s.dy, s.rot, Math.min(known, (s.till ?? Infinity) - view.t));
        return to;
      });
      const nudge = nudges(going);
      const ease = 1 - Math.exp(-frame / 55);
      const drawn = view.ships.map((s, i) => {
        const to = { ...going[i]!, tilt: 0.05 * s.dy, nudge: nudge[i]! };
        const pose = shown.get(s.id) ?? to;
        shown.set(s.id, pose);
        for (const way of ['x', 'y', 'a', 'tilt', 'nudge'] as const) pose[way] += (to[way] - pose[way]) * ease;
        return { s, pose, y: pose.y + pose.nudge };
      });
      for (const id of shown.keys()) if (!view.ships.some((s) => s.id === id)) shown.delete(id);
      // The lower of two ships is in front: its crew sits up against the other's hull and hides nobody.
      for (const { s, pose, y } of drawn.sort((a, b) => a.y - b.y)) {
        const star = view.flashes.filter((f) => f.k === 'star' && Math.hypot(f.x - s.x, f.y - s.y) < 3).at(-1);
        ship(spot(pose.x, y + 0.04 * Math.sin(now / 300 + s.id * 2), pose.tilt), s, pose, aboard(s, players), star ? t - star.t : Infinity, t, clock);
      }
      for (const f of view.flashes) {
        const age = t - f.t;
        if (age >= 0 && age < FLASH_MS) flash(f, age);
      }
    },
  };
}
