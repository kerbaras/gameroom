import { avatarCanvas } from '@tapup/engine/client/avatar';
import { effectCanvas } from '@tapup/engine/client/sprites';
import type { Put, Stage, Texture } from '@tapup/engine/client/stage';
import { CELL, clips, duration, frameAt, type Action, type Avatar } from '@tapup/engine/avatar';
import { effectClips, type Effect } from '@tapup/engine/sprites';
import type { Player } from '@tapup/shared/protocol';
import { DUSK, INK, noise, paintSky, SKY_H, SKY_W } from './backdrop';
import { fixture, floe, floeQuarter, iceBlock, sheet, tile, TILE, WATER_SHEETS, type Fixture, type Rect } from './sprites';
import { BALL_MS, BREAK_MS, CRACKS, type Ball, type Dir, type Move, type TvSkater } from './logic';
import { clipFor, setOff, standing, TRAVEL_MS, whereIs, type Shown } from './motion';

export interface SceneView {
  round: number;
  startsAt: number;
  overAt: number;
  cols: number;
  rows: number;
  /** Cracks a tile takes; a round from before there were levels names none. */
  cracks?: number;
  tiles: Array<[cracks: number, goneAt: number]>;
  skaters: Record<string, TvSkater>;
  balls: Ball[];
}

/** How high each move goes, in tiles. */
const ARC: Record<Move['kind'], number> = { none: 0, hop: 0.3, leap: 0.75, shoved: 0.35, teeter: 0 };
const SINK_MS = 420;
const STOMP_SHOW_MS = 420;
/** From the splash until the skater surfaces beside the rink. */
const UNDER_MS = 900;
const POP_MS = 1_100;
/** The size of those words and the highest they go, as parts of the screen's height. */
const POP_SIZE = 0.055;
const POP_TOP = 0.31;
const effectMs = (name: Effect) => effectClips[name].frames.reduce((sum, frame) => sum + frame.ms, 0);
/** How long a block of the broken tile bobs in the hole it left. */
const FLOAT_MS = 1_600;
const WAVE_MS = 260;
/** How many sizes the ring under a falling snowball is painted at, and how many rows the dusk's shade has. */
const RING_STEPS = 8;
const DUSK_ROWS = 64;
const INK_FILL = 0x1b0d3c;
/** The far shore is drawn at half the rink's scale. */
const FAR = 0.5;
/** What stands on the far shore, by how far across the screen, clear of the sun. */
const SHORE_LINE: Array<[Fixture, number]> = [
  ['snowPine', 0.03], ['snowPine', 0.09], ['rock', 0.14], ['snowPine', 0.2], ['snowPine', 0.33], ['rock', 0.4],
  ['snowPine', 0.47], ['rock', 0.84], ['snowPine', 0.9], ['snowPine', 0.97],
];
const CLOUDS = [0.12, 0.52, 0.86];
const ROCK: Record<Dir, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
/** The avatar's feet in its cell, and how much of the cell the standing character fills. */
const FEET_Y = 60 / CELL;
const BODY = 44 / CELL;

/** One of the console's effects playing on the lake. */
interface Fx {
  name: Effect;
  x: number;
  y: number;
  born: number;
  size: number;
  /** Over the skaters rather than on the ice under them. */
  above: boolean;
}
interface Pop {
  text: string;
  colour: string;
  x: number;
  y: number;
  born: number;
}

/** Draws the rink on a stage that fills the TV. Everything is placed from the newest view and the server clock. */
export function createScene(stage: Stage) {
  const sky = paintSky();
  const measure = document.createElement('canvas').getContext('2d')!;
  const shown = new Map<string, Shown>();
  let round = 0;
  let cracks: number[] = [];
  let balls = new Map<number, Ball>();
  let fx: Fx[] = [];
  /** Screen pixels to a kit pixel. */
  let unit = 1;
  let pops: Pop[] = [];
  let lastNow = 0;

  return {
    draw(view: SceneView, players: Player[], now: number) {
      const dpr = window.devicePixelRatio || 1;
      const w = stage.width;
      const h = stage.height;
      const dt = Math.min(0.05, Math.max(0, now - lastNow) / 1000);
      lastNow = now;

      if (view.round !== round) {
        round = view.round;
        shown.clear();
        cracks = view.tiles.map(([n]) => n);
        balls = new Map();
        pops = [];
      }

      // The rink sits below the shore, with open water left and right for whoever falls in.
      const top = h * 0.32;
      // Tiles are the kit's square ones, sized so a kit pixel covers a whole number of quarter screen pixels.
      const fit = Math.min((h * 0.965 - top) / view.rows, (w * 0.79) / view.cols) / TILE;
      unit = Math.max(1, Math.floor(fit * dpr * 4)) / (dpr * 4);
      const th = unit * TILE;
      const tw = th;
      const left = Math.round((w - tw * view.cols) / 2);
      const rinkTop = Math.round(top + (h * 0.965 - top - th * view.rows) / 2);
      const at = (x: number, y: number) => ({ x: left + (x + 0.5) * tw, y: rinkTop + (y + 0.62) * th });
      const bodyH = th * 1.1;
      /** Draws a cell of a kit sheet with its `pivot` at (x, y), `size` times the rink's scale. */
      const stamp = (name: string, [sx, sy, sw, sh]: Rect, pivot: readonly [number, number], x: number, y: number, size = 1, how?: Put) => {
        const image = sheet(name);
        if (image) stage.put(stage.part(image, sx, sy, sw, sh), x - pivot[0] * unit * size, y - pivot[1] * unit * size, sw * unit * size, sh * unit * size, how);
      };
      /** A word over the lake, above any other still rising from the same spot. */
      const say = (text: string, colour: string, x: number, y: number) => {
        const line = h * POP_SIZE * 1.05;
        while (pops.some((pop) => Math.abs(pop.x - x) < tw * 1.6 && Math.abs(pop.y - y) < line * 0.9)) y -= line;
        pops.push({ text, colour, x, y, born: now });
      };
      const play = (name: Effect, x: number, y: number, size = 1) => fx.push({ name, x, y, born: now, size, above: name === 'splash' });

      // ---------- sky, far shore and water ----------
      const p = h / 216;
      const shore = Math.round((h * SKY_H) / 216);
      const scale = Math.max(w / SKY_W, shore / SKY_H);
      stage.put(stage.image(sky, true), (w - SKY_W * scale) / 2, shore - SKY_H * scale, SKY_W * scale, SKY_H * scale);
      for (const [i, across] of CLOUDS.entries()) {
        const x = ((across + now / (140_000 + i * 30_000)) % 1.2) * w - w * 0.1;
        stamp('terrain-props', fixture.cell('cloud', now), fixture.pivot, x, shore * (0.5 + 0.12 * i), FAR);
      }
      // The kit's lagoon, its four variants in turn, on the rink's own grid so a hole shows the same water.
      const waves = sheet(WATER_SHEETS[Math.floor(now / WAVE_MS) % WATER_SHEETS.length]!);
      if (waves) {
        const water = stage.part(waves, ...tile('lagoon', 15));
        for (let y = rinkTop - Math.ceil((rinkTop - shore) / th) * th; y < h; y += th) {
          for (let x = left - Math.ceil(left / tw) * tw; x < w; x += tw) stage.put(water, x, y, tw, th);
        }
      }
      // Dusk on the water: deeper towards the viewer.
      stage.put(dusk(), 0, shore, w, h - shore);
      // A snowy bank of the kit's frost with its pines and rocks.
      const bank = TILE * unit * FAR;
      for (let x = 0; x < w; x += bank) stamp('terrain-top', tile('frost', 11), [0, TILE * 0.6], x, shore, FAR);
      for (const [name, across] of SHORE_LINE) stamp('terrain-props', fixture.cell(name, now + across * 4_000), fixture.pivot, across * w, shore + bank * 0.1, FAR);

      // ---------- ice ----------
      // Thin ice starts as far along as thick ice with the same number of cracks left to take.
      const worn = CRACKS - (view.cracks ?? CRACKS);
      view.tiles.forEach(([n, goneAt], i) => {
        const [cx, cy] = [i % view.cols, Math.floor(i / view.cols)];
        const x = left + cx * tw;
        const y = rinkTop + cy * th;
        if (n > (cracks[i] ?? 0)) play('freeze', x + tw / 2, y + th / 2);
        cracks[i] = n;
        if (!goneAt) {
          const ice = floe(n + worn, worn > 0);
          if (ice) stage.put(stage.image(ice, true), x, y, tw, th);
          return;
        }
        if (now > goneAt + SINK_MS) {
          // A block of it bobs where it went down, then melts away.
          const age = now - goneAt - SINK_MS;
          if (age < dt * 1000 + 1) play('ripple', x + tw / 2, y + th * 0.6);
          if (age < FLOAT_MS) {
            stamp('iceBlock', iceBlock.cell('swim', now + i * 97), iceBlock.pivot, x + tw / 2, y + th * 0.72, 1, { alpha: Math.min(1, (FLOAT_MS - age) / 400) });
          }
          return;
        }
        const broken = Math.min(1, Math.max(0, 1 - (goneAt - now) / BREAK_MS));
        const sunk = Math.max(0, (now - goneAt) / SINK_MS);
        const shake = Math.sin(now / 22 + i) * unit * (0.5 + broken);
        const apart = (broken * 0.07 + sunk * 0.12) * tw;
        // The floe comes apart along its cracks, in quarters.
        for (const [qx, qy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
          const piece = floeQuarter(2, worn > 0, qx, qy);
          if (!piece) return;
          stage.put(
            stage.image(piece, true),
            x + (qx * tw) / 2 + (qx * 2 - 1) * apart + shake, y + (qy * th) / 2 + (qy * 2 - 1) * apart + sunk * th * 0.2, tw / 2, th / 2,
            { alpha: 1 - sunk },
          );
        }
        // A warm flash over the pieces: this one is going.
        if (!sunk && Math.floor((goneAt - now) / 130) % 2 === 0) stage.fill(0xff4fa3, x + unit, y + unit, tw - unit * 2, th - unit * 2, { alpha: 0.5 });
      });

      // Where a snowball is about to land.
      for (const ball of view.balls) {
        const spot = at(ball.x, ball.y);
        const close = Math.min(1, Math.max(0, 1 - (ball.landAt - now) / BALL_MS));
        // The ring is painted at a few sizes and the nearest one fitted, so its line keeps its width as it closes.
        const near = Math.round(close * RING_STEPS) / RING_STEPS;
        const ring = oval(tw * (0.55 - near * 0.3), th * (0.5 - near * 0.28), p * 2, INK);
        const rx = (ring.width / 2) * ((0.55 - close * 0.3) / (0.55 - near * 0.3));
        const ry = (ring.height / 2) * ((0.5 - close * 0.28) / (0.5 - near * 0.28));
        stage.put(ring, spot.x - rx, spot.y - th * 0.1 - ry, rx * 2, ry * 2);
        balls.set(ball.n, ball);
      }

      fx = fx.filter((one) => now - one.born < effectMs(one.name));
      for (const one of fx) if (!one.above) effectAt(one.name, one.x, one.y, now - one.born, one.size);

      // ---------- skaters ----------
      const cast = players.filter((player) => player.id in view.skaters);
      const slot = (id: string) => {
        const i = cast.findIndex((player) => player.id === id);
        const perSide = Math.ceil(cast.length / 2);
        return {
          x: i % 2 ? w - left / 2 : left / 2,
          y: rinkTop + th * view.rows * ((Math.floor(i / 2) + 0.75) / perSide),
        };
      };
      const labels: Array<() => void> = [];
      const actors = cast.map((player) => {
        const k = view.skaters[player.id]!;
        // Shoved off the near side, they land in the strip of water the TV still shows.
        const here = at(k.x, Math.min(k.y, view.rows - 0.45));
        let s = shown.get(player.id);
        if (!s) {
          s = standing(k.move, here, now, k.fellAt, k.stompAt);
          shown.set(player.id, s);
        }
        // The tile itself moves when the TV is resized.
        if (k.move.n === s.n) s.to = here;
        else {
          setOff(s, k.move, here, now);
          // Beside the two of them, past whoever was shoved along a row: never on a face or a name.
          if (k.move.kind === 'shoved') {
            const past = k.move.dir === 'left' ? -1.15 : 1.15;
            say('Bump!', '#ffffff', here.x + tw * (k.move.dir === 'left' || k.move.dir === 'right' ? past : 1), here.y - bodyH * 0.5);
          }
        }
        // A shoved skater flies out over the water before going under.
        const goesUnder = k.fellAt ? Math.max(k.fellAt, s.kind === 'shoved' && k.shoved ? s.since + TRAVEL_MS.shoved : 0) : 0;
        if (goesUnder && !s.fellAt && now >= goesUnder) {
          s.fellAt = now;
          play('splash', here.x, here.y, 2);
          // Shoved in up or down the rink, whoever did it stands right behind: the word goes to their other side.
          const behind = k.shoved && (s.dir === 'up' || s.dir === 'down');
          say('Splash!', '#8ff3ff', here.x - (behind ? tw : 0), here.y - bodyH * (behind ? 0.5 : 0.7));
        }
        if (k.stompAt !== s.stompAt) {
          s.stompAt = k.stompAt;
          s.since = Math.min(s.since, now - TRAVEL_MS.leap);
          if (k.stompAt) play('shock', here.x, here.y - th * 0.1);
        }
        return { player, k, s, here };
      });

      actors.sort((a, b) => a.here.y - b.here.y);
      for (const { player, k, s, here } of actors) {
        // Side by side on a row, every other name goes a line higher so the two do not run together.
        const beside = !k.fellAt && actors.some((other) => !other.k.fellAt && other.k.y === k.y && Math.abs(other.k.x - k.x) === 1);
        const raise = beside && k.x % 2 ? h * 0.036 : 0;
        const tag = (x: number, y: number) => labels.push(() => label(player.name, x, y, h * 0.032, player.color, tw * 1.5));
        if (s.fellAt) {
          const under = now - s.fellAt;
          if (under < UNDER_MS) continue;
          const spot = slot(player.id);
          // Smaller when four share a side, so each keeps clear of the name below.
          const swimH = Math.min(bodyH, (th * view.rows) / Math.ceil(cast.length / 2) * 0.62);
          const up = Math.min(1, (under - UNDER_MS) / 300);
          const bob = Math.sin(now / 420 + noise(spot.y) * 9) * p * 1.5;
          const thrown = [...balls.values()].find((ball) => ball.by === player.id && now - (ball.landAt - BALL_MS) < 480);
          const clip: Action = thrown ? 'throw' : view.overAt ? 'wave' : 'swim';
          // Only the part above the water line shows.
          avatar(player.avatar, spot.x, spot.y + swimH * (0.3 + (1 - up) * 0.8) + bob, swimH, clip, thrown ? now - (thrown.landAt - BALL_MS) : now, spot.y);
          effectAt('foam', spot.x, spot.y, now + noise(spot.x) * 500, 1, true);
          tag(spot.x, spot.y - swimH * 0.92 + bob);
          continue;
        }
        const spot = whereIs(s, now);
        const moving = spot.done < 1;
        const lift = Math.sin(spot.done * Math.PI) * ARC[s.kind] * th;
        const [cracked, goneAt] = view.tiles[k.y * view.cols + k.x] ?? [0, 0];
        const doomed = !view.overAt && !moving && goneAt > 0 && now >= goneAt;
        const rock = s.kind === 'teeter' && moving ? Math.sin(spot.done * Math.PI) * 0.16 : 0;
        const stomp = k.stompAt && now - k.stompAt < STOMP_SHOW_MS ? (now - k.stompAt) / STOMP_SHOW_MS : 1;
        const age = now - s.since;
        if (!moving && !s.landed) {
          s.landed = true;
          if (s.kind === 'hop' || s.kind === 'leap') play(s.kind === 'leap' ? 'landing' : 'dust', spot.x, spot.y);
        }

        // Whose tile this is, before the character is drawn on it.
        const shadow = oval(tw * 0.27, th * 0.17, p * 1.4, player.color, 'rgb(27 13 60 / 0.4)');
        const across = shadow.width * (1 - lift / th / 3);
        stage.put(shadow, spot.x - across / 2, spot.y - shadow.height / 2, across, shadow.height);

        const action = clipFor({
          waiting: now < view.startsAt, over: view.overAt > 0, fell: k.fellAt > 0, stomping: stomp < 1, doomed, moving,
          kind: s.kind, dir: s.dir, shaky: goneAt > 0 || cracked === (view.cracks ?? CRACKS) - 1,
        });
        // One-shot clips run with the move; the rest loop, each skater a little out of step.
        const ms =
          action === 'hit' ? age
          : action === 'jump' && stomp < 1 ? stomp * duration(clips.jump)
          : action === 'jump' || action === 'hopLeft' || action === 'hopRight' ? spot.done * duration(clips[action])
          : now + noise(player.name.length) * 900;
        const [rx, ry] = ROCK[s.dir];
        const sink = doomed ? Math.min(1, (now - goneAt) / SINK_MS) * th * 0.25 : 0;
        avatar(player.avatar, spot.x + rx * rock * tw, spot.y + ry * rock * th - lift + sink, bodyH, action, ms);
        // Over the head, or under the feet when someone is on the tile above: never across a face.
        const taken = (dy: number) => actors.some((other) => !other.k.fellAt && other.k.x === k.x && other.k.y === k.y + dy);
        if (k.fellAt) continue;
        if (!taken(-1)) tag(spot.x, spot.y - bodyH * 1.12 - lift - raise);
        else if (!taken(1)) tag(spot.x, spot.y + th * 0.17 + h * 0.032);
      }
      for (const id of shown.keys()) if (!(id in view.skaters)) shown.delete(id);

      // ---------- snowballs, spray and words ----------
      for (const [n, ball] of balls) {
        const done = 1 - (ball.landAt - now) / BALL_MS;
        const to = at(ball.x, ball.y);
        if (done >= 1) {
          play('freeze', to.x, to.y - th * 0.1);
          balls.delete(n);
          continue;
        }
        const from = slot(ball.by);
        const x = from.x + (to.x - from.x) * done;
        const y = from.y - bodyH * 0.5 + (to.y - from.y + bodyH * 0.5) * done - Math.sin(done * Math.PI) * h * 0.2;
        snowball(x, y, unit);
      }
      for (const one of fx) if (one.above) effectAt(one.name, one.x, one.y, now - one.born, one.size);
      for (const draw of labels) draw();
      pops = pops.filter((pop) => now - pop.born < POP_MS);
      for (const pop of pops) {
        const age = (now - pop.born) / POP_MS;
        // They rise as far as the banner and stop under it.
        label(pop.text, pop.x, Math.max(pop.y - age * h * 0.07, Math.min(pop.y, h * POP_TOP)), h * POP_SIZE, pop.colour, undefined, 1 - age ** 3);
      }
      for (let i = 0; i < 40; i++) {
        const y = ((now / (9_000 + noise(i, 31) * 8_000) + noise(i, 32)) % 1) * h;
        stage.fill(0xffffff, noise(i, 33) * w + Math.sin(now / 1_300 + i) * 12, y, p * (i % 3 ? 1 : 2), p * (i % 3 ? 1 : 2));
      }
    },
  };

  /** The dusk laid over the water, from the far shore down to the near edge. */
  function dusk(): Texture {
    return stage.baked('dusk', 1, DUSK_ROWS, (g) => {
      const shade = g.createLinearGradient(0, 0, 0, DUSK_ROWS);
      shade.addColorStop(0, DUSK[0]);
      shade.addColorStop(1, DUSK[1]);
      g.fillStyle = shade;
      g.fillRect(0, 0, 1, DUSK_ROWS);
    });
  }

  /** An oval `rx` by `ry` outlined `line` thick in `stroke`, over `fill` if it has one, in a texture with room for the line. */
  function oval(rx: number, ry: number, line: number, stroke: string, fill?: string): Texture {
    return stage.baked(`oval:${rx}:${ry}:${line}:${stroke}:${fill}`, (rx + line) * 2, (ry + line) * 2, (g) => {
      g.beginPath();
      g.ellipse(rx + line, ry + line, rx, ry, 0, 0, Math.PI * 2);
      if (fill) {
        g.fillStyle = fill;
        g.fill();
      }
      g.strokeStyle = stroke;
      g.lineWidth = line;
      g.stroke();
    });
  }

  /** A character `height` tall with its feet at (x, y): only what is above `waterline`, if there is one. */
  function avatar(look: Avatar, x: number, y: number, height: number, action: Action, ms: number, waterline?: number) {
    const side = height / BODY;
    const top = y - side * FEET_Y;
    stage.put(stage.image(avatarCanvas(look, action, frameAt(clips[action], ms)), true), x - side / 2, top, side, side, {
      clip: waterline === undefined ? undefined : [x - side / 2, top, side, waterline - top],
    });
  }

  /** Draws the frame of an effect `age` ms in, centred on (x, y); nothing once a one-shot is over. */
  function effectAt(name: Effect, x: number, y: number, age: number, size: number, loop = false) {
    let left = loop ? age % effectMs(name) : age;
    const frame = effectClips[name].frames.findIndex(({ ms }) => (left -= ms) < 0);
    if (frame < 0) return;
    const side = CELL * unit * size;
    stage.put(stage.image(effectCanvas(name, frame), true), x - side / 2, y - side / 2, side, side);
  }

  function snowball(x: number, y: number, p: number) {
    for (const [grow, colour] of [[1, INK_FILL], [0, 0xffffff]] as const) {
      stage.fill(colour, x - p * (2 + grow), y - p * (1 + grow), p * (4 + grow * 2), p * (2 + grow * 2));
      stage.fill(colour, x - p * (1 + grow), y - p * (2 + grow), p * (2 + grow * 2), p * (4 + grow * 2));
    }
    stage.fill(0xb9a6f0, x, y + p, p, p);
  }

  /** Outlined words with their baseline's middle at (x, y), squeezed into `max` if they are wider. */
  function label(text: string, x: number, y: number, size: number, colour: string, max?: number, alpha?: number) {
    const font = `400 ${size}px Lilita, sans-serif`;
    measure.font = font;
    const width = Math.min(measure.measureText(text).width, max ?? Infinity);
    const pad = size * 0.3;
    const base = size * 1.15;
    const words = stage.baked(`label:${text}:${font}:${colour}:${width}`, width + pad * 2, size * 1.6, (g) => {
      g.font = font;
      g.textAlign = 'center';
      g.lineJoin = 'round';
      g.lineWidth = size * 0.3;
      g.strokeStyle = INK;
      g.strokeText(text, width / 2 + pad, base, max);
      g.fillStyle = colour;
      g.fillText(text, width / 2 + pad, base, max);
    });
    // Whole on the screen, however near the edge it belongs.
    const half = width / 2 + pad;
    x = Math.min(Math.max(x, half), stage.width - half);
    stage.put(words, x - half, y - base, words.width, words.height, { alpha });
  }
}
