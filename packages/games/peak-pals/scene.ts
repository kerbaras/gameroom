import { CELL, character, clips, duration, frameAt, type Action, type Avatar } from '@tapup/engine/avatar';
import { effectClips, itemClip, type Effect } from '@tapup/engine/sprites';
import { avatarCanvas, socketPosition } from '@tapup/engine/client/avatar';
import { effectCanvas, itemCanvas } from '@tapup/engine/client/sprites';
import type { Put, Stage, Texture } from '@tapup/engine/client/stage';
import type { Player } from '@tapup/shared/protocol';
import { COLS, PARSED, ROWS } from './levels';
import { CRATE_PUSHERS, type peakPals } from './logic';
import { FIXTURE, FIXTURES, LIFE_CELL, MARGIN, MATERIALS, SKY, THEMES, TILE, VARIANTS, dress, fixtureClip, groundMask, lifeClip, lifeRow, solidAt, variantAt, waterAt, waterMask, type Fixture, type Life, type Material, type Theme } from './kit';
import { sheet, type Sheet } from './sheets';

type TvView = ReturnType<typeof peakPals.tvView>;

/** What the TV has read off the views about a pal in the air: which way it is going, and whether it was put back. */
export interface Air {
  falling: boolean;
  put: boolean;
}

/** The apex of the jump clip: a pal holds it for as long as it is rising. */
const JUMP_APEX = 3;
/** The kit's backdrops, in its pixels, and how many tiles wide one is drawn. */
const BACKDROP = { w: 640, h: 352, tiles: 27 };
const SKIES: Record<Theme['backdrop'], [string, string, string]> = {
  morning: ['#1493ff', '#7fe0ff', '#d8fff0'],
  sunset: ['#47239e', '#fc77ad', '#ffcc72'],
  night: ['#1a144a', '#2f206b', '#933c95'],
  winter: ['#565bd8', '#7fc8ff', '#fff3ea'],
};
/** The door's shutter rolls up over the gate fixture's eight frames. */
const SHUTTER_MS = 90;
const SHUTTER_OPEN = FIXTURE.frames - 1;
/** How long a gate takes to fade when its plates are held. */
const GATE_MS = 200;
/** How long the screen's size must hold before the pictures as big as the screen are baked for it. */
const SETTLE_MS = 300;
/** Things that move are eased between the server's steps. */
const EASE_MS = 70;
/** Kit pixels are painted this many screen pixels across and then scaled as a picture, so every one stays square. */
const ZOOM = 3;
/** A prop or an effect shows the middle of its cell in its box, as an avatar does: the rest is room to reach into. */
const SHOWN = 44 / CELL;
/** Where an avatar's cell sits around its box, in boxes. */
const CORNER = socketPosition([0, 0]);
const REACH = socketPosition([CELL, CELL]).x - CORNER.x;
const INK = '#1d1a3a';
const FONT = "Nunito, ui-rounded, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

/** True for a pal with a friend standing on its head. */
export const isUnder = (view: TvView, pal: TvView['pals'][string]) =>
  Object.values(view.pals).some((o) => o.pose !== 'inside' && Math.abs(o.x - pal.x) < 0.7 && pal.y - o.y > 0.5 && pal.y - o.y < 1.4);

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
/** Back and forth between 0 and 1, `ms` each way, easing in and out of each end. */
const swing = (t: number, ms: number) => {
  const lap = (t / ms) % 2;
  return easeInOut(lap < 1 ? lap : 2 - lap);
};

/** A spot that slides to where it is sent over `EASE_MS`, from wherever it has got to. */
export function slide(x: number, y: number) {
  let from = [x, y];
  let to = [x, y];
  let sentAt = -Infinity;
  const at = (now: number): [number, number] => {
    const t = Math.min(1, (now - sentAt) / EASE_MS);
    return [from[0]! + (to[0]! - from[0]!) * t, from[1]! + (to[1]! - from[1]!) * t];
  };
  return {
    at,
    /** `put` is there at once. */
    send(x: number, y: number, now: number, put = false) {
      if (x === to[0] && y === to[1]) return;
      from = put ? [x, y] : at(now);
      to = [x, y];
      sentAt = now;
    },
  };
}

function pill(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
  g.fill();
}

/**
 * Draws a level and everyone on it, back to front: the sky, the ground and what grows on it, the door, gates, plates,
 * coins, key and crate, the pals, and the effects of what just happened.
 */
export function createScene(stage: Stage) {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const density = window.devicePixelRatio || 1;
  const probe = document.createElement('canvas').getContext('2d')!;

  let level = -1;
  let startedAt = 0;
  let seen: TvView | null = null;
  let last = 0;
  let shutter = 0;
  let shutterAt = 0;
  let gate = 0;
  let crate: ReturnType<typeof slide> | null = null;
  const bodies = new Map<string, { spot: ReturnType<typeof slide>; action: Action; since: number }>();
  /** Text in the middle of a `w` × `h` box, on the line a browser would set it on. */
  const centred = (g: CanvasRenderingContext2D, text: string, w: number, h: number) => {
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = g.measureText(text);
    // An old TV's browser does not say how tall the font is: there the middle of the letters is near enough.
    const measured = Number.isFinite(up) && Number.isFinite(down);
    g.textAlign = 'center';
    g.textBaseline = measured ? 'alphabetic' : 'middle';
    g.fillText(text, w / 2, measured ? (h + up - down) / 2 : h / 2);
  };
  const sheets = new Map<string, HTMLCanvasElement>();
  let sized = [0, 0];
  let sizedAt = -Infinity;
  let effects: { name: Effect; x: number; y: number; size: number; at: number }[] = [];

  /** A texture of `w` × `h` kit pixels, painted with hard edges. */
  const crisp = (key: string, w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): Texture =>
    stage.baked(key, (w * ZOOM) / density, (h * ZOOM) / density, (g) => {
      g.scale(ZOOM / density, ZOOM / density);
      g.imageSmoothingEnabled = false;
      paint(g);
    });
  /** A picture of `w` × `h` kit pixels painted the same way and kept for the level, to be drawn into a bigger one. */
  const squared = (key: string, w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) => {
    let sheet = sheets.get(key);
    if (sheet) return sheet;
    sheets.set(key, (sheet = document.createElement('canvas')));
    sheet.width = w * ZOOM;
    sheet.height = h * ZOOM;
    const g = sheet.getContext('2d')!;
    g.scale(ZOOM, ZOOM);
    g.imageSmoothingEnabled = false;
    paint(g);
    return sheet;
  };
  const frameOf = (clip: { loop: boolean; frames: { ms: number }[] }, ms: number) => (still ? 0 : frameAt(clip, ms));

  return {
    /** Plays one of the kit's effects once at (x, y) in tiles, `size` tiles across. */
    play(name: Effect, x: number, y: number, size = 1.5) {
      if (!still) effects.push({ name, x, y, size, at: last });
    },

    draw(view: TvView, players: Player[], air: Record<string, Air>, now: number) {
      const { width, height } = stage;
      const u = Math.min(width / (COLS + 1), height / ROWS);
      const k = u / TILE;
      const left = (width - COLS * u) / 2;
      const top = height - ROWS * u;
      const map = PARSED[view.level]!;
      const theme = THEMES[view.level]!;
      const fixtures = sheet('fixtures');
      const life = sheet('life');
      const terrain = sheet('terrain');

      // Nothing slides or plays on from the level before.
      if (view.level !== level) {
        level = view.level;
        startedAt = now;
        shutter = view.doorOpen ? SHUTTER_OPEN : 0;
        gate = view.gateOpen ? 1 : 0;
        crate = null;
        bodies.clear();
        sheets.clear();
        effects = [];
      }
      if (view !== seen) {
        seen = view;
        if (view.crate) (crate ??= slide(view.crate[0], view.crate[1])).send(view.crate[0], view.crate[1], now);
        for (const [id, pal] of Object.entries(view.pals)) {
          const body = bodies.get(id);
          if (body) body.spot.send(pal.x, pal.y, now, air[id]?.put);
          else bodies.set(id, { spot: slide(pal.x, pal.y), action: 'idle', since: now });
        }
        for (const id of bodies.keys()) if (!(id in view.pals)) bodies.delete(id);
      }
      // A screen being resized has a new size every frame: the big pictures wait for it to settle.
      if (width !== sized[0] || height !== sized[1]) {
        if (sized[0]) sizedAt = now;
        sized = [width, height];
      }
      const settled = now - sizedAt >= SETTLE_MS;
      const dt = now - last;
      last = now;
      const age = now - startedAt;

      /** One frame of a fixture with its foot at (x, y) on the screen. */
      const fixture = (name: Fixture, frame: number, x: number, y: number, size = 1, how?: Put) => {
        if (!fixtures) return;
        const { w, h } = FIXTURE;
        const cell = crisp(`fixture:${name}:${frame}`, w, h, (g) => g.drawImage(fixtures, frame * w, FIXTURES.indexOf(name) * h, w, h, 0, 0, w, h));
        stage.put(cell, x - FIXTURE.x * k * size, y - FIXTURE.y * k * size, w * k * size, h * k * size, how);
      };
      /** A creature or obstacle playing its clip with its foot at (x, y) on the screen; `grow` scales it about its middle. */
      const creature = (name: Life, x: number, y: number, size = 1, grow = 1, alpha = 1) => {
        if (!life) return;
        const { w, h } = LIFE_CELL;
        const frame = frameOf(lifeClip(name), now);
        const cell = crisp(`life:${name}:${frame}`, w, h, (g) => g.drawImage(life, frame * w, lifeRow(name) * h, w, h, 0, 0, w, h));
        const box = w * k * size;
        stage.put(cell, x - (LIFE_CELL.x - w / 2) * k * size - (box * grow) / 2, y - (LIFE_CELL.y - h / 2) * k * size - (box * grow) / 2, box * grow, box * grow, { alpha });
      };
      /** A 72 pixel cell of the shared kit, its middle at (x, y) on the screen and its box `size` tiles across. */
      const cell = (art: HTMLCanvasElement, x: number, y: number, size: number, how?: Put) => {
        const across = (size * u) / SHOWN;
        stage.put(stage.image(art, true), x - across / 2, y - across / 2, across, across, how);
      };
      const X = (x: number) => left + x * u;
      const Y = (y: number) => top + y * u;

      // The sky: its colours, then the kit's backdrop, half as big again as the ground's pixels. Both are baked as one
      // picture the size of the screen, which is then put as it is: scaling a picture that big every frame is what costs.
      const backdrop = sheet(`backdrop_${theme.backdrop}` as Sheet);
      const across = Math.max(width, u * BACKDROP.tiles);
      const down = (across * BACKDROP.h) / BACKDROP.w;
      const fade = (g: CanvasRenderingContext2D, w: number, h: number) => {
        const [from, mid, to] = SKIES[theme.backdrop];
        const colours = g.createLinearGradient(0, 0, 0, h);
        colours.addColorStop(0, from);
        colours.addColorStop(0.6, mid);
        colours.addColorStop(1, to);
        g.fillStyle = colours;
        g.fillRect(0, 0, w, h);
      };
      const far = backdrop && squared(`backdrop:${theme.backdrop}`, BACKDROP.w, BACKDROP.h, (g) => g.drawImage(backdrop, 0, 0));
      if (settled && far) {
        const sky = stage.baked(`sky:${theme.backdrop}:${width}x${height}`, width, height, (g) => {
          fade(g, width, height);
          g.drawImage(far, (width - across) / 2, 0, across, down);
        });
        stage.put(sky, 0, 0, width, height);
      } else {
        stage.put(stage.baked(`fade:${theme.backdrop}`, 1, 256, (g) => fade(g, 1, 256)), 0, 0, width, height);
        if (far) stage.put(stage.image(far, true), (width - across) / 2, 0, across, down);
      }
      for (let i = 0; i < 3; i++) {
        const lap = (age / 1000 + i * 31) / (95 - i * 18);
        fixture('cloud', 0, still ? 0 : width * (-0.12 + 1.24 * (lap % 1)), u * (2.3 + i * 1.3), 0.9 + i * 0.35, { alpha: theme.backdrop === 'night' ? 0.3 : 0.9 });
      }
      const glide = still ? 0 : swing(age, 19000);
      creature(theme.flyer, width / 2 + (still ? 0 : width * (-0.24 + 0.44 * glide)), u * 3.4 + u * 0.6 * glide - (still ? 0 : u * 0.12 * swing(age, 1300)));

      // The part of the level that never moves: its ground, its water and what the kit plants on them.
      if (terrain && fixtures) {
        const w = (COLS + 2 * MARGIN) * TILE;
        const h = (ROWS + SKY) * TILE;
        const ground = (g: CanvasRenderingContext2D) => {
          g.translate(MARGIN * TILE, SKY * TILE);
          const decor = dress(map, theme);
          const plant = ({ name, x, y, scale }: (typeof decor)[number]) =>
            g.drawImage(fixtures, 0, FIXTURES.indexOf(name) * FIXTURE.h, FIXTURE.w, FIXTURE.h, Math.round(x - FIXTURE.x * scale), Math.round(y - FIXTURE.y * scale), FIXTURE.w * scale, FIXTURE.h * scale);
          const tile = (material: Material, mask: number, x: number, y: number) =>
            g.drawImage(terrain, mask * TILE, (MATERIALS.indexOf(material) * VARIANTS + variantAt(x, y)) * TILE, TILE, TILE, x * TILE, y * TILE, TILE, TILE);
          for (const d of decor) if (d.behind) plant(d);
          for (let y = -SKY; y < ROWS; y++) {
            for (let x = -MARGIN; x < COLS + MARGIN; x++) {
              if (solidAt(map, x, y)) tile(theme.material, groundMask(map, x, y), x, y);
              else if (waterAt(map, x, y)) tile('lagoon', waterMask(map, x, y), x, y);
            }
          }
          for (const d of decor) if (!d.behind) plant(d);
        };
        const near = squared(`scenery:${view.level}`, w, h, ground);
        if (settled) stage.put(stage.baked(`scenery:${view.level}:${width}x${height}`, width, height, (g) => g.drawImage(near, X(-MARGIN), height - h * k, w * k, h * k)), 0, 0, width, height);
        else stage.put(stage.image(near, true), X(-MARGIN), height - h * k, w * k, h * k);
      }

      fixture('checkpoint', frameOf(fixtureClip, now), X(map.spawn[0] + 0.5), Y(map.spawn[1] + 1));
      creature(theme.local, X(map.door[0] + (map.door[0] + 2 < COLS ? 1.6 : -0.7)), Y(map.door[1] + 1));

      // The door: a shutter that rolls up when the key reaches it, onto the portal the pals leave by.
      const shut = view.doorOpen ? SHUTTER_OPEN : 0;
      while (shutter !== shut && now - shutterAt >= SHUTTER_MS) {
        shutter += Math.sign(shut - shutter);
        shutterAt = Math.max(shutterAt + SHUTTER_MS, now - SHUTTER_MS);
      }
      if (shutter === shut) shutterAt = now;
      const rolledUp = shutter === SHUTTER_OPEN;
      fixture(rolledUp ? 'portal' : 'gate', rolledUp ? frameOf(fixtureClip, now) : shutter, X(map.door[0] + 0.5), Y(map.door[1] + 1), 1.3);

      gate = Math.max(0, Math.min(1, gate + (view.gateOpen ? dt : -dt) / GATE_MS));
      const faded = easeInOut(gate);
      for (const [x, y] of map.gates) creature(theme.gate, X(x + 0.5), Y(y + 1), 1.2, 1 - 0.2 * faded, 1 - 0.78 * faded);
      map.plates.forEach(([x, y], i) => fixture('plate', view.pressed.includes(i) ? FIXTURE.frames - 1 : 0, X(x + 0.5), Y(y + 1)));

      // The key and the coins hang in the middle of their tiles.
      const spin = frameOf(itemClip('coin'), now);
      for (const i of view.coins) cell(itemCanvas('coin', spin), X(map.coins[i]![0] + 0.5), Y(map.coins[i]![1] + 0.5), 0.95);
      const turn = frameOf(itemClip('key'), now);
      if (!view.holder && !view.doorOpen) {
        const size = (1.6 * u) / SHOWN;
        const room = u * 0.5;
        const glowing = stage.baked(`key:${turn}:${u}`, size + room * 2, size + room * 2, (g) => {
          g.imageSmoothingEnabled = false;
          g.shadowColor = '#fff38a';
          g.shadowBlur = u * 0.25 * density;
          g.drawImage(itemCanvas('key', turn), room, room, size, size);
        });
        stage.put(glowing, X(map.key[0] + 0.5) - glowing.width / 2, Y(map.key[1] + 0.5) - glowing.height / 2, glowing.width, glowing.height);
      }

      if (view.crate && crate) {
        const [x, y] = crate.at(now);
        fixture('box', 0, X(x), Y(y), 1.07);
        const trying = view.pushing > 0;
        const text = `${Math.min(view.pushing, CRATE_PUSHERS)}/${CRATE_PUSHERS}`;
        const face = `900 ${u * 0.34}px ${FONT}`;
        probe.font = face;
        const w = probe.measureText(text).width + u * 0.24;
        const h = u * 0.51;
        const need = stage.baked(`need:${text}:${trying}:${u}`, w, h, (g) => {
          g.fillStyle = trying ? '#ffd21f' : INK;
          pill(g, 0, 0, w, h, u * 0.2);
          g.font = face;
          g.fillStyle = trying ? INK : '#fff';
          centred(g, text, w, h);
        });
        stage.put(need, X(x) - w / 2, Y(y) - u * 0.24 - h - (trying && !still ? u * 0.1 * swing(now, 300) : 0), w, h, { alpha: trying ? 1 : 0.75 });
      }

      for (const player of players) {
        const pal = view.pals[player.id];
        const body = bodies.get(player.id);
        if (!pal || !body || pal.pose === 'inside') continue;
        const carrying = view.holder === player.id;
        const action: Action =
          pal.pose === 'walk'
            ? pal.facing > 0 ? (carrying ? 'carryRun' : 'runRight') : carrying ? 'carryLeft' : 'runLeft'
            : pal.pose === 'jump' ? (air[player.id]?.falling ? 'fall' : 'jump')
            : carrying ? 'carry' : 'idle';
        if (action !== body.action) {
          body.action = action;
          body.since = now;
        }
        const clip = clips[action];
        // Everyone in a room has a colour of their own, so no two of them stand there breathing and blinking as one.
        const lead = action === 'idle' ? duration({ frames: clip.frames.slice(0, (player.avatar.color * 3) % clip.frames.length) }) : 0;
        const frame = action === 'jump' ? JUMP_APEX : frameOf(clip, now - body.since + lead);
        const [x, y] = body.spot.at(now);
        const alpha = pal.away ? 0.45 : 1;
        const avatar = player.avatar as Avatar;
        const box = u * 1.24;
        const size = box * REACH;
        const cx = X(x) - box / 2 + CORNER.x * box;
        const cy = Y(y) - box + CORNER.y * box;
        const art = stage.image(avatarCanvas(avatar, action, frame), true);
        const drop = u * 0.04;
        // The key rides in both paws of whoever carries it.
        const grip = carrying ? character(avatar, action, frame).sockets.grip : null;
        const held = grip && stage.image(itemCanvas('key', turn), true);
        const hold = (dy: number, how: Put) => held && stage.put(held, cx + ((grip[0] - CELL / 2) * size) / CELL, cy + dy + ((grip[1] - CELL / 2) * size) / CELL, size, size, how);
        stage.put(art, cx, cy + drop, size, size, { tint: 0, alpha: 0.25 * alpha });
        hold(drop, { tint: 0, alpha: 0.25 * alpha });
        stage.put(art, cx, cy, size, size, { alpha });
        hold(0, { alpha });

        // With a friend overhead the name tag drops to the chest, where it does not hide them.
        const under = isUnder(view, pal);
        const face = `900 ${u * 0.36}px ${FONT}`;
        const edge = u * 0.05;
        probe.font = face;
        const w = Math.max(u * 0.5, probe.measureText(player.glyph).width + u * 0.2 + edge * 2);
        const h = u * 0.36 * 1.35 + edge * 2;
        const tag = stage.baked(`tag:${player.glyph}:${player.color}:${u}`, w, h, (g) => {
          g.fillStyle = INK;
          pill(g, 0, 0, w, h, u * 0.14);
          g.fillStyle = player.color;
          pill(g, edge, edge, w - edge * 2, h - edge * 2, u * 0.14 - edge);
          g.font = face;
          g.fillStyle = '#fff';
          centred(g, player.glyph, w, h);
        });
        const shrink = under ? 0.8 : 1;
        stage.put(tag, X(x) - (w * shrink) / 2, Y(y) - u * (under ? 0.06 : 1.2) - h * shrink, w * shrink, h * shrink, { alpha });
      }

      effects = effects.filter(({ name, at }) => now - at < duration(effectClips[name]));
      for (const { name, x, y, size, at } of effects) cell(effectCanvas(name, frameAt(effectClips[name], now - at)), X(x), Y(y) - size * u * 0.22, size);
    },
  };
}
