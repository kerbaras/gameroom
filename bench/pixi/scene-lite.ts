import { avatarCanvas } from '@tapup/engine/client/avatar';
import { CELL, clips, frameAt, type Action, type Avatar } from '@tapup/engine/avatar';
import type { Player } from '@tapup/shared/protocol';
import { buildCourse, CEILING, climbOf, isRock, RING_R, skyOf, STALL_SPEED, STEP_MS, STORM_R, stepPlane, type Mark, type Plane, type Sky, type SkyId } from '../../packages/games/paper-planes/logic';
import { sprite } from '../../packages/games/paper-planes/sprites';

export interface SceneView {
  startsAt: number;
  t: number;
  seed: number;
  sky?: SkyId;
  planes: Record<string, Plane>;
  over: boolean;
}

/** Where the lake's surface and the top of the sky sit on the screen, as shares of its height. */
const WATER = 0.87;
const SKY = 0.17;
/** Where the painted backdrop's near shore is, as a share of its height. */
const ART_SHORE = 0.945;
/** How far the backdrop slides for each metre flown, against the planes' one. */
const FAR = 0.12;
/** The leader is kept this far across the screen. */
const LEAD = 0.6;
/** A sprite-kit cell, and how long each frame of its effects shows. */
const KIT = 72;
const FX_FRAME_MS = 53;
const FX_FRAMES = 10;
/** A plane's drawn length and its pilot's cell, in metres: larger than life so they read from the sofa. */
const PLANE = 18;
const PILOT = 26;
/** How far apart the planes queue on the hilltop, and how long after the throw they take to close up. */
const QUEUE = 13;
const QUEUE_MS = 1_200;
/** Planes closer together than this, in metres, are drawn spread out: each this far back and up from the one before. */
const OVERLAP = 9;
const SPREAD = { back: 17, up: 5 };
/** How far a pilot's head stands above its plane, in metres. */
const HEAD = 14;
/**
 * Where the plane `wing` places back in a formation is drawn, in metres back and up from where it flies at `height`.
 * Under a rock roof it rises only as far as its pilot stays in the open: at the roof the formation is a level line.
 */
export function spreadOf(wing: number, height: number, sky: Sky): { back: number; up: number } {
  const room = isRock(sky) ? Math.max(0, sky.roof - HEAD - height) : Infinity;
  return { back: wing * SPREAD.back, up: Math.min(wing * SPREAD.up, room) };
}
const POP_MS = 900;
/** A plane sliding along the roof says so this often. */
const SCRAPE_EVERY_MS = 1_100;
/** How long the speed lines trail a plane out of a ring. */
const BOOST_MS = 650;
/**
 * The launch hill, in terrain tiles of `tile` metres: it ends `edge` metres out, in ledges that step down to the lake
 * under the line a diving plane takes. `drops` is how many tiles below the hilltop each column starts, from the lake
 * inland. Props are [row of `hilltop.png`, metres out, tiles below the hilltop].
 */
const HILL = {
  top: 54,
  edge: 27,
  tile: 9,
  drops: [3, 1],
  props: [
    [0, -118, 0], [1, -84, 0], [2, -70, 0], [0, -52, 0], [2, -33, 0], [1, -21, 0], [2, -6, 0], [2, 5, 0],
    [4, 13.5, 1], [1, 20, 3], [3, 24.5, 3], [5, 31, 6], [6, 38, 6],
  ] as const,
};
/** One terrain tile of `cliff.png`, and one cell of `hilltop.png` with the point that stands on the ground. */
const TILE = 32;
const PROP = { w: 80, h: 96, x: 40, y: 80 };
const INK = '#1b0d3c';
const GOLD = '#ffd23f';
const TAU = Math.PI * 2;

interface Fx {
  name: 'star' | 'splash';
  /** Metres. */
  x: number;
  y: number;
  at: number;
}
interface Pop {
  text: string;
  x: number;
  y: number;
  at: number;
}

/** A number in 0..1 that is always the same for the same `n`. */
const noise = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

/** Draws the glide from the side. Flies the planes on from the last view so they move every frame. */
export function createScene(canvas: HTMLCanvasElement, SCALE = 0.5) {
  const g = canvas.getContext('2d')!;
  const seenOf = new Map<string, { rings: number; storms: number; scrapes: number; scrapedAt: number; down: boolean; boostUntil: number }>();
  let fx: Fx[] = [];
  let pops: Pop[] = [];
  let course: Mark[] = [];
  let seed = -1;
  let camera = Number.NaN;

  function label(text: string, x: number, y: number, px: number, fill: string, align: CanvasTextAlign = 'center') {
    g.font = `${px}px Lilita, "Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = px * 0.36;
    g.strokeStyle = INK;
    g.strokeText(text, x, y);
    g.fillStyle = fill;
    g.fillText(text, x, y);
  }

  /** One cell of a sprite-kit strip, `side` wide, its middle at (x, y). */
  function cell(name: string, frame: number, x: number, y: number, side: number) {
    const art = sprite(name);
    if (!art) return;
    g.imageSmoothingEnabled = false;
    g.drawImage(art, KIT * (frame % (art.naturalWidth / KIT)), 0, KIT, KIT, Math.round(x - side / 2), Math.round(y - side / 2), side, side);
    g.imageSmoothingEnabled = true;
  }

  /** The painted dusk, scaled once to the backing store (both ways round), then blitted 1:1 every frame. */
  let dusk: { key: string; tiles: [HTMLCanvasElement, HTMLCanvasElement]; width: number; top: number } | undefined;
  function backdrop(w: number, h: number, slid: number) {
    g.fillStyle = '#5b3f93';
    g.fillRect(0, 0, w, h);
    const art = sprite('dusk');
    if (!art) return;
    const bw = canvas.width;
    const bh = canvas.height;
    if (dusk?.key !== `${bw}x${bh}`) {
      const scale = Math.max(bw / art.naturalWidth, (bh * WATER) / (art.naturalHeight * ART_SHORE));
      const width = Math.ceil(art.naturalWidth * scale);
      const height = Math.ceil(art.naturalHeight * scale);
      const tiles = [false, true].map((flip) => {
        const c = document.createElement('canvas');
        c.width = width;
        c.height = height;
        const cg = c.getContext('2d')!;
        if (flip) {
          cg.translate(width, 0);
          cg.scale(-1, 1);
        }
        cg.drawImage(art, 0, 0, width, height);
        return c;
      }) as [HTMLCanvasElement, HTMLCanvasElement];
      dusk = { key: `${bw}x${bh}`, tiles, width, top: Math.round(bh * WATER - art.naturalHeight * scale * ART_SHORE) };
    }
    const { tiles, width, top } = dusk;
    const s = Math.round(slid * SCALE);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = Math.floor(s / width); i * width - s < bw; i++) g.drawImage(tiles[((i % 2) + 2) % 2]!, i * width - s, top);
    g.restore();
  }

  /** A folded paper dart in the player's colour, nose to the right, its middle at the origin. */
  function dart(length: number, colour: string) {
    const l = length / 2;
    g.lineJoin = 'round';
    g.lineWidth = Math.max(2, length * 0.07);
    g.strokeStyle = INK;
    // The far wing, a shade darker.
    g.beginPath();
    g.moveTo(l, 0);
    g.lineTo(-l, -l * 0.42);
    g.lineTo(-l * 0.7, l * 0.02);
    g.closePath();
    g.fillStyle = colour;
    g.fill();
    g.fillStyle = 'rgb(27 13 60 / 0.28)';
    g.fill();
    g.stroke();
    // The keel under the fold.
    g.beginPath();
    g.moveTo(l, 0);
    g.lineTo(-l * 0.62, l * 0.04);
    g.lineTo(-l * 0.5, l * 0.36);
    g.closePath();
    g.fillStyle = '#ffffff';
    g.fill();
    g.stroke();
    // The near wing.
    g.beginPath();
    g.moveTo(l, 0);
    g.lineTo(-l * 0.62, l * 0.04);
    g.lineTo(-l * 1.05, -l * 0.16);
    g.closePath();
    g.fillStyle = colour;
    g.fill();
    g.stroke();
  }

  return {
    draw(view: SceneView, players: Player[], now: number) {
      const ratio = SCALE;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
      }
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      const sky = skyOf(view.sky);
      if (view.seed !== seed) {
        seed = view.seed;
        course = buildCourse(seed, sky);
        camera = Number.NaN;
        fx = [];
        pops = [];
        seenOf.clear();
      }

      // The server flies in steps; carry on from its last one up to this frame.
      const t = Math.max(0, now - view.startsAt);
      const ahead = view.over ? 0 : Math.max(0, Math.min(t - view.t, 1_000));
      const planes = Object.entries(view.planes).map(([id, p]): [string, Plane] => [id, { ...p }]);
      let flown = view.t;
      for (; flown + STEP_MS <= view.t + ahead; flown += STEP_MS) for (const [, p] of planes) stepPlane(p, course, flown, sky);
      const rest = (view.t + ahead - flown) / 1000;
      for (const [, p] of planes) if (p.downAt < 0 && t > 0) p.x += p.v * rest;

      /** Screen pixels per metre: the whole sky fits between the chips and the lake. */
      const m = (h * (WATER - SKY)) / CEILING;
      const shown = w / m;
      const up = planes.filter(([, p]) => p.downAt < 0).map(([, p]) => p.x);
      const lead = Math.max(...(up.length ? up : planes.map(([, p]) => p.x)), 0);
      // The hilltop stays in shot until the leader has flown out from it.
      const want = Math.max(-shown * 0.32, lead - shown * LEAD);
      camera = Number.isNaN(camera) || Math.abs(want - camera) > shown ? want : camera + (want - camera) * 0.12;
      const toX = (x: number) => (x - camera) * m;
      const toY = (y: number) => h * WATER - y * m;

      backdrop(w, h, (camera + shown) * m * FAR);

      // A storm front dims the dusk and rains across it, slanted the way the planes are flying.
      if (sky.rain) {
        g.fillStyle = 'rgb(38 28 84 / 0.42)';
        g.fillRect(0, 0, w, h * WATER);
        g.lineCap = 'round';
        g.lineWidth = Math.max(1, h * 0.003);
        for (let i = 0; i < 90; i++) {
          const fall = (now / (520 + noise(i * 4.7) * 260) + noise(i * 1.3)) % 1;
          const x = ((noise(i * 8.9) * 1.3 - fall * 0.22 - (camera * m * 0.9) / w) % 1.3 + 1.3) % 1.3 * w;
          const y = fall * h * WATER;
          g.strokeStyle = `rgb(205 214 255 / ${0.18 + noise(i * 2.1) * 0.22})`;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x - h * 0.012, y + h * 0.045);
          g.stroke();
        }
      }

      // Gulls drift along the far shore, slower than the planes pass them.
      for (let i = Math.floor((camera * 0.5) / 90) - 1; i < (camera * 0.5 + shown) / 90 + 1; i++) {
        if (noise(i + seed) < 0.45) continue;
        const x = (i * 90 + noise(i * 3.1) * 60 - camera * 0.5 + (now / 1000) * 3) * m;
        const y = toY(38 + noise(i * 7.7) * 55 + Math.sin(now / 900 + i) * 1.5);
        g.globalAlpha = 0.8;
        cell('gull', Math.floor(now / 65 + i * 3) % 8, x, y, 9 * m);
        g.globalAlpha = 1;
      }

      // Streaks of wind, quicker than anything else on screen.
      if (t > 0 && up.length) {
        g.lineCap = 'round';
        g.lineWidth = Math.max(1, h * 0.004);
        for (let i = Math.floor((camera * 1.6) / 46) - 1; i < (camera * 1.6 + shown) / 46 + 1; i++) {
          const x = (i * 46 + noise(i) * 30 - camera * 1.6) * m;
          const y = toY(6 + noise(i * 5.3) * (sky.roof - 6));
          g.strokeStyle = `rgb(255 255 255 / ${0.12 + noise(i * 9.1) * 0.2})`;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + (4 + noise(i * 2.9) * 7) * m, y);
          g.stroke();
        }
      }

      // A canyon's roof: the hill's own rock, hanging over the whole flight.
      const rock = isRock(sky) && sprite('cliff');
      if (rock) {
        const side = Math.round(HILL.tile * m);
        const under = Math.round(toY(sky.roof));
        g.imageSmoothingEnabled = false;
        for (let col = Math.floor(camera / HILL.tile) - 1; toX(col * HILL.tile) < w; col++) {
          for (let row = 0; under - row * side > 0; row++) {
            // The lowest row has no ground under it (see the hill's autotile mask below).
            const mask = row ? 15 : 11;
            const variant = Math.floor(noise(col * 5.3 + row * 9.7) * 4);
            g.drawImage(rock, mask * TILE, variant * TILE, TILE, TILE, Math.round(toX(col * HILL.tile)), under - (row + 1) * side, side + 1, side);
          }
        }
        g.imageSmoothingEnabled = true;
      }

      // The lake in front of the painted shore.
      const lake = g.createLinearGradient(0, h * WATER, 0, h);
      lake.addColorStop(0, '#8a52e6');
      lake.addColorStop(1, '#4a2a9c');
      g.fillStyle = lake;
      g.fillRect(0, h * WATER, w, h * (1 - WATER) + 1);
      g.fillStyle = INK;
      g.fillRect(0, h * WATER - h * 0.003, w, h * 0.006);
      for (let i = Math.floor(camera / 11) - 1; i < (camera + shown) / 11 + 1; i++) {
        const row = Math.floor(noise(i * 4.3) * 4);
        const x = toX(i * 11 + noise(i) * 8) + Math.sin(now / 700 + i) * m;
        g.fillStyle = noise(i * 1.7) < 0.3 ? '#ff9ad5' : '#c9a6ff';
        g.fillRect(Math.round(x), Math.round(h * (WATER + 0.02 + row * 0.027)), Math.round((3 + noise(i * 6.1) * 5) * m), Math.max(2, Math.round(h * 0.006)));
      }

      // The hill everyone is thrown from: the kit's meadow, laid tile by tile down into the lake.
      const cliff = sprite('cliff');
      const side = Math.round(HILL.tile * m);
      const edge = Math.round(toX(HILL.edge));
      const brow = Math.round(toY(HILL.top));
      if (cliff && edge > 0) {
        g.imageSmoothingEnabled = false;
        const dropOf = (col: number) => HILL.drops[col] ?? 0;
        for (let col = 0; edge - col * side > 0; col++) {
          for (let row = dropOf(col); brow + row * side < h; row++) {
            // The kit's autotile mask: which sides have more ground (north 1, east 2, south 4, west 8).
            const mask = (row > dropOf(col) ? 1 : 0) + (col && row >= dropOf(col - 1) ? 2 : 0) + 4 + 8;
            const variant = Math.floor(noise(col * 5.3 + row * 9.7) * 4);
            g.drawImage(cliff, mask * TILE, variant * TILE, TILE, TILE, edge - (col + 1) * side, brow + row * side, side, side);
          }
        }
        const props = sprite('hilltop');
        if (props) {
          const scale = side / TILE;
          for (const [row, x, drop] of HILL.props) {
            const frame = Math.floor(now / 130 + x) % 8;
            g.drawImage(props, frame * PROP.w, row * PROP.h, PROP.w, PROP.h, Math.round(toX(x) - PROP.x * scale), brow + drop * side - Math.round(PROP.y * scale), PROP.w * scale, PROP.h * scale);
          }
        }
        g.imageSmoothingEnabled = true;
      }

      // A flag in the lake every hundred metres.
      for (let d = Math.max(100, Math.ceil(camera / 100) * 100); d < camera + shown + 10; d += 100) {
        cell('flag', Math.floor(now / 110 + d) % 8, toX(d) + 2.2 * m, toY(4.2), 14 * m);
        label(`${d} m`, toX(d), h * (WATER + 0.075), h * 0.034, '#ffffff');
      }

      const inShot = course.filter((mark) => toX(mark.x) > -20 * m && toX(mark.x) < w + 20 * m);
      /** Half of a ring: the far rim goes behind the planes and the near rim in front, so they fly through it. */
      const rim = (mark: Mark, near: boolean) => {
        const pulse = 1 + Math.sin(now / 260 + mark.x) * 0.03;
        for (const [colour, width] of [
          [INK, 2.6],
          [GOLD, 1.5],
          ['#fff6c2', 0.45],
        ] as const) {
          g.beginPath();
          g.ellipse(toX(mark.x), toY(mark.y), 2.6 * m * pulse, RING_R * m * pulse, 0, near ? -Math.PI / 2 : Math.PI / 2, near ? Math.PI / 2 : (3 * Math.PI) / 2);
          g.lineCap = 'butt';
          g.lineWidth = width * m;
          g.strokeStyle = colour;
          g.stroke();
        }
      };
      for (const mark of inShot) if (!mark.storm) rim(mark, false);
      for (const mark of inShot) {
        if (!mark.storm) continue;
        // The kit's cloud is 17 pixels across in its cell.
        cell('storm', Math.floor(now / 120 + mark.x) % 8, toX(mark.x), toY(mark.y) - 0.5 * m, (STORM_R * 2 * m * KIT) / 17);
      }

      const pinned: Array<{ text: string; color: string; y: number }> = [];
      /** Heights of the planes drawn where the markers go. */
      const beside: number[] = [];
      const drawn: Array<{ x: number; y: number }> = [];
      const live = new Set<string>();
      for (const [seat, [id, p]] of planes.entries()) {
        const player = players.find((q) => q.id === id);
        if (!player) continue;
        live.add(id);
        const down = p.downAt >= 0;
        // Everyone is thrown from the same spot, so the flights compare; they only stand in a line to be seen before it.
        let x = toX(p.x - seat * QUEUE * Math.max(0, 1 - t / QUEUE_MS));
        let y = toY(p.y) + (down ? Math.sin(now / 420 + p.x) * 0.5 * m : 0);
        const was = seenOf.get(id);
        const scrapes = p.scrapes ?? 0;
        let scrapedAt = was?.scrapedAt ?? 0;
        if (was) {
          if (p.rings > was.rings) {
            fx.push({ name: 'star', x: p.x, y: p.y, at: now });
            pops.push({ text: 'Whoosh!', x: p.x, y: p.y + 26, at: now });
          }
          if (p.storms > was.storms) pops.push({ text: 'Zap!', x: p.x, y: p.y + 26, at: now });
          if (scrapes > was.scrapes && now - was.scrapedAt > SCRAPE_EVERY_MS) {
            scrapedAt = now;
            pops.push({ text: 'Scrape!', x: p.x, y: p.y - 12, at: now });
          }
          if (down && !was.down) {
            fx.push({ name: 'splash', x: p.x, y: 3, at: now });
          }
        }
        seenOf.set(id, { rings: p.rings, storms: p.storms, scrapes, scrapedAt, down, boostUntil: was && p.rings > was.rings ? now + BOOST_MS : (was?.boostUntil ?? 0) });

        // Planes on the very same path fly in formation, each a little back and up, so nobody hides behind anybody.
        const wing = t < QUEUE_MS ? 0 : drawn.filter((d) => Math.abs(d.x - x) < OVERLAP * m && Math.abs(d.y - y) < OVERLAP * m).length;
        drawn.push({ x, y });
        const spread = spreadOf(wing, p.y, sky);
        x -= spread.back * m;
        if (!down) y -= spread.up * m;
        if (x < (down ? 14 : 5) * m) {
          pinned.push({ text: down ? `${player.name} ${Math.round(p.x)} m` : player.name, color: player.color, y: Math.min(y, h * (WATER - 0.03)) });
          continue;
        }
        if (x < h * 0.32) beside.push(y);
        const stalling = !down && t > 0 && p.v < STALL_SPEED;
        // The nose follows the path through the air; a stalling plane shudders, one in the lake lies flat.
        const tip = down || t === 0 ? 0 : -Math.atan2(climbOf(p), p.v) + (stalling ? Math.sin(now / 45) * 0.09 : 0);
        g.save();
        g.translate(x, y);
        g.rotate(tip);
        if (!down && now < (seenOf.get(id)?.boostUntil ?? 0)) cell('boost', Math.floor(now / FX_FRAME_MS) % FX_FRAMES, -PLANE * m, 0, 19 * m);
        dart(PLANE * m, player.color);
        // Each pilot is its player's own character, riding the fold.
        const action: Action = down ? (view.over && lead <= p.x ? 'win' : 'swim') : stalling ? 'fall' : 'glide';
        const side = PILOT * m;
        g.imageSmoothingEnabled = false;
        g.drawImage(avatarCanvas(player.avatar as Avatar, action, frameAt(clips[action], now)), -side / 2 - 1.8 * m, -side * (60 / CELL) + 0.8 * m, side, side);
        g.imageSmoothingEnabled = true;
        g.restore();
        label(player.name, x, y - 19 * m, h * 0.036, player.color);
        if (down) label(`${Math.round(p.x)} m`, x, y - 24.5 * m, h * 0.032, '#ffffff');
      }
      for (const id of seenOf.keys()) if (!live.has(id)) seenOf.delete(id);

      for (const mark of inShot) if (!mark.storm) rim(mark, true);

      fx = fx.filter((f) => now - f.at < FX_FRAME_MS * FX_FRAMES);
      for (const f of fx) {
        cell(f.name, Math.floor((now - f.at) / FX_FRAME_MS), toX(f.x), toY(f.y), (f.name === 'splash' ? 34 : 26) * m);
      }
      pops = pops.filter((pop) => now - pop.at < POP_MS);
      for (const pop of pops) {
        const age = (now - pop.at) / POP_MS;
        g.globalAlpha = 1 - age * age;
        label(pop.text, toX(pop.x), toY(pop.y) - age * h * 0.05, h * 0.05, '#ffffff');
        g.globalAlpha = 1;
      }

      // Whoever the leader has flown out of shot keeps a marker on the left edge, at their height.
      // Markers stack clear of each other and of a plane still in shot beside the edge: upward, or downward once
      // the stack would run off the top of the picture.
      const taken: Array<[top: number, bottom: number]> = beside.map((y) => [y - 28 * m, y + 6 * m]);
      const gap = h * 0.0225;
      const free = (from: number, up: boolean) => {
        let y = from;
        for (let hit; (hit = taken.find(([top, bottom]) => y > top - gap && y < bottom + gap)); ) {
          y = up ? hit[0] - gap : hit[1] + gap;
        }
        return y;
      };
      for (const pin of pinned) {
        const above = free(pin.y, true);
        pin.y = above > h * 0.14 ? above : free(pin.y, false);
        taken.push([pin.y - gap, pin.y + gap]);
      }
      for (const { text, color, y } of pinned) {
        g.beginPath();
        g.moveTo(h * 0.012, y);
        g.lineTo(h * 0.04, y - h * 0.022);
        g.lineTo(h * 0.04, y + h * 0.022);
        g.closePath();
        g.fillStyle = color;
        g.fill();
        g.lineJoin = 'round';
        g.lineWidth = h * 0.006;
        g.strokeStyle = INK;
        g.stroke();
        label(text, h * 0.052, y, h * 0.03, color, 'left');
      }
    },
  };
}
