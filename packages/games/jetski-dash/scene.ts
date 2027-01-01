import { avatarCanvas } from '@tapup/engine/client/avatar';
import { effectCanvas } from '@tapup/engine/client/sprites';
import type { Stage } from '@tapup/engine/client/stage';
import { frameAt, type Avatar } from '@tapup/engine/avatar';
import { effectClips, type Effect } from '@tapup/engine/sprites';
import type { Player } from '@tapup/shared/protocol';
import { acrossIn, bayOf, buildCourse, KINDS, LANE_PX, markX, MAX_BEHIND_MS, SPIN_MS, STEP_MS, stepRace, type BayId, type Mark, type Rider } from './logic';
import { riderPose } from './pose';
import { fixtures, jetski, life, sheet, tile, TILE, TILE_SHEETS, type Fixture, type Material } from './sprites';

export interface SceneView {
  startsAt: number;
  runMs: number;
  t: number;
  seed: number;
  /** The bay being raced; the Lagoon when a race from before there were bays names none. */
  bay?: BayId;
  riders: Record<string, Rider>;
  /** Each rider's score once the line is crossed, in metres. */
  final: Record<string, number> | null;
}

/** The scene is drawn in the kit's own pixels and scaled up whole, so a screen this tall shows them 1:1. */
const ROWS_PX = 360;
/** The part of the channel riders use, which is what the hit boxes are measured against. */
const LANE = LANE_PX;
/** The channel the race is steered in: the lane and a tile each side, so a hull at the limit stays on the water. The banks take whatever is left of the screen. */
const CHANNEL = LANE + 2 * TILE;
/** Sprite pixels scrolled per ms of course on the Lagoon; a bay ridden faster scrolls faster. */
const PX_PER_MS = 0.085;
/** Where the leader rides, as a share of the screen height: the rest of the pack trails below. */
const LEADER = 0.64;
/** A puff of foam is left in the wake this often. */
const PUFF_MS = 70;
const INK = '#1b0d3c';
/** What a bay looks like beside the channel: the land, what stands on it and in the shallows (each up to its share of the tiles), and how many tiles of shallows the banks keep. */
interface Shore {
  land: Material;
  onLand: Array<[Fixture, number]>;
  inShallows: Array<[Fixture, number]>;
  shallows: number;
}
const SHORES: Record<BayId, Shore> = {
  lagoon: {
    land: 'dunes',
    onLand: [['palm', 0.2], ['bush', 0.32], ['rock', 0.4], ['flower', 0.54]],
    inShallows: [['rock', 0.3], ['reed', 0.5], ['coral', 0.62]],
    shallows: 0,
  },
  // Out past the beach: open water either side, thick with coral.
  reef: {
    land: 'dunes',
    onLand: [['palm', 0.25], ['rock', 0.4]],
    inShallows: [['coral', 0.42], ['rock', 0.56]],
    shallows: 2,
  },
  // A river through the woods: grass to the water's edge, reeds at the foot of it.
  rapids: {
    land: 'meadow',
    onLand: [['pine', 0.34], ['bush', 0.46], ['rock', 0.56], ['flower', 0.68]],
    inShallows: [['reed', 0.45], ['rock', 0.7]],
    shallows: 0,
  },
};
/** How far below where it floats a sprite's feet are, so the middle of it is where it is hit. */
const SUNK = 11;

/** A one-shot effect left on the water where something happened. */
interface Burst {
  name: Effect;
  /** Across the channel, 0 to 1. */
  x: number;
  /** Course ms. */
  d: number;
  /** Sprite pixels above the water. */
  up: number;
  at: number;
}

/** A number in 0..1 that is always the same for the same `n`. */
const noise = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

const mix = (from: string, to: string, share: number) =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(from.slice(i, i + 2), 16) * (1 - share) + parseInt(to.slice(i, i + 2), 16) * share).toString(16).padStart(2, '0')).join('')}`;
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Draws the channel from above, scrolling with the pack. Rides the players on from the last view so they move every frame. */
export function createScene(stage: Stage) {
  const measure = document.createElement('canvas').getContext('2d')!;
  const hits = new Map<string, number>();
  const home = new Set<string>();
  const puffed = new Map<string, number>();
  const painted = new Map<string, HTMLCanvasElement>();
  let bursts: Burst[] = [];
  let course: Mark[] = [];
  let seed = -1;
  let bayId: BayId | undefined;
  let camera = -1;
  let ground2d: CanvasRenderingContext2D | undefined;
  let groundKey = '';
  /** How many screen pixels one of the kit's is shown as: everything but the names is placed in the kit's pixels. */
  let zoom = 1;

  /** One cell of a jetski sheet with the kit's paint swapped for the player's colour. */
  function paint(layer: 'jetski-rear' | 'jetski-front', colour: string, [sx, sy, sw, sh]: readonly [number, number, number, number]): HTMLCanvasElement | undefined {
    const art = sheet(layer);
    if (!art) return undefined;
    const key = `${layer}${colour}${sx},${sy}`;
    let mine = painted.get(key);
    if (!mine) {
      mine = document.createElement('canvas');
      mine.width = sw;
      mine.height = sh;
      const c = mine.getContext('2d')!;
      c.drawImage(art, sx, sy, sw, sh, 0, 0, sw, sh);
      const pixels = c.getImageData(0, 0, sw, sh);
      const swaps = [colour, mix(colour, INK, 0.38), mix(colour, '#ffffff', 0.45)].map((to, i) => [rgb(jetski.paint[i]!), rgb(to)] as const);
      for (let i = 0; i < pixels.data.length; i += 4) {
        const to = swaps.find(([from]) => from[0] === pixels.data[i] && from[1] === pixels.data[i + 1] && from[2] === pixels.data[i + 2])?.[1];
        if (to) pixels.data.set(to, i);
      }
      c.putImageData(pixels, 0, 0);
      painted.set(key, mine);
    }
    return mine;
  }

  /** One cell of a sheet with its pivot at (x, y), mirrored if `flip`. */
  function cell(art: HTMLImageElement | undefined, [sx, sy, sw, sh]: readonly number[], [px, py]: readonly number[], x: number, y: number, flip = false, alpha?: number) {
    if (!art) return;
    const texture = stage.part(art, sx!, sy!, sw!, sh!);
    if (flip) stage.put(texture, (x - px! + sw!) * zoom, (y - py!) * zoom, -sw! * zoom, sh! * zoom, { alpha });
    else stage.put(texture, (x - px!) * zoom, (y - py!) * zoom, sw! * zoom, sh! * zoom, { alpha });
  }

  /** A 72 × 72 canvas of pixel art with its corner at (x, y). */
  function stamp(art: HTMLCanvasElement, x: number, y: number) {
    stage.put(stage.image(art, true), x * zoom, y * zoom, art.width * zoom, art.height * zoom);
  }

  /** One of the console's effects, `ms` into it, centred on (x, y). Nothing once a one-shot is over. */
  function effect(name: Effect, ms: number, x: number, y: number) {
    const clip = effectClips[name];
    if (!clip.loop && ms >= clip.frames.reduce((sum, frame) => sum + frame.ms, 0)) return;
    stamp(effectCanvas(name, frameAt(clip, ms)), x - 36, y - 36);
  }

  return {
    draw(view: SceneView, players: Player[], now: number) {
      const w = stage.width;
      const h = stage.height;
      // Whole-number scale, held back in a tall window so the full channel stays in view.
      zoom = Math.max(1, Math.min(Math.round(h / ROWS_PX), Math.floor(w / CHANNEL)));
      const vw = Math.ceil(w / zoom);
      const vh = Math.ceil(h / zoom);
      const bay = bayOf(view.bay);
      const shore = SHORES[view.bay ?? 'lagoon'];
      const pxPerMs = PX_PER_MS * bay.pace;
      if (view.seed !== seed || view.bay !== bayId) {
        seed = view.seed;
        bayId = view.bay;
        course = buildCourse(seed, bay);
        camera = -1;
        bursts = [];
        home.clear();
      }

      // The server rides in steps; carry on from its last one up to this frame.
      const t = Math.max(0, now - view.startsAt);
      const ahead = Math.max(0, Math.min(t - view.t, 1_000));
      const riders = Object.entries(view.riders).map(([id, f]) => [id, { ...f }] as const);
      let stepped = view.t;
      for (; stepped + STEP_MS <= view.t + ahead; stepped += STEP_MS) {
        stepRace(
          riders.map(([, f]) => f),
          course,
          stepped,
        );
      }
      const rest = Math.max(0, view.t + ahead - stepped);
      const raced = stepped + rest;
      const along = (f: Rider) => f.d + (raced < f.spinUntil ? 0 : rest);

      const lead = Math.max(0, ...riders.map(([, f]) => along(f)));
      // Ease the camera so the leader spinning out slows the water instead of stopping it dead.
      camera = camera < 0 || Math.abs(lead - camera) > 600 ? lead : camera + (lead - camera) * 0.2;
      const scroll = Math.round(camera * pxPerMs);
      const front = Math.round(vh * LEADER);
      const left = Math.round(vw / 2) - CHANNEL / 2;
      const toY = (d: number) => front - (Math.round(d * pxPerMs) - scroll);
      const toX = (x: number) => left + TILE + Math.round(x * LANE);
      const inShot = (d: number) => toY(d) > -40 && toY(d) < vh + 100;

      // The banks wander: the sand comes right up to the channel or leaves a tile of shallows, full of rocks and reeds.
      const shallows = (row: number, side: number) => shore.shallows + Math.round(0.5 + 0.5 * Math.sin(row * 0.45 + (seed % 97) + side * 2.3) + 0.2 * Math.sin(row * 1.3 + side));
      const columns = CHANNEL / TILE;
      const ground = (col: number, row: number): Material =>
        col < -shallows(row, 0) || col >= columns + shallows(row, 1) ? shore.land : 'lagoon';
      const chance = (col: number, row: number) => noise(col * 31.7 + row * 17.3 + (seed % 89));
      // Far things first, so whatever is nearer the bottom of the screen is drawn over them.
      const things: Array<{ y: number; draw: () => void }> = [];

      // The ground is painted in the kit's pixels onto one picture, again only when a row scrolls in or the water moves on a frame; every other frame just slides it.
      const lastRow = Math.floor((scroll + front) / TILE);
      // Always the same number of rows, two or three past the top of the screen, so the picture keeps one size as it scrolls.
      const firstRow = lastRow - Math.ceil(vh / TILE) - 2;
      const firstCol = Math.floor(-left / TILE);
      const cols = Math.ceil((vw - left) / TILE) - firstCol;
      const sheets = TILE_SHEETS.map((name) => sheet(name));
      const key = [seed, bayId, firstRow, lastRow, firstCol, cols, Math.floor(now / 214) % 4, sheets.filter(Boolean).length].join();
      const fresh = key !== groundKey;
      if (fresh) {
        groundKey = key;
        const gw = cols * TILE;
        const gh = (lastRow - firstRow + 1) * TILE;
        // A texture keeps the size of the canvas it was made from, so another size is another canvas.
        if (!ground2d || ground2d.canvas.width !== gw || ground2d.canvas.height !== gh) {
          const canvas = document.createElement('canvas');
          canvas.width = gw;
          canvas.height = gh;
          ground2d = canvas.getContext('2d')!;
        }
        ground2d.clearRect(0, 0, gw, gh);
      }
      for (let row = firstRow; row <= lastRow; row++) {
        const y = front - ((row + 1) * TILE - scroll);
        for (let col = firstCol; col < firstCol + cols; col++) {
          const x = left + col * TILE;
          const here = ground(col, row);
          if (fresh) {
            const same = (c: number, r: number) => (ground(c, r) === here ? 1 : 0);
            const mask = same(col, row + 1) | (same(col + 1, row) << 1) | (same(col, row - 1) << 2) | (same(col - 1, row) << 3);
            const variant = Math.floor(chance(col, row) * 4) + (here === 'lagoon' ? Math.floor(now / 214) : 0);
            const art = sheets[variant % 4];
            const [sx, sy] = tile(here, mask);
            if (art) ground2d!.drawImage(art, sx, sy, TILE, TILE, (col - firstCol) * TILE, (lastRow - row) * TILE, TILE, TILE);
          }

          const inChannel = col >= 0 && col < columns;
          if (inChannel) continue;
          const roll = chance(col + 0.5, row);
          const stands = (here === 'lagoon' ? shore.inShallows : shore.onLand).find(([, share]) => roll < share)?.[0];
          // Palms are wider than a tile, so they only take every other one.
          if (!stands || (stands === 'palm' && (col + row) % 2 !== 0)) continue;
          const at = { x: x + TILE / 2 + Math.round((chance(col, row + 0.5) - 0.5) * 8), y: y + 24 };
          things.push({ y: at.y, draw: () => cell(sheet('terrain-props'), fixtures.cell(stands, now + roll * 1000), fixtures.pivot, at.x, at.y) });
        }
      }

      const groundArt = ground2d!.canvas;
      if (fresh) stage.repainted(groundArt);
      stage.put(stage.image(groundArt, true), (left + firstCol * TILE) * zoom, (front - ((lastRow + 1) * TILE - scroll)) * zoom, groundArt.width * zoom, groundArt.height * zoom);

      // The line is the kit's chequered tile laid bank to bank, with a flag on each bank.
      if (inShot(view.runMs)) {
        const y = toY(view.runMs);
        const row = Math.floor((view.runMs * pxPerMs) / TILE);
        const [sx, sy] = fixtures.cell('finish', 0);
        const from = -shallows(row, 0);
        const to = columns + shallows(row, 1);
        const art = sheet('terrain-props');
        // The tile itself is the 32 × 32 standing on the cell's pivot.
        for (let col = from; art && col < to; col++) stage.put(stage.part(art, sx + fixtures.pivot[0] - TILE / 2, sy + fixtures.pivot[1] - TILE, TILE, TILE), (left + col * TILE) * zoom, (y - TILE / 2) * zoom, TILE * zoom, TILE * zoom);
        for (const x of [left + from * TILE - TILE / 2, left + to * TILE + TILE / 2]) {
          things.push({ y: y + TILE / 2, draw: () => cell(art, fixtures.cell('checkpoint', now), fixtures.pivot, x, y + TILE / 2) });
        }
      }

      // Koi drift across under the surface: something alive in the water that is not in the way.
      const SHOAL_MS = 1_300;
      for (let d = Math.floor((camera - 1_500) / SHOAL_MS) * SHOAL_MS; d < camera + 8_000; d += SHOAL_MS) {
        if (noise(d + seed) > 0.45 || !inShot(d)) continue;
        const east = noise(d + 1) < 0.5;
        const span = CHANNEL - 72;
        const swum = (noise(d + 2) * span + now * 0.012) % span;
        cell(sheet('koi'), life.cell('swim', now + d), life.pivot, left + 36 + (east ? swum : span - swum), toY(d + 400) + SUNK, !east, 0.4);
      }

      for (const [i, mark] of course.entries()) {
        if (!inShot(mark.at)) continue;
        const kind = KINDS[mark.kind]!;
        const x = toX(markX(mark, raced));
        const y = toY(mark.at);
        things.push({
          y: y + SUNK,
          draw() {
            // Each sits in a ring of ripples, which is what says it is in the water and not on it.
            effect('ripple', (now + i * 131) % 528, x, y + SUNK - 2);
            if (kind === 'buoy' || kind === 'coral') cell(sheet('terrain-props'), fixtures.cell(kind, now + i * 60), fixtures.pivot, x, y + SUNK + 2);
            else cell(sheet(kind), life.cell(kind === 'puffer' || kind === 'reefShark' ? 'swim' : 'idle', now + i * 190), life.pivot, x, y + SUNK, i % 2 === 1);
          },
        });
      }

      // Riders sit side by side in the race itself, so each is drawn where it is hit and nobody is hidden.
      const shown = acrossIn(
        riders.map(([, f]) => f),
        course,
        stepped,
        Math.min(rest, STEP_MS),
      );
      const names: Array<{ text: string; x: number; y: number; fill: string }> = [];
      const seen = new Set<string>();
      for (const [i, [id, f]] of riders.entries()) {
        const player = players.find((one) => one.id === id);
        if (!player) continue;
        seen.add(id);
        const d = along(f);
        const across = shown[i]!;
        const x = toX(across);
        const y = toY(d);
        const spin = raced < f.spinUntil;
        const done = view.final !== null && f.d >= view.runMs;
        if (f.hits > (hits.get(id) ?? 0)) bursts.push({ name: 'splash', x: across, d, up: 6, at: now }, { name: 'impact', x: across, d, up: 22, at: now });
        hits.set(id, f.hits);
        if (done && !home.has(id)) {
          home.add(id);
          bursts.push({ name: 'confetti', x: across, d, up: 44, at: now });
        }
        const { turn, action, pose } = riderPose(f, raced, now, view.final && { final: view.final, id, runMs: view.runMs });
        const bob = jetski.frame(turn, now + f.x * 800);
        // Foam is left on the water where the hull was, a puff from each side in turn, so the wake follows every swerve.
        if (t > 0 && !spin && !done && now - (puffed.get(id) ?? 0) >= PUFF_MS) {
          puffed.set(id, now);
          const side = Math.floor(now / PUFF_MS) % 2 ? 1 : -1;
          bursts.push({ name: 'foam', x: across + (side * (jetski.pivot[0] - bob.wake[0]) * 0.4) / LANE, d: d - 30, up: jetski.pivot[1] - bob.wake[1] - 6, at: now });
        }
        things.push({
          y,
          draw() {
            const corner = [x - jetski.pivot[0], y - jetski.pivot[1]] as const;
            const hull = (layer: 'jetski-rear' | 'jetski-front') => {
              const art = paint(layer, player.color, bob.rect);
              if (art) stamp(art, ...corner);
            };
            hull('jetski-rear');
            // Each rider is its player's own character on the kit's seat: seen from behind, turned to the screen once over the line.
            stamp(avatarCanvas(player.avatar as Avatar, action, pose), corner[0] + bob.seat[0] - 36 + Math.round(f.v * 4), corner[1] + bob.seat[1] - 60);
            hull('jetski-front');
            if (spin) effect('stun', now, x, y - 62);
          },
        });
        names.push({ text: player.name.length > 10 ? `${player.name.slice(0, 9)}…` : player.name, x: x * zoom, y: (y - 76) * zoom, fill: player.color });
      }
      for (const id of hits.keys()) {
        if (seen.has(id)) continue;
        hits.delete(id);
        puffed.delete(id);
      }

      // Foam lies on the water under everything that floats; the rest of the effects go over it all.
      bursts = bursts.filter((burst) => now - burst.at < 600);
      for (const burst of bursts) if (burst.name === 'foam') effect('foam', now - burst.at, toX(burst.x), toY(burst.d) - burst.up);
      things.sort((a, b) => a.y - b.y).forEach((thing) => thing.draw());
      for (const burst of bursts) if (burst.name !== 'foam') effect(burst.name, now - burst.at, toX(burst.x), toY(burst.d) - burst.up);

      // Names are lettering, not sprites: drawn at the screen's own sharpness, and stacked where two would run into each other.
      const px = Math.max(14, h * 0.032);
      measure.font = `${px}px Lilita, "Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif`;
      const placed: Array<{ x: number; y: number; half: number }> = [];
      for (const name of names.sort((a, b) => b.y - a.y || a.x - b.x)) {
        const half = measure.measureText(name.text).width / 2 + px * 0.3;
        const x = Math.min(w - half, Math.max(half, name.x));
        let y = name.y;
        while (placed.some((other) => Math.abs(other.x - x) < other.half + half && Math.abs(other.y - y) < px * 1.05)) y -= px * 1.05;
        placed.push({ x, y, half });
        stage.text(name.text, x, y, { size: px, fill: name.fill });
      }
    },
  };
}
