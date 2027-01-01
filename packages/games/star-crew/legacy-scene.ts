// TEMPORARY: the Canvas 2D drawing Star Crew had before the PixiJS stage, kept word for word behind `?stage=legacy`
// so the two can be compared on a real TV. Delete this file and `LegacySky` once that verdict is in.
import { avatarCanvas } from '@tapup/engine/client/avatar';
import { effectCanvas, itemCanvas } from '@tapup/engine/client/sprites';
import { CELL, clips, duration, frameAt } from '@tapup/engine/avatar';
import { effectClips, itemClip, type Effect } from '@tapup/engine/sprites';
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

const INK = '#1b0d3c';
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
const BAR = { w: 2.4, h: 0.16, edge: 0.05, full: '#ff5d73', spent: '#3a2a66' };
/** The frame of the kit's shield in which its ring is whole. */
const FIELD_FRAME = 3;
/** The middle of the dropship's hull and crew in its cell: where the game says the ship is. */
const SHIP_MID = [112, 62];
/** The effect each flash plays. */
const FLASHES: Record<Flash['k'], Effect> = { pop: 'impact', hit: 'pop', spark: 'spark', star: 'burst' };

/** A number in 0..1 that is always the same for the same `n`. */
const noise = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

/** Everyone aboard a ship, in the order they sit. */
export const aboard = (ship: { crew: string[]; away: string[] }, players: Player[]) => players.filter(({ id }) => ship.crew.includes(id) || ship.away.includes(id));

/** Draws the battle on a canvas. Flies everything on from the last view so it moves every frame. */
export function createScene(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
  /** Where each ship is drawn: it eases to where the server says, so a late correction slides instead of jumping. */
  const shown = new Map<number, { x: number; y: number; a: number; tilt: number; nudge: number }>();
  /** Each tank's strength when it was first and last drawn, and when it last lost some: it flinches. */
  const tanks = new Map<number, { full: number; hp: number; hurtAt: number }>();
  let last = 0;
  /** The time of the view drawn last, and how many ms after its time the TV gets one: the least of late, so one slow view does not count. */
  let seen = 0;
  let delay = Infinity;
  /** Canvas px per sky unit, and the sky's top-left corner. */
  let u = 1, ox = 0, oy = 0;

  /** Draws `rect` of `image` with its point `mid` on the origin, `px` units to a pixel. */
  const stamp = (image: CanvasImageSource | undefined, [x, y, w, h]: Rect, mid: readonly number[], px: number) => {
    if (image) g.drawImage(image, x, y, w, h, -mid[0]! * px, -mid[1]! * px, w * px, h * px);
  };
  const whole: Rect = [0, 0, CELL, CELL];
  const fx = (name: Effect, ms: number, px: number) => stamp(effectCanvas(name, frameAt(effectClips[name], ms)), whole, [CELL / 2, CELL / 2], px);

  /** The kit's space scene: its sky, its streaks of light drifting past, and a strip of its moon rock along the bottom. */
  function backdrop(w: number, h: number, ms: number) {
    const px = Math.max(w / SPACE.w, h / SPACE.h);
    g.fillStyle = INK;
    g.fillRect(0, 0, w, h);
    g.save();
    g.translate((w - SPACE.w * px) / 2, (h - SPACE.h * px) / 2);
    g.scale(px, px);
    const sky = sheet('space');
    if (sky) g.drawImage(sky, 0, 0);
    for (let i = 0; i < 82; i++) {
      const x = (((noise(i) * SPACE.w - ms * (0.02 + (i % 4) * 0.035)) % SPACE.w) + SPACE.w) % SPACE.w;
      g.fillStyle = i % 2 ? '#68e6ff' : '#fff9e4';
      g.fillRect(Math.round(x), Math.round(noise(i + 200) * SPACE.h), 1 + (i % 6), 1);
    }
    const tiles = sheet('terrain-side');
    const far = ms * GROUND_SPEED;
    const first = Math.floor(far / TILE);
    // Flat, top edge showing, and in the dusk: far below the ships and nothing to fly around.
    const [x, y] = moonTile(2 | 4 | 8);
    g.fillStyle = 'rgb(27 13 60 / 0.45)';
    for (let column = first; tiles && (column - first - 1) * TILE < SPACE.w; column++) {
      const left = Math.round(column * TILE - far);
      g.drawImage(tiles, x, y, TILE, TILE, left, SPACE.h - TILE, TILE, TILE);
      g.fillRect(left, SPACE.h - TILE, TILE, TILE);
    }
    g.restore();
  }

  /** Each foe is drawn around the origin, facing left. */
  function foe(kind: number, id: number, hp: number, vx: number, vy: number, ms: number) {
    const { sheet: name, px, mid } = FOES[kind]!;
    const at = ms + id * 214;
    if (kind === STAR) return stamp(itemCanvas('sunStar', frameAt(itemClip('sunStar'), at)), whole, mid, px);
    if (kind === DART) {
      // The kit's rocket flies right: turned around, and tipped the way it is going.
      g.scale(-1, 1);
      g.rotate(Math.atan2(vy, -vx));
      return stamp(sheet(name), shot.cell(at), mid, px);
    }
    if (kind === ROCK) return stamp(sheet(id % 3 ? name : 'crystal'), life.cell('idle', at), mid, px);
    const tank = tanks.get(id) ?? { full: hp, hp, hurtAt: -Infinity };
    if (hp < tank.hp) [tank.hp, tank.hurtAt] = [hp, ms];
    tanks.set(id, tank);
    const flinch = ms - tank.hurtAt;
    // The drone is wide and flat but is hit as a ball: its force field shows how far it reaches.
    if (kind === TANK || kind === BOSS) {
      g.globalAlpha = 0.75;
      stamp(effectCanvas('shield', FIELD_FRAME), whole, [CELL / 2, CELL / 2], px);
      g.globalAlpha = 1;
    }
    stamp(sheet(name), flinch < life.clips.hit.duration ? life.cell('hit', flinch) : life.cell('flap', at), mid, px);
    if (kind !== BOSS) return;
    // What is left of the boss, over its head: the whole crew can see how much more it takes.
    const top = -RADIUS[BOSS]! - 0.45;
    g.fillStyle = INK;
    g.fillRect(-BAR.w / 2 - BAR.edge, top - BAR.edge, BAR.w + 2 * BAR.edge, BAR.h + 2 * BAR.edge);
    g.fillStyle = BAR.spent;
    g.fillRect(-BAR.w / 2, top, BAR.w, BAR.h);
    g.fillStyle = BAR.full;
    g.fillRect(-BAR.w / 2, top, (BAR.w * hp) / tank.full, BAR.h);
  }

  /** A ship around the origin: the kit's dropship in the ship's own paint, its crew sat in it, and the blaster on its nose. */
  function ship(s: SceneShip, pose: { a: number }, crew: Player[], caught: number, t: number, ms: number) {
    const livery = LIVERY[s.id % LIVERY.length]!;
    const shielded = s.hitAt >= 0 && t - s.hitAt < SHIELD_MS;
    if (shielded && Math.floor(ms / 90) % 2) g.globalAlpha = 0.45;
    const { rect, seats, wake } = dropship.frame(ms);
    const px = SCALE.ship;
    // The streaks its engine leaves, only while it pushes forward.
    if (s.dx > 0) {
      g.save();
      g.translate((wake[0]! - SHIP_MID[0]! - 24) * px, (wake[1]! - SHIP_MID[1]! - 12) * px);
      fx('boost', ms, px);
      g.restore();
    }
    stamp(painted('dropship-rear', dropship.paint, livery), rect, SHIP_MID, px);
    const hurt = s.hitAt >= 0 ? t - s.hitAt : Infinity;
    crew.slice(0, dropship.seats).forEach((player, seat) => {
      const [x, y, size] = seats[seat]!;
      g.save();
      g.translate((x! - SHIP_MID[0]!) * px, (y! - SHIP_MID[1]!) * px);
      const action = hurt < duration(clips.hit) ? 'hit' : caught < duration(clips.cheer) || t >= PLAY_MS ? 'cheer' : 'idle';
      const at = { hit: hurt, cheer: Math.min(caught, ms), idle: ms + seat * 287 }[action];
      stamp(avatarCanvas(player.avatar, action, frameAt(clips[action], at)), whole, [36, 60], px * size!);
      g.restore();
    });
    stamp(painted('dropship-front', dropship.paint, livery), rect, SHIP_MID, px);
    // The blaster turns with the gunner, its muzzle where the bolts leave, and kicks when it fires.
    const fired = s.firedAt >= 0 ? t - s.firedAt : Infinity;
    g.save();
    g.translate(PIVOT.x, PIVOT.y);
    g.rotate(pose.a - blaster.rest);
    stamp(sheet('blaster'), blaster.cell(fired < FIRE_GAP_MS ? 3 + Math.min(2, Math.floor((fired / FIRE_GAP_MS) * 3)) : 0), blaster.origin, px);
    g.restore();
    g.globalAlpha = 1;
    if (shielded) fx('shield', t - s.hitAt, 6 * PX);
  }

  function flash(f: Flash, age: number) {
    fx(FLASHES[f.k], age, f.k === 'spark' ? SCALE.fx : 4 * PX);
    if (!f.pts) return;
    const k = age / FLASH_MS;
    const at = pointsAt(f.x, f.y, k);
    // Lettering is drawn at a real font size and scaled down: a canvas rounds a font of half a pixel badly.
    g.globalAlpha = Math.min(1, 2 - 2 * k);
    g.translate(at.x - f.x, at.y - f.y);
    g.scale(0.01, 0.01);
    g.font = '52px Lilita, sans-serif';
    g.textAlign = 'center';
    g.lineJoin = 'round';
    g.lineWidth = 12;
    g.strokeStyle = INK;
    g.fillStyle = f.pts < 0 ? '#ff9d92' : '#fff36b';
    const text = f.pts > 0 ? `+${f.pts}` : `${f.pts}`;
    g.strokeText(text, 0, 0);
    g.fillText(text, 0, 0);
    g.globalAlpha = 1;
  }

  return {
    /** `now` is server ms. */
    draw(view: SceneView, players: Player[], now: number) {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(canvas.clientWidth * ratio);
      const h = Math.round(canvas.clientHeight * ratio);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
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

      g.setTransform(1, 0, 0, 1, 0, 0);
      g.imageSmoothingEnabled = false;
      backdrop(w, h, now % 3_600_000);
      g.setTransform(u, 0, 0, u, ox, oy);

      for (const [id, kind, x, y, vx, vy, hp] of view.foes as Array<[number, number, number, number, number, number, number]>) {
        const at = { x, y, vx, vy, k: kind };
        moveFoe(at, ahead);
        g.save();
        g.translate(at.x, at.y);
        foe(kind, id, hp, vx, vy, now % 3_600_000);
        g.restore();
      }
      for (const id of tanks.keys()) if (!view.foes.some((one) => one[0] === id)) tanks.delete(id);
      for (const [, x, y, vx, vy, owner] of view.bolts as Array<[number, number, number, number, number, number]>) {
        g.save();
        g.translate(x + (vx * ahead) / 1000, y + (vy * ahead) / 1000);
        stamp(painted('plasma', [shot.paint], [LIVERY[owner % LIVERY.length]![2]]), shot.cell(now % 3_600_000), shot.pivot, SCALE.shot);
        g.restore();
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
        g.save();
        g.translate(pose.x, y + 0.04 * Math.sin(now / 300 + s.id * 2));
        g.rotate(pose.tilt);
        ship(s, pose, aboard(s, players), star ? t - star.t : Infinity, t, now % 3_600_000);
        g.restore();
      }
      for (const f of view.flashes) {
        const age = t - f.t;
        if (age < 0 || age >= FLASH_MS) continue;
        g.save();
        g.translate(f.x, f.y);
        flash(f, age);
        g.restore();
      }
    },
  };
}
