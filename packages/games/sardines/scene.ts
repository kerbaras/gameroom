import { avatarCanvas } from '@tapup/engine/client/avatar';
import type { Put, Stage, Texture } from '@tapup/engine/client/stage';
import { clips, frameAt, type Action, type Avatar } from '@tapup/engine/avatar';
import { isFloor, STEP_MS, type Dir, type Spot, type Walker } from './logic';

/** The vault, in its own pixels: sprite kit dungeon tiles at twice their size, the players' avatars at their own. */
export const TILE = 64;
const INK = '#170f32';
const DARK = { color: 0x09051a, alpha: 0.985 };
/** The shadow a player stands on, ringed in their colour. */
const RING = { w: 48, h: 22 };
const BAT_MS = 72;
const LAMP_MS = 130;
/** The side of the picture a light is cut out of the dark with, in its own pixels. */
const HOLE = 256;

const FILES = import.meta.glob<string>('./art/*.png', { eager: true, query: '?url', import: 'default' });
const art = Object.fromEntries(
  ['floor', 'wall', 'lamp', 'bat'].map((name) => {
    const image = new Image();
    image.src = FILES[`./art/${name}.png`]!;
    return [name, image];
  }),
) as Record<'floor' | 'wall' | 'lamp' | 'bat', HTMLImageElement>;
const ready = () => Object.values(art).every((image) => image.complete && image.naturalWidth > 0);

/** A fixed number in [0, 1) for a tile. */
const noise = (a: number, b: number): number => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

export interface Actor {
  at: Walker;
  avatar: Avatar;
  color: string;
  /** Left out, they walk or idle the way they face. */
  action?: Action;
  /** Carries a flashlight. */
  light?: boolean;
}

export interface Frame {
  grid: string[];
  home: Spot;
  /** Dark but for the flashlights and `glow`, or fully lit with the flashlights' reach drawn on. */
  dark: boolean;
  glow: Spot[];
  actors: Actor[];
  /** How far a flashlight reaches, in tiles. */
  light: number;
}

/** How far from a wall beside them a player's feet are at least, in vault pixels. */
const WALL_GAP = 14;

/**
 * Where the feet of player `slot` of the `crowd` on tile `at` are, in vault pixels. Players sharing a tile stand in a
 * huddle, so none hides another: up to four abreast, in rows front to back, so every face shows. It is as wide as the
 * floor there lets it be, and steps aside from a wall. Seekers still walking stand two abreast inside their own tile, so
 * each flashlight stays where its seeker's next swipe starts from.
 */
export function standing(grid: string[], at: Spot, crowd: number, slot: number, seeking: boolean): Spot {
  const [gap, rowGap] = seeking ? [36, 16] : [34, 30];
  let [from, to] = [at.x, at.x + 1];
  if (!seeking) {
    while (isFloor(grid, from - 1, at.y)) from--;
    while (isFloor(grid, to, at.y)) to++;
  }
  const [min, max] = [from * TILE + WALL_GAP, to * TILE - WALL_GAP];
  const abreast = Math.min(crowd <= 4 ? crowd : Math.ceil(crowd / 2), Math.floor((max - min) / gap) + 1);
  const row = Math.floor(slot / abreast);
  const inRow = Math.min(abreast, crowd - row * abreast);
  const half = ((abreast - 1) / 2) * gap;
  const middle = Math.min(max - half, Math.max(min + half, (at.x + 0.5) * TILE));
  return {
    x: middle + ((slot % abreast) - (inRow - 1) / 2) * gap,
    y: (at.y + 0.72) * TILE + (row - (Math.ceil(crowd / abreast) - 1) / 2) * rowGap,
  };
}

const WALKS: Record<Dir, Action> = { up: 'walkBack', down: 'walkFront', left: 'walkLeft', right: 'walkRight' };

/** The vault's walls and floors, one canvas pixel to a vault pixel. */
function paintMap(grid: string[]): HTMLCanvasElement {
  const map = document.createElement('canvas');
  map.width = grid[0]!.length * TILE;
  map.height = grid.length * TILE;
  const g = map.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.fillStyle = INK;
  g.fillRect(0, 0, map.width, map.height);
  const each = (paint: (x: number, y: number) => void) => grid.forEach((row, y) => [...row].forEach((_, x) => paint(x, y)));
  // Walls show their face above every floor tile they look down on.
  each((x, y) => {
    if (isFloor(grid, x, y) || !isFloor(grid, x, y + 1)) return;
    g.drawImage(art.wall, x * TILE, y * TILE + 12, TILE, TILE);
    g.fillStyle = '#997aca';
    g.fillRect(x * TILE, y * TILE + 10, TILE, 8);
  });
  each((x, y) => {
    if (!isFloor(grid, x, y)) return;
    const mask = +isFloor(grid, x, y - 1) | (+isFloor(grid, x + 1, y) << 1) | (+isFloor(grid, x, y + 1) << 2) | (+isFloor(grid, x - 1, y) << 3);
    g.drawImage(art.floor, mask * 32, Math.floor(noise(x, y) * 4) * 32, 32, 32, x * TILE, y * TILE, TILE, TILE);
  });
  return map;
}

/** A few bats that hang about the vault, away from the lamp. */
function roosts(grid: string[], home: Spot): Spot[] {
  const tiles: Spot[] = [];
  grid.forEach((row, y) => [...row].forEach((_, x) => isFloor(grid, x, y) && Math.hypot(x - home.x, y - home.y) > 3 && tiles.push({ x, y })));
  return tiles.sort((a, b) => noise(a.y, a.x) - noise(b.y, b.x)).slice(0, 5);
}

/** Draws the vault as large as fits the stage, in the middle of it. */
export function createScene(stage: Stage) {
  let key = '';
  let bats: Spot[] = [];

  return {
    draw({ grid, home, dark, glow, actors, light: reach }: Frame, t: number) {
      if (!grid.length || !ready()) return;
      if (key !== grid.join()) {
        key = grid.join();
        bats = roosts(grid, home);
      }
      const width = grid[0]!.length * TILE;
      const height = grid.length * TILE;
      // Everything below is placed in vault pixels: `scale` stage pixels each, from (left, top).
      const scale = Math.min(stage.width / width, stage.height / height);
      const left = Math.round((stage.width - width * scale) / 2);
      const top = Math.round((stage.height - height * scale) / 2);
      const put = (texture: Texture, x: number, y: number, w: number, h: number, how?: Put) =>
        stage.put(texture, left + x * scale, top + y * scale, w * scale, h * scale, how);
      /** Something painted in vault pixels, at the size the stage shows it. */
      const baked = (name: string, w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) =>
        stage.baked(`${name}:${scale}`, w * scale, h * scale, (g) => {
          g.scale(scale, scale);
          paint(g);
        });

      // The map is pixel art, so it is enlarged once, with hard edges, and then shown as it is.
      const map = stage.baked(`map:${key}:${scale}`, width * scale, height * scale, (g) => {
        g.imageSmoothingEnabled = false;
        g.drawImage(paintMap(grid), 0, 0, width * scale, height * scale);
      });
      stage.put(map, left, top, map.width, map.height);

      const sharing = new Map<string, number>();
      for (const { at } of actors) sharing.set(`${at.x},${at.y}`, (sharing.get(`${at.x},${at.y}`) ?? 0) + 1);
      const seated = new Map<string, number>();
      const placed = actors
        .map((actor) => {
          const { at } = actor;
          const tile = `${at.x},${at.y}`;
          const slot = seated.get(tile) ?? 0;
          seated.set(tile, slot + 1);
          const glide = Math.min(1, Math.max(0, (t - at.movedAt) / STEP_MS));
          const feet = standing(grid, at, sharing.get(tile)!, slot, !!actor.light);
          return {
            ...actor,
            moving: glide < 1,
            px: feet.x + (at.fromX - at.x) * (1 - glide) * TILE,
            py: feet.y + (at.fromY - at.y) * (1 - glide) * TILE,
          };
        })
        .sort((a, b) => a.py - b.py);

      if (!dark) {
        const radius = reach * TILE;
        for (const { light, px, py, color } of placed) {
          if (!light) continue;
          const disc = baked(`reach:${color}:${radius}`, radius * 2, radius * 2, (g) => {
            g.fillStyle = color;
            g.beginPath();
            g.arc(radius, radius, radius, 0, Math.PI * 2);
            g.fill();
          });
          put(disc, px - radius, py - 14 - radius, radius * 2, radius * 2, { alpha: 0.28 });
        }
      }
      bats.forEach(({ x, y }, i) => {
        const frame = Math.floor(t / BAT_MS + i * 2) % 6;
        put(stage.part(art.bat, frame * 72, 0, 72, 72), (x + 0.5) * TILE - 36, (y + 0.3) * TILE - 36 + Math.sin(t / 400 + i) * 5, 72, 72);
      });
      put(stage.part(art.lamp, (Math.floor(t / LAMP_MS) % 8) * 80, 0, 80, 96), (home.x + 0.5) * TILE - 80 - 26, (home.y + 0.6) * TILE - 160, 160, 192);

      for (const { at, avatar, color, action, moving, px, py } of placed) {
        const ring = baked(`ring:${color}`, RING.w, RING.h, (g) => {
          g.fillStyle = 'rgba(15, 8, 40, 0.45)';
          g.beginPath();
          g.ellipse(RING.w / 2, RING.h / 2, 20, 7, 0, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = color;
          g.lineWidth = 4;
          g.stroke();
        });
        put(ring, px - RING.w / 2, py - RING.h / 2, RING.w, RING.h);
        const clip = action ?? (moving && at.dir ? WALKS[at.dir] : 'idle');
        const cell = avatarCanvas(avatar, clip, frameAt(clips[clip], t));
        put(stage.image(cell, true), Math.round(px - 36), Math.round(py - 60), cell.width, cell.height);
      }

      if (!dark) return;
      // One hole for every size of light: it fades out over the outer half of its radius.
      const hole = stage.baked('hole', HOLE, HOLE, (g) => {
        const fade = g.createRadialGradient(HOLE / 2, HOLE / 2, HOLE * 0.225, HOLE / 2, HOLE / 2, HOLE / 2);
        fade.addColorStop(0, '#000');
        fade.addColorStop(1, 'transparent');
        g.fillStyle = fade;
        g.fillRect(0, 0, HOLE, HOLE);
      });
      const lit = (x: number, y: number, radius: number) => put(hole, x - radius, y - radius, radius * 2, radius * 2, { blend: 'erase' });
      // The dark is one picture with the lights cut out of it, so two lights that overlap leave no seam.
      stage.layer(() => {
        stage.fill(DARK.color, left, top, width * scale, height * scale);
        for (const { light, px, py } of placed) if (light) lit(px, py - 14, reach * TILE * 1.2);
        for (const { x, y } of glow) lit((x + 0.5) * TILE, (y + 0.4) * TILE, TILE * 2.4);
      }, DARK.alpha);
    },
  };
}
