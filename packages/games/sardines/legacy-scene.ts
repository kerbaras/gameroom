// TEMPORARY: the Canvas 2D drawing Sardines had before the PixiJS stage, kept word for word behind `?stage=legacy`
// so the two can be compared on a real TV. Delete this file and `LegacyVault` once that verdict is in.
import { avatarCanvas } from '@tapup/engine/client/avatar';
import { clips, frameAt, type Action, type Avatar } from '@tapup/engine/avatar';
import { isFloor, STEP_MS, type Dir, type Spot, type Walker } from './logic';

/** The vault as a canvas: sprite kit dungeon tiles at twice their size, the players' avatars at their own. */
const TILE = 64;
const INK = '#170f32';
const DARK = 'rgba(9, 5, 26, 0.985)';
const BAT_MS = 72;
const LAMP_MS = 130;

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

const WALKS: Record<Dir, Action> = { up: 'walkBack', down: 'walkFront', left: 'walkLeft', right: 'walkRight' };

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

export function createScene(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
  const shade = document.createElement('canvas');
  const sg = shade.getContext('2d')!;
  let key = '';
  let map: HTMLCanvasElement | null = null;
  let bats: Spot[] = [];

  const hole = (x: number, y: number, radius: number) => {
    const fade = sg.createRadialGradient(x, y, radius * 0.45, x, y, radius);
    fade.addColorStop(0, '#000');
    fade.addColorStop(1, 'transparent');
    sg.fillStyle = fade;
    sg.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  };

  return {
    draw({ grid, home, dark, glow, actors, light: reach }: Frame, t: number) {
      if (!grid.length || !ready()) return;
      if (key !== grid.join()) {
        key = grid.join();
        map = paintMap(grid);
        bats = roosts(grid, home);
        [canvas.width, canvas.height] = [shade.width, shade.height] = [map.width, map.height];
      }
      g.imageSmoothingEnabled = false;
      g.drawImage(map!, 0, 0);

      // Players sharing a tile stand in a huddle, so none hides another.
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
          // The huddle stands up to four abreast, in rows front to back, so every face shows. Seekers still
          // walking stand two abreast inside their own tile, so each flashlight stays where its seeker's
          // next swipe starts from.
          const crowd = sharing.get(tile)!;
          const abreast = actor.light ? Math.min(crowd, 2) : crowd <= 4 ? crowd : Math.ceil(crowd / 2);
          const row = Math.floor(slot / abreast);
          const inRow = Math.min(abreast, crowd - row * abreast);
          const dx = ((slot % abreast) - (inRow - 1) / 2) * (actor.light ? 36 : 34);
          const dy = (row - (Math.ceil(crowd / abreast) - 1) / 2) * (actor.light ? 16 : 30);
          return {
            ...actor,
            moving: glide < 1,
            px: (at.fromX + (at.x - at.fromX) * glide + 0.5) * TILE + dx,
            py: (at.fromY + (at.y - at.fromY) * glide + 0.72) * TILE + dy,
          };
        })
        .sort((a, b) => a.py - b.py);

      if (!dark) {
        for (const { light, px, py, color } of placed) {
          if (!light) continue;
          g.globalAlpha = 0.28;
          g.fillStyle = color;
          g.beginPath();
          g.arc(px, py - 14, reach * TILE, 0, Math.PI * 2);
          g.fill();
          g.globalAlpha = 1;
        }
      }
      bats.forEach(({ x, y }, i) => {
        const frame = Math.floor(t / BAT_MS + i * 2) % 6;
        g.drawImage(art.bat, frame * 72, 0, 72, 72, (x + 0.5) * TILE - 36, (y + 0.3) * TILE - 36 + Math.sin(t / 400 + i) * 5, 72, 72);
      });
      g.drawImage(art.lamp, (Math.floor(t / LAMP_MS) % 8) * 80, 0, 80, 96, (home.x + 0.5) * TILE - 80 - 26, (home.y + 0.6) * TILE - 160, 160, 192);

      for (const { at, avatar, color, action, moving, px, py } of placed) {
        g.fillStyle = 'rgba(15, 8, 40, 0.45)';
        g.beginPath();
        g.ellipse(px, py, 20, 7, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = color;
        g.lineWidth = 4;
        g.stroke();
        const clip = action ?? (moving && at.dir ? WALKS[at.dir] : 'idle');
        g.drawImage(avatarCanvas(avatar, clip, frameAt(clips[clip], t)), Math.round(px - 36), Math.round(py - 60));
      }

      if (!dark) return;
      sg.globalCompositeOperation = 'source-over';
      sg.clearRect(0, 0, shade.width, shade.height);
      sg.fillStyle = DARK;
      sg.fillRect(0, 0, shade.width, shade.height);
      sg.globalCompositeOperation = 'destination-out';
      for (const { light, px, py } of placed) if (light) hole(px, py - 14, reach * TILE * 1.2);
      for (const { x, y } of glow) hole((x + 0.5) * TILE, (y + 0.4) * TILE, TILE * 2.4);
      g.drawImage(shade, 0, 0);
    },
  };
}
