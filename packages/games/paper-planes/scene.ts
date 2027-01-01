import { avatarCanvas } from '@tapup/engine/client/avatar';
import type { Put, Stage, Texture } from '@tapup/engine/client/stage';
import { CELL, clips, frameAt, type Action, type Avatar } from '@tapup/engine/avatar';
import type { Player } from '@tapup/shared/protocol';
import { buildCourse, CEILING, climbOf, isRock, RING_R, skyOf, STALL_SPEED, STEP_MS, STORM_R, stepPlane, type Mark, type Plane, type Sky, type SkyId } from './logic';
import { sprite } from './sprites';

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
/** How far apart the planes queue on the hilltop, and how long after the throw they take to fall into formation. */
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
/** The stage's own lettering, to measure a name in. */
const FONT = 'Lilita, "Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif';
const GOLD = '#ffd23f';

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
/** Draws the glide from the side. Flies the planes on from the last view so they move every frame. */
/** A name tag over a plane: centred on `x`, `half` wide each side, and `height` tall upwards from `y`. */
export interface Tag {
  x: number;
  y: number;
  half: number;
  height: number;
}

/**
 * Where each tag is drawn so that none runs into another: the lowest keep their place and the rest are stacked over them.
 * A stack that would pass `ceiling`, the top of what the TV shows, goes on downwards instead, so every name stays on screen.
 */
export function stackTags(tags: Tag[], ceiling = -Infinity): number[] {
  // Each placed tag keeps both its edges, so one set against another shares that edge exactly and never counts as over it.
  const placed: Array<{ x: number; half: number; y: number; top: number }> = [];
  const ys = tags.map((tag) => tag.y);
  const order = tags.map((_, i) => i).sort((a, b) => tags[b]!.y - tags[a]!.y || tags[a]!.x - tags[b]!.x);
  for (const i of order) {
    const tag = tags[i]!;
    const hit = (y: number, top: number) => placed.find((other) => Math.abs(other.x - tag.x) < other.half + tag.half && y > other.top && top < other.y);
    const start = Math.max(tag.y, ceiling + tag.height);
    let [y, top] = [start, start - tag.height];
    for (let other; (other = hit(y, top)); ) [y, top] = [other.top, other.top - tag.height];
    if (top < ceiling) {
      [y, top] = [start, start - tag.height];
      for (let other; (other = hit(y, top)); ) [y, top] = [other.y + tag.height, other.y];
    }
    placed.push({ x: tag.x, half: tag.half, y, top });
    ys[i] = y;
  }
  return ys;
}

export function createScene(stage: Stage) {
  const seenOf = new Map<string, { rings: number; storms: number; scrapes: number; scrapedAt: number; down: boolean; boostUntil: number }>();
  let fx: Fx[] = [];
  let pops: Pop[] = [];
  let course: Mark[] = [];
  let seed = -1;
  let camera = Number.NaN;
  const measure = document.createElement('canvas').getContext('2d')!;

  const label = (text: string, x: number, y: number, size: number, fill: string, align?: 'center' | 'left', alpha?: number) =>
    stage.text(text, x, y, { size, fill, align, alpha });

  /** One cell of a sprite-kit strip, `side` wide, its middle at (x, y) or, with `how`, wherever `how` puts its corner. */
  function cell(name: string, frame: number, x: number, y: number, side: number, how?: Put) {
    const art = sprite(name);
    if (!art) return;
    const texture = stage.part(art, KIT * (frame % (art.naturalWidth / KIT)), 0, KIT, KIT);
    if (how?.rotate === undefined) stage.put(texture, Math.round(x - side / 2), Math.round(y - side / 2), side, side, how);
    else stage.put(texture, x, y, side, side, how);
  }

  /** The painted dusk, tiled mirror to mirror so it can slide by for ever. */
  function backdrop(w: number, h: number, slid: number) {
    const art = sprite('dusk');
    if (!art) return;
    const scale = Math.max(w / art.naturalWidth, (h * WATER) / (art.naturalHeight * ART_SHORE));
    const width = Math.ceil(art.naturalWidth * scale);
    const height = art.naturalHeight * scale;
    const top = h * WATER - height * ART_SHORE;
    const first = Math.floor(slid / width);
    for (let i = first; (i - first) * width - (slid - first * width) < w; i++) {
      const x = Math.round(i * width - slid);
      if (i % 2) stage.put(stage.image(art), x + width, top, -(width + 1), height);
      else stage.put(stage.image(art), x, top, width + 1, height);
    }
  }

  /** A folded paper dart in the player's colour, nose to the right, its middle in the middle of the texture. */
  function dart(length: number, colour: string): Texture {
    const size = length * 1.4;
    return stage.baked(`dart:${colour}:${length}`, size, size, (g) => {
      const l = length / 2;
      g.translate(size / 2, size / 2);
      g.lineJoin = 'round';
      g.lineWidth = Math.max(2, length * 0.07);
      g.strokeStyle = INK;
      const fold = (corners: [number, number][], ...fills: string[]) => {
        g.beginPath();
        for (const [x, y] of corners) g.lineTo(x, y);
        g.closePath();
        for (const fill of fills) {
          g.fillStyle = fill;
          g.fill();
        }
        g.stroke();
      };
      // The far wing, a shade darker; the keel under the fold; the near wing.
      fold([[l, 0], [-l, -l * 0.42], [-l * 0.7, l * 0.02]], colour, 'rgb(27 13 60 / 0.28)');
      fold([[l, 0], [-l * 0.62, l * 0.04], [-l * 0.5, l * 0.36]], '#ffffff');
      fold([[l, 0], [-l * 0.62, l * 0.04], [-l * 1.05, -l * 0.16]], colour);
    });
  }

  /** Half of a ring at `m` pixels a metre: the far rim is the texture's right edge, the near rim its left. */
  function rim(m: number, near: boolean): Texture {
    const across = 2.6 * m;
    const tall = RING_R * m;
    const pad = 1.5 * m;
    return stage.baked(`rim:${m}:${near}`, across + pad, (tall + pad) * 2, (g) => {
      for (const [colour, width] of [
        [INK, 2.6],
        [GOLD, 1.5],
        ['#fff6c2', 0.45],
      ] as const) {
        g.beginPath();
        g.ellipse(near ? 0 : across + pad, tall + pad, across, tall, 0, near ? -Math.PI / 2 : Math.PI / 2, near ? Math.PI / 2 : (3 * Math.PI) / 2);
        g.lineCap = 'butt';
        g.lineWidth = width * m;
        g.strokeStyle = colour;
        g.stroke();
      }
    });
  }

  /** The marker of a plane flown out of shot, pointing off the left edge: `h` is the screen's height. */
  function pin(h: number, colour: string): Texture {
    const tall = h * 0.056;
    return stage.baked(`pin:${colour}:${h}`, h * 0.052, tall, (g) => {
      g.beginPath();
      g.moveTo(h * 0.012, tall / 2);
      g.lineTo(h * 0.04, tall / 2 - h * 0.022);
      g.lineTo(h * 0.04, tall / 2 + h * 0.022);
      g.closePath();
      g.fillStyle = colour;
      g.fill();
      g.lineJoin = 'round';
      g.lineWidth = h * 0.006;
      g.strokeStyle = INK;
      g.stroke();
    });
  }

  const lake = () =>
    stage.baked('lake', 1, 64, (g) => {
      const water = g.createLinearGradient(0, 0, 0, 64);
      water.addColorStop(0, '#8a52e6');
      water.addColorStop(1, '#4a2a9c');
      g.fillStyle = water;
      g.fillRect(0, 0, 1, 64);
    });

  return {
    draw(view: SceneView, players: Player[], now: number) {
      const w = stage.width;
      const h = stage.height;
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
        stage.fill(0x261c54, 0, 0, w, h * WATER, { alpha: 0.42 });
        const width = Math.max(1, h * 0.003);
        for (let i = 0; i < 90; i++) {
          const fall = (now / (520 + noise(i * 4.7) * 260) + noise(i * 1.3)) % 1;
          const x = ((noise(i * 8.9) * 1.3 - fall * 0.22 - (camera * m * 0.9) / w) % 1.3 + 1.3) % 1.3 * w;
          const y = fall * h * WATER;
          stage.line(0xcdd6ff, x, y, x - h * 0.012, y + h * 0.045, width, 0.18 + noise(i * 2.1) * 0.22);
        }
      }

      // Gulls drift along the far shore, slower than the planes pass them.
      for (let i = Math.floor((camera * 0.5) / 90) - 1; i < (camera * 0.5 + shown) / 90 + 1; i++) {
        if (noise(i + seed) < 0.45) continue;
        const x = (i * 90 + noise(i * 3.1) * 60 - camera * 0.5 + (now / 1000) * 3) * m;
        const y = toY(38 + noise(i * 7.7) * 55 + Math.sin(now / 900 + i) * 1.5);
        cell('gull', Math.floor(now / 65 + i * 3) % 8, x, y, 9 * m, { alpha: 0.8 });
      }

      // Streaks of wind, quicker than anything else on screen.
      if (t > 0 && up.length) {
        const width = Math.max(1, h * 0.004);
        for (let i = Math.floor((camera * 1.6) / 46) - 1; i < (camera * 1.6 + shown) / 46 + 1; i++) {
          const x = (i * 46 + noise(i) * 30 - camera * 1.6) * m;
          const y = toY(6 + noise(i * 5.3) * (sky.roof - 6));
          stage.line(0xffffff, x, y, x + (4 + noise(i * 2.9) * 7) * m, y, width, 0.12 + noise(i * 9.1) * 0.2);
        }
      }

      // A canyon's roof: the hill's own rock, hanging over the whole flight.
      const cliff = sprite('cliff');
      const side = Math.round(HILL.tile * m);
      if (cliff && isRock(sky)) {
        const under = Math.round(toY(sky.roof));
        for (let col = Math.floor(camera / HILL.tile) - 1; toX(col * HILL.tile) < w; col++) {
          for (let row = 0; under - row * side > 0; row++) {
            // The lowest row has no ground under it (see the hill's autotile mask below).
            const mask = row ? 15 : 11;
            const variant = Math.floor(noise(col * 5.3 + row * 9.7) * 4);
            stage.put(stage.part(cliff, mask * TILE, variant * TILE, TILE, TILE), Math.round(toX(col * HILL.tile)), under - (row + 1) * side, side + 1, side);
          }
        }
      }

      // The lake in front of the painted shore.
      stage.put(lake(), 0, h * WATER, w, h * (1 - WATER) + 1);
      stage.fill(0x1b0d3c, 0, h * WATER - h * 0.003, w, h * 0.006);
      for (let i = Math.floor(camera / 11) - 1; i < (camera + shown) / 11 + 1; i++) {
        const row = Math.floor(noise(i * 4.3) * 4);
        const x = toX(i * 11 + noise(i) * 8) + Math.sin(now / 700 + i) * m;
        stage.fill(noise(i * 1.7) < 0.3 ? 0xff9ad5 : 0xc9a6ff, Math.round(x), Math.round(h * (WATER + 0.02 + row * 0.027)), Math.round((3 + noise(i * 6.1) * 5) * m), Math.max(2, Math.round(h * 0.006)));
      }

      // The hill everyone is thrown from: the kit's meadow, laid tile by tile down into the lake.
      const edge = Math.round(toX(HILL.edge));
      const brow = Math.round(toY(HILL.top));
      if (cliff && edge > 0) {
        const dropOf = (col: number) => HILL.drops[col] ?? 0;
        for (let col = 0; edge - col * side > 0; col++) {
          for (let row = dropOf(col); brow + row * side < h; row++) {
            // The kit's autotile mask: which sides have more ground (north 1, east 2, south 4, west 8).
            const mask = (row > dropOf(col) ? 1 : 0) + (col && row >= dropOf(col - 1) ? 2 : 0) + 4 + 8;
            const variant = Math.floor(noise(col * 5.3 + row * 9.7) * 4);
            stage.put(stage.part(cliff, mask * TILE, variant * TILE, TILE, TILE), edge - (col + 1) * side, brow + row * side, side, side);
          }
        }
        const props = sprite('hilltop');
        if (props) {
          const scale = side / TILE;
          for (const [row, x, drop] of HILL.props) {
            const frame = Math.floor(now / 130 + x) % 8;
            stage.put(stage.part(props, frame * PROP.w, row * PROP.h, PROP.w, PROP.h), Math.round(toX(x) - PROP.x * scale), brow + drop * side - Math.round(PROP.y * scale), PROP.w * scale, PROP.h * scale);
          }
        }
      }

      // A flag in the lake every hundred metres.
      for (let d = Math.max(100, Math.ceil(camera / 100) * 100); d < camera + shown + 10; d += 100) {
        cell('flag', Math.floor(now / 110 + d) % 8, toX(d) + 2.2 * m, toY(4.2), 14 * m);
        label(`${d} m`, toX(d), h * (WATER + 0.075), h * 0.034, '#ffffff');
      }

      const inShot = course.filter((mark) => toX(mark.x) > -20 * m && toX(mark.x) < w + 20 * m);
      /** Half of a ring: the far rim goes behind the planes and the near rim in front, so they fly through it. */
      const ring = (mark: Mark, near: boolean) => {
        const pulse = 1 + Math.sin(now / 260 + mark.x) * 0.03;
        const half = rim(m, near);
        const across = half.width * pulse;
        const tall = half.height * pulse;
        stage.put(half, near ? toX(mark.x) : toX(mark.x) - across, toY(mark.y) - tall / 2, across, tall);
      };
      for (const mark of inShot) if (!mark.storm) ring(mark, false);
      for (const mark of inShot) {
        if (!mark.storm) continue;
        // The kit's cloud is 17 pixels across in its cell.
        cell('storm', Math.floor(now / 120 + mark.x) % 8, toX(mark.x), toY(mark.y) - 0.5 * m, (STORM_R * 2 * m * KIT) / 17);
      }

      const pinned: Array<{ text: string; color: string; y: number }> = [];
      /** Heights of the planes drawn where the markers go. */
      const beside: number[] = [];
      const drawn: Array<{ x: number; y: number }> = [];
      const tags: Array<{ name: string; metres?: string; fill: string; x: number; y: number }> = [];
      // Everyone is thrown from the same spot, so the flights compare; they only stand in a line to be seen before it.
      const queued = Math.max(0, 1 - t / QUEUE_MS);
      const live = new Set<string>();
      for (const [seat, [id, p]] of planes.entries()) {
        const player = players.find((q) => q.id === id);
        if (!player) continue;
        live.add(id);
        const down = p.downAt >= 0;
        let x = toX(p.x);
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
        // The line on the hilltop opens into that formation as it is thrown, so the planes never close up on each other.
        const wing = drawn.filter((d) => Math.abs(d.x - x) < OVERLAP * m && Math.abs(d.y - y) < OVERLAP * m).length;
        drawn.push({ x, y });
        const spread = spreadOf(wing, p.y, sky);
        x -= (seat * QUEUE * queued + spread.back * (1 - queued)) * m;
        if (!down) y -= spread.up * (1 - queued) * m;
        if (x < (down ? 14 : 5) * m) {
          pinned.push({ text: down ? `${player.name} ${Math.round(p.x)} m` : player.name, color: player.color, y: Math.min(y, h * (WATER - 0.03)) });
          continue;
        }
        if (x < h * 0.32) beside.push(y);
        const stalling = !down && t > 0 && p.v < STALL_SPEED;
        // The nose follows the path through the air; a stalling plane shudders, one in the lake lies flat.
        const rotate = down || t === 0 ? 0 : -Math.atan2(climbOf(p), p.v) + (stalling ? Math.sin(now / 45) * 0.09 : 0);
        if (!down && now < (seenOf.get(id)?.boostUntil ?? 0)) {
          const trail = 19 * m;
          cell('boost', Math.floor(now / FX_FRAME_MS) % FX_FRAMES, x, y, trail, { rotate, ox: -PLANE * m - trail / 2, oy: -trail / 2 });
        }
        const fold = dart(PLANE * m, player.color);
        stage.put(fold, x, y, fold.width, fold.height, { rotate, ox: -fold.width / 2, oy: -fold.height / 2 });
        // Each pilot is its player's own character, riding the fold.
        const action: Action = down ? (view.over && Math.round(lead) <= Math.round(p.x) ? 'win' : 'swim') : stalling ? 'fall' : 'glide';
        const pilot = PILOT * m;
        stage.put(stage.image(avatarCanvas(player.avatar as Avatar, action, frameAt(clips[action], now)), true), x, y, pilot, pilot, {
          rotate,
          ox: -pilot / 2 - 1.8 * m,
          oy: -pilot * (60 / CELL) + 0.8 * m,
        });
        tags.push({ name: player.name, metres: down ? `${Math.round(p.x)} m` : undefined, fill: player.color, x, y: y - 19 * m });
      }
      for (const id of seenOf.keys()) if (!live.has(id)) seenOf.delete(id);

      // The distance flown goes over the name of a plane that is down.
      const line = 5.5 * m;
      measure.font = `${h * 0.036}px ${FONT}`;
      const boxes = tags.map((tag) => ({
        x: tag.x,
        y: tag.y,
        half: Math.max(measure.measureText(tag.name).width, measure.measureText(tag.metres ?? '').width) / 2 + line * 0.3,
        height: (tag.metres ? 2 : 1) * line,
      }));
      for (const [i, y] of stackTags(boxes, h * 0.08).entries()) {
        const tag = tags[i]!;
        label(tag.name, tag.x, y, h * 0.036, tag.fill);
        if (tag.metres) label(tag.metres, tag.x, y - line, h * 0.032, '#ffffff');
      }

      for (const mark of inShot) if (!mark.storm) ring(mark, true);

      fx = fx.filter((f) => now - f.at < FX_FRAME_MS * FX_FRAMES);
      for (const f of fx) {
        cell(f.name, Math.floor((now - f.at) / FX_FRAME_MS), toX(f.x), toY(f.y), (f.name === 'splash' ? 34 : 26) * m);
      }
      pops = pops.filter((pop) => now - pop.at < POP_MS);
      for (const pop of pops) {
        const age = (now - pop.at) / POP_MS;
        label(pop.text, toX(pop.x), toY(pop.y) - age * h * 0.05, h * 0.05, '#ffffff', 'center', 1 - age * age);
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
        const marker = pin(h, color);
        stage.put(marker, 0, y - marker.height / 2, marker.width, marker.height);
        label(text, h * 0.052, y, h * 0.03, color, 'left');
      }
    },
  };
}
