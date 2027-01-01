// Throwaway prototype: the Paper Planes TV scene drawn with PixiJS (WebGL) instead of Canvas 2D.
// Same picture and the same per-frame logic as packages/games/paper-planes/scene.ts; only the painting differs.
import { Application, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { avatarCanvas } from '@tapup/engine/client/avatar';
import { CELL, clips, frameAt, type Action, type Avatar } from '@tapup/engine/avatar';
import type { Player } from '@tapup/shared/protocol';
import { buildCourse, CEILING, climbOf, isRock, RING_R, skyOf, STALL_SPEED, STEP_MS, STORM_R, stepPlane, type Mark, type Plane } from '../../packages/games/paper-planes/logic';
import { sprite } from '../../packages/games/paper-planes/sprites';
import { spreadOf, type SceneView } from '../../packages/games/paper-planes/scene';

const WATER = 0.87;
const SKY = 0.17;
const ART_SHORE = 0.945;
const FAR = 0.12;
const LEAD = 0.6;
const KIT = 72;
const FX_FRAME_MS = 53;
const FX_FRAMES = 10;
const PLANE = 18;
const PILOT = 26;
const QUEUE = 13;
const QUEUE_MS = 1_200;
const OVERLAP = 9;
const POP_MS = 900;
const SCRAPE_EVERY_MS = 1_100;
const BOOST_MS = 650;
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
const TILE = 32;
const PROP = { w: 80, h: 96, x: 40, y: 80 };
const INK = '#1b0d3c';
const GOLD = '#ffd23f';

interface Fx { name: 'star' | 'splash'; x: number; y: number; at: number }
interface Pop { text: string; x: number; y: number; at: number }
interface Put { tint?: number; alpha?: number; rot?: number; ox?: number; oy?: number }

const noise = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

export async function createScene(canvas: HTMLCanvasElement, resolution = 1) {
  const app = new Application();
  await app.init({
    canvas,
    width: canvas.clientWidth,
    height: canvas.clientHeight,
    resolution,
    autoDensity: false,
    antialias: false,
    autoStart: false,
    background: '#5b3f93',
    preference: 'webgl',
    powerPreference: 'high-performance',
  });
  const layer = new Container();
  app.stage.addChild(layer);

  // An immediate-mode painter over a pool of sprites: the scene "draws" in order each frame, as the canvas code does.
  const pool: Sprite[] = [];
  let used = 0;
  function put(texture: Texture, x: number, y: number, w: number, h: number, o: Put = {}) {
    let s = pool[used];
    if (!s) {
      s = new Sprite();
      pool.push(s);
      layer.addChild(s);
    }
    used++;
    s.texture = texture;
    s.visible = true;
    const sx = w / texture.width;
    const sy = h / texture.height;
    s.position.set(x, y);
    s.scale.set(sx, sy);
    s.rotation = o.rot ?? 0;
    s.pivot.set(-(o.ox ?? 0) / sx, -(o.oy ?? 0) / sy);
    s.tint = o.tint ?? 0xffffff;
    s.alpha = o.alpha ?? 1;
  }

  const textures = new Map<string, Texture>();
  /** A texture painted once with Canvas 2D and kept. */
  function baked(key: string, w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): Texture {
    let t = textures.get(key);
    if (!t) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.ceil(w));
      c.height = Math.max(1, Math.ceil(h));
      paint(c.getContext('2d')!);
      t = Texture.from(c);
      textures.set(key, t);
    }
    return t;
  }
  /** Part of a loaded image, with hard pixels. */
  function part(name: string, x: number, y: number, w: number, h: number): Texture | undefined {
    const key = `${name}:${x},${y},${w},${h}`;
    let t = textures.get(key);
    if (!t) {
      const art = sprite(name);
      if (!art) return;
      const whole = Texture.from(art);
      whole.source.scaleMode = 'nearest';
      t = new Texture({ source: whole.source, frame: new Rectangle(x, y, w, h) });
      textures.set(key, t);
    }
    return t;
  }
  const avatars = new WeakMap<HTMLCanvasElement, Texture>();
  function avatarTexture(c: HTMLCanvasElement): Texture {
    let t = avatars.get(c);
    if (!t) {
      t = Texture.from(c);
      t.source.scaleMode = 'nearest';
      avatars.set(c, t);
    }
    return t;
  }

  function cell(name: string, frame: number, x: number, y: number, side: number, o?: Put) {
    const art = sprite(name);
    if (!art) return;
    const t = part(name, KIT * (frame % (art.naturalWidth / KIT)), 0, KIT, KIT);
    if (!t) return;
    if (o?.rot !== undefined) put(t, x, y, side, side, o);
    else put(t, Math.round(x - side / 2), Math.round(y - side / 2), side, side, o);
  }

  function label(text: string, x: number, y: number, px: number, fill: string, align: 'center' | 'left' = 'center', alpha = 1) {
    const pad = px * 0.4;
    const font = `${px}px Lilita, "Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif`;
    const key = `text:${text}|${px}|${fill}`;
    let t = textures.get(key);
    if (!t) {
      const probe = document.createElement('canvas').getContext('2d')!;
      probe.font = font;
      const tw = probe.measureText(text).width + pad * 2;
      t = baked(key, tw, px * 1.6, (g) => {
        g.font = font;
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        g.lineWidth = px * 0.36;
        g.strokeStyle = INK;
        g.strokeText(text, pad, px * 0.8);
        g.fillStyle = fill;
        g.fillText(text, pad, px * 0.8);
      });
    }
    put(t, Math.round(align === 'center' ? x - t.width / 2 : x - pad), Math.round(y - t.height / 2), t.width, t.height, { alpha });
  }

  /** A folded paper dart, baked once per colour. Its middle is the texture's middle. */
  function dartTexture(length: number, colour: string): Texture {
    const size = length * 1.4;
    return baked(`dart:${colour}:${length}`, size, size, (g) => {
      const l = length / 2;
      g.translate(size / 2, size / 2);
      g.lineJoin = 'round';
      g.lineWidth = Math.max(2, length * 0.07);
      g.strokeStyle = INK;
      const tri = (a: number[], fills: string[]) => {
        g.beginPath();
        g.moveTo(a[0]!, a[1]!);
        g.lineTo(a[2]!, a[3]!);
        g.lineTo(a[4]!, a[5]!);
        g.closePath();
        for (const f of fills) {
          g.fillStyle = f;
          g.fill();
        }
        g.stroke();
      };
      tri([l, 0, -l, -l * 0.42, -l * 0.7, l * 0.02], [colour, 'rgb(27 13 60 / 0.28)']);
      tri([l, 0, -l * 0.62, l * 0.04, -l * 0.5, l * 0.36], ['#ffffff']);
      tri([l, 0, -l * 0.62, l * 0.04, -l * 1.05, -l * 0.16], [colour]);
    });
  }

  /** Half of a ring, baked once: the far rim (left half) or the near rim (right half). */
  function rimTexture(m: number, near: boolean): Texture {
    const rw = 2.6 * m;
    const rh = RING_R * m;
    const pad = 1.5 * m;
    return baked(`rim:${m}:${near}`, rw + pad, (rh + pad) * 2, (g) => {
      for (const [colour, width] of [[INK, 2.6], [GOLD, 1.5], ['#fff6c2', 0.45]] as const) {
        g.beginPath();
        g.ellipse(near ? 0 : rw + pad, rh + pad, rw, rh, 0, near ? -Math.PI / 2 : Math.PI / 2, near ? Math.PI / 2 : (3 * Math.PI) / 2);
        g.lineCap = 'butt';
        g.lineWidth = width * m;
        g.strokeStyle = colour;
        g.stroke();
      }
    });
  }

  const seenOf = new Map<string, { rings: number; storms: number; scrapes: number; scrapedAt: number; down: boolean; boostUntil: number }>();
  let fx: Fx[] = [];
  let pops: Pop[] = [];
  let course: Mark[] = [];
  let seed = -1;
  let camera = Number.NaN;

  return {
    sprites: () => used,
    draw(view: SceneView, players: Player[], now: number) {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      used = 0;
      const sky = skyOf(view.sky);
      if (view.seed !== seed) {
        seed = view.seed;
        course = buildCourse(seed, sky);
        camera = Number.NaN;
        fx = [];
        pops = [];
        seenOf.clear();
      }

      const t = Math.max(0, now - view.startsAt);
      const ahead = view.over ? 0 : Math.max(0, Math.min(t - view.t, 1_000));
      const planes = Object.entries(view.planes).map(([id, p]): [string, Plane] => [id, { ...p }]);
      let flown = view.t;
      for (; flown + STEP_MS <= view.t + ahead; flown += STEP_MS) for (const [, p] of planes) stepPlane(p, course, flown, sky);
      const rest = (view.t + ahead - flown) / 1000;
      for (const [, p] of planes) if (p.downAt < 0 && t > 0) p.x += p.v * rest;

      const m = (h * (WATER - SKY)) / CEILING;
      const shown = w / m;
      const up = planes.filter(([, p]) => p.downAt < 0).map(([, p]) => p.x);
      const lead = Math.max(...(up.length ? up : planes.map(([, p]) => p.x)), 0);
      const want = Math.max(-shown * 0.32, lead - shown * LEAD);
      camera = Number.isNaN(camera) || Math.abs(want - camera) > shown ? want : camera + (want - camera) * 0.12;
      const toX = (x: number) => (x - camera) * m;
      const toY = (y: number) => h * WATER - y * m;

      // The painted dusk, tiled mirror to mirror.
      const dusk = sprite('dusk') && (textures.get('dusk') ?? textures.set('dusk', Texture.from(sprite('dusk')!)).get('dusk')!);
      if (dusk) {
        const slid = (camera + shown) * m * FAR;
        const scale = Math.max(w / dusk.width, (h * WATER) / (dusk.height * ART_SHORE));
        const width = Math.ceil(dusk.width * scale);
        const height = dusk.height * scale;
        const top = h * WATER - height * ART_SHORE;
        const first = Math.floor(slid / width);
        for (let i = first; (i - first) * width - (slid - first * width) < w; i++) {
          const x = Math.round(i * width - slid);
          if (i % 2) put(dusk, x + width, top, -(width + 1), height);
          else put(dusk, x, top, width + 1, height);
        }
      }

      if (sky.rain) {
        put(Texture.WHITE, 0, 0, w, h * WATER, { tint: 0x261c54, alpha: 0.42 });
        const thick = Math.max(1, h * 0.003);
        const dx = -h * 0.012;
        const dy = h * 0.045;
        const length = Math.hypot(dx, dy);
        const rot = Math.atan2(dy, dx);
        for (let i = 0; i < 90; i++) {
          const fall = (now / (520 + noise(i * 4.7) * 260) + noise(i * 1.3)) % 1;
          const x = ((noise(i * 8.9) * 1.3 - fall * 0.22 - (camera * m * 0.9) / w) % 1.3 + 1.3) % 1.3 * w;
          const y = fall * h * WATER;
          put(Texture.WHITE, x, y, length, thick, { tint: 0xcdd6ff, alpha: 0.18 + noise(i * 2.1) * 0.22, rot, oy: -thick / 2 });
        }
      }

      for (let i = Math.floor((camera * 0.5) / 90) - 1; i < (camera * 0.5 + shown) / 90 + 1; i++) {
        if (noise(i + seed) < 0.45) continue;
        const x = (i * 90 + noise(i * 3.1) * 60 - camera * 0.5 + (now / 1000) * 3) * m;
        const y = toY(38 + noise(i * 7.7) * 55 + Math.sin(now / 900 + i) * 1.5);
        cell('gull', Math.floor(now / 65 + i * 3) % 8, x, y, 9 * m, { alpha: 0.8 });
      }

      if (t > 0 && up.length) {
        const thick = Math.max(1, h * 0.004);
        for (let i = Math.floor((camera * 1.6) / 46) - 1; i < (camera * 1.6 + shown) / 46 + 1; i++) {
          const x = (i * 46 + noise(i) * 30 - camera * 1.6) * m;
          const y = toY(6 + noise(i * 5.3) * (sky.roof - 6));
          put(Texture.WHITE, x, y - thick / 2, (4 + noise(i * 2.9) * 7) * m, thick, { alpha: 0.12 + noise(i * 9.1) * 0.2 });
        }
      }

      if (isRock(sky) && sprite('cliff')) {
        const side = Math.round(HILL.tile * m);
        const under = Math.round(toY(sky.roof));
        for (let col = Math.floor(camera / HILL.tile) - 1; toX(col * HILL.tile) < w; col++) {
          for (let row = 0; under - row * side > 0; row++) {
            const mask = row ? 15 : 11;
            const variant = Math.floor(noise(col * 5.3 + row * 9.7) * 4);
            put(part('cliff', mask * TILE, variant * TILE, TILE, TILE)!, Math.round(toX(col * HILL.tile)), under - (row + 1) * side, side + 1, side);
          }
        }
      }

      const lake = baked('lake', 1, 64, (g) => {
        const grad = g.createLinearGradient(0, 0, 0, 64);
        grad.addColorStop(0, '#8a52e6');
        grad.addColorStop(1, '#4a2a9c');
        g.fillStyle = grad;
        g.fillRect(0, 0, 1, 64);
      });
      put(lake, 0, h * WATER, w, h * (1 - WATER) + 1);
      put(Texture.WHITE, 0, h * WATER - h * 0.003, w, h * 0.006, { tint: 0x1b0d3c });
      for (let i = Math.floor(camera / 11) - 1; i < (camera + shown) / 11 + 1; i++) {
        const row = Math.floor(noise(i * 4.3) * 4);
        const x = toX(i * 11 + noise(i) * 8) + Math.sin(now / 700 + i) * m;
        put(Texture.WHITE, Math.round(x), Math.round(h * (WATER + 0.02 + row * 0.027)), Math.round((3 + noise(i * 6.1) * 5) * m), Math.max(2, Math.round(h * 0.006)), {
          tint: noise(i * 1.7) < 0.3 ? 0xff9ad5 : 0xc9a6ff,
        });
      }

      const side = Math.round(HILL.tile * m);
      const edge = Math.round(toX(HILL.edge));
      const brow = Math.round(toY(HILL.top));
      if (sprite('cliff') && edge > 0) {
        const dropOf = (col: number) => HILL.drops[col] ?? 0;
        for (let col = 0; edge - col * side > 0; col++) {
          for (let row = dropOf(col); brow + row * side < h; row++) {
            const mask = (row > dropOf(col) ? 1 : 0) + (col && row >= dropOf(col - 1) ? 2 : 0) + 4 + 8;
            const variant = Math.floor(noise(col * 5.3 + row * 9.7) * 4);
            put(part('cliff', mask * TILE, variant * TILE, TILE, TILE)!, edge - (col + 1) * side, brow + row * side, side, side);
          }
        }
        if (sprite('hilltop')) {
          const scale = side / TILE;
          for (const [row, x, drop] of HILL.props) {
            const frame = Math.floor(now / 130 + x) % 8;
            put(part('hilltop', frame * PROP.w, row * PROP.h, PROP.w, PROP.h)!, Math.round(toX(x) - PROP.x * scale), brow + drop * side - Math.round(PROP.y * scale), PROP.w * scale, PROP.h * scale);
          }
        }
      }

      for (let d = Math.max(100, Math.ceil(camera / 100) * 100); d < camera + shown + 10; d += 100) {
        cell('flag', Math.floor(now / 110 + d) % 8, toX(d) + 2.2 * m, toY(4.2), 14 * m);
        label(`${d} m`, toX(d), h * (WATER + 0.075), h * 0.034, '#ffffff');
      }

      const inShot = course.filter((mark) => toX(mark.x) > -20 * m && toX(mark.x) < w + 20 * m);
      const rim = (mark: Mark, near: boolean) => {
        const pulse = 1 + Math.sin(now / 260 + mark.x) * 0.03;
        const tex = rimTexture(m, near);
        const tw = tex.width * pulse;
        const th = tex.height * pulse;
        put(tex, near ? toX(mark.x) : toX(mark.x) - tw, toY(mark.y) - th / 2, tw, th);
      };
      for (const mark of inShot) if (!mark.storm) rim(mark, false);
      for (const mark of inShot) {
        if (!mark.storm) continue;
        cell('storm', Math.floor(now / 120 + mark.x) % 8, toX(mark.x), toY(mark.y) - 0.5 * m, (STORM_R * 2 * m * KIT) / 17);
      }

      const pinned: Array<{ text: string; color: string; y: number }> = [];
      const beside: number[] = [];
      const drawn: Array<{ x: number; y: number }> = [];
      const live = new Set<string>();
      for (const [seat, [id, p]] of planes.entries()) {
        const player = players.find((q) => q.id === id);
        if (!player) continue;
        live.add(id);
        const down = p.downAt >= 0;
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
          if (down && !was.down) fx.push({ name: 'splash', x: p.x, y: 3, at: now });
        }
        seenOf.set(id, { rings: p.rings, storms: p.storms, scrapes, scrapedAt, down, boostUntil: was && p.rings > was.rings ? now + BOOST_MS : (was?.boostUntil ?? 0) });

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
        const rot = down || t === 0 ? 0 : -Math.atan2(climbOf(p), p.v) + (stalling ? Math.sin(now / 45) * 0.09 : 0);
        if (!down && now < (seenOf.get(id)?.boostUntil ?? 0)) {
          const b = 19 * m;
          cell('boost', Math.floor(now / FX_FRAME_MS) % FX_FRAMES, x, y, b, { rot, ox: -PLANE * m - b / 2, oy: -b / 2 });
        }
        const dart = dartTexture(Math.round(PLANE * m), player.color);
        put(dart, x, y, dart.width, dart.height, { rot, ox: -dart.width / 2, oy: -dart.height / 2 });
        const action: Action = down ? (view.over && lead <= p.x ? 'win' : 'swim') : stalling ? 'fall' : 'glide';
        const pilot = PILOT * m;
        put(avatarTexture(avatarCanvas(player.avatar as Avatar, action, frameAt(clips[action], now))), x, y, pilot, pilot, { rot, ox: -pilot / 2 - 1.8 * m, oy: -pilot * (60 / CELL) + 0.8 * m });
        label(player.name, x, y - 19 * m, h * 0.036, player.color);
        if (down) label(`${Math.round(p.x)} m`, x, y - 24.5 * m, h * 0.032, '#ffffff');
      }
      for (const id of seenOf.keys()) if (!live.has(id)) seenOf.delete(id);

      for (const mark of inShot) if (!mark.storm) rim(mark, true);

      fx = fx.filter((f) => now - f.at < FX_FRAME_MS * FX_FRAMES);
      for (const f of fx) cell(f.name, Math.floor((now - f.at) / FX_FRAME_MS), toX(f.x), toY(f.y), (f.name === 'splash' ? 34 : 26) * m);
      pops = pops.filter((pop) => now - pop.at < POP_MS);
      for (const pop of pops) {
        const age = (now - pop.at) / POP_MS;
        label(pop.text, toX(pop.x), toY(pop.y) - age * h * 0.05, h * 0.05, '#ffffff', 'center', 1 - age * age);
      }

      const taken: Array<[top: number, bottom: number]> = beside.map((y) => [y - 28 * m, y + 6 * m]);
      const gap = h * 0.0225;
      const free = (from: number, upward: boolean) => {
        let y = from;
        for (let hit; (hit = taken.find(([top, bottom]) => y > top - gap && y < bottom + gap)); ) y = upward ? hit[0] - gap : hit[1] + gap;
        return y;
      };
      for (const pin of pinned) {
        const above = free(pin.y, true);
        pin.y = above > h * 0.14 ? above : free(pin.y, false);
        taken.push([pin.y - gap, pin.y + gap]);
      }
      for (const { text, color, y } of pinned) {
        const pw = h * 0.052;
        const ph = h * 0.056;
        const arrow = baked(`pin:${color}:${h}`, pw, ph, (g) => {
          g.beginPath();
          g.moveTo(h * 0.012, ph / 2);
          g.lineTo(h * 0.04, ph / 2 - h * 0.022);
          g.lineTo(h * 0.04, ph / 2 + h * 0.022);
          g.closePath();
          g.fillStyle = color;
          g.fill();
          g.lineJoin = 'round';
          g.lineWidth = h * 0.006;
          g.strokeStyle = INK;
          g.stroke();
        });
        put(arrow, 0, y - ph / 2, arrow.width, arrow.height);
        label(text, h * 0.052, y, h * 0.03, color, 'left');
      }

      for (let i = used; i < pool.length && pool[i]!.visible; i++) pool[i]!.visible = false;
      app.render();
    },
  };
}
