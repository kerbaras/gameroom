import { avatarCanvas } from '@tapup/engine/client/avatar';
import { effectCanvas, itemCanvas } from '@tapup/engine/client/sprites';
import { CELL, X, Y, character, clips, duration, frameAt, type Action, type Avatar } from '@tapup/engine/avatar';
import { effectClips, itemClip, type Effect } from '@tapup/engine/sprites';
import type { Player } from '@tapup/shared/protocol';
import { STEP_MS, stepFlyer, type Flyer, type Mark } from './logic';
import { TILE, birds, fixtures, sheet, tile, type Bird, type Fixture, type Material, type Rect } from './sprites';

export interface SceneView {
  startsAt: number;
  runMs: number;
  t: number;
  course: Mark[];
  flyers: Record<string, Flyer>;
}

/** The scene is painted on a stage about this many pixels tall, then scaled up by a whole number so every sprite stays crisp. */
const STAGE_ROWS = 360;
/** Take-off ms that fit across the screen. */
const SCREEN_MS = 5_200;
/** How far from the left edge the last flyer flies, as a share of the width. */
const FLYER_X = 0.1;
/** Half a flyer's height, in course heights: gates are drawn this much wider than they score. */
const FLYER_HALF = 0.035;
/** Past this many players the score chips stack the name over the score, and stand taller. */
export const CHIP_ROW = 5;
/** The highest a name may be, as a share of the screen: just under the scores, one row of them or the taller chips. */
const SCORES = 0.115;
const TALL_SCORES = 0.165;
/** From the bottom of the screen to the floor, in stage pixels: a flyer down there skims the lake. */
const FLOOR = 23;
/** From the bottom of the screen to the rings a flyer leaves on the water: their widest clears the progress bar. */
const WATER = 16;
/** Where a flyer's middle sits in the avatar cell. */
const MIDDLE = [X, 42] as const;
const STAR = itemClip('sunStar');
const WINGS = itemClip('wings');
const TUMBLE_MS = 600;
const POP_MS = 900;
const PUFF_MS = 430;
/** How far ahead of the front flyer, in ms, a perched bird takes off. */
const STARTLE_MS = 1_150;
const FLEE_MS = 1_400;
/** Heights per second a flyer sinks at before it tucks into a dive, and at which it comes out of one. */
const DIVE_AT = 0.45;
const LEVEL_AT = 0.2;
const INK = '#1b0d3c';

/** The run is one evening over the same lake: each third has its own sky, ground, plants and bird. */
const LEGS: ReadonlyArray<{ sky: string; ground: Material; plants: readonly Fixture[]; bird: Bird }> = [
  { sky: 'sky-morning', ground: 'meadow', plants: ['bush', 'flower', 'mushroom'], bird: 'bluebird' },
  { sky: 'sky-sunset', ground: 'dunes', plants: ['cactus', 'palm', 'rock'], bird: 'gull' },
  { sky: 'sky-night', ground: 'frost', plants: ['snowPine', 'oreVein', 'lantern'], bird: 'bat' },
];
/** How long one sky takes to turn into the next. */
const DUSK_MS = 1_500;

interface Pop {
  text: string;
  colour: string;
  /** Whose it is: it rises from over their head, wherever they fly. */
  id: string;
  at: number;
}
/** An effect left in the air at (x, y) on the stage: it drifts back with the course. */
interface Burst {
  name: Effect;
  x: number;
  y: number;
  at: number;
}
interface Shown {
  y: number;
  score: number;
  bumps: number;
  action: Action;
  /** When `action` started, so every clip plays from its first frame. */
  since: number;
  puffAt: number;
  low: boolean;
  home: boolean;
}

/** A number in 0..1 that is always the same for the same `n`. */
const noise = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

const chests = new Map<string, readonly [number, number]>();
/** Where the wings go on one frame of an avatar. */
function chestOf(avatar: Avatar, action: Action, frame: number): readonly [number, number] {
  const key = `${avatar.animal}.${action}.${frame}`;
  let chest = chests.get(key);
  if (!chest) chests.set(key, (chest = character(avatar, action, frame).sockets.chest));
  return chest;
}

/** Draws the lake and its gates on a canvas. Flies the players on from the last view so they move every frame. */
export function createScene(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
  const stage = document.createElement('canvas');
  const p = stage.getContext('2d')!;
  const shown = new Map<string, Shown>();
  const caught = new Set<number>();
  let pops: Pop[] = [];
  let bursts: Burst[] = [];

  /** One cell of a sheet with its pivot at (x, y). */
  function cell(art: CanvasImageSource | undefined, [sx, sy, sw, sh]: Rect, [px, py]: readonly [number, number], x: number, y: number) {
    if (art) p.drawImage(art, sx, sy, sw, sh, Math.round(x) - px, Math.round(y) - py, sw, sh);
  }

  /** One of the console's effects, `ms` into it, centred on (x, y). Nothing once a one-shot is over. */
  function effect(name: Effect, ms: number, x: number, y: number) {
    const clip = effectClips[name];
    if (clip.loop || ms < duration(clip)) p.drawImage(effectCanvas(name, frameAt(clip, ms)), Math.round(x) - X, Math.round(y) - X);
  }

  /** The kit's lake, standing on the bottom edge. A wider screen gets its mirror image on both sides, a taller one more sky. */
  function backdrop(name: string, alpha: number, w: number, h: number) {
    const art = sheet(name);
    if (!art || alpha <= 0) return;
    const { naturalWidth: width, naturalHeight: height } = art;
    const left = Math.round((w - width) / 2);
    const top = h - height;
    p.globalAlpha = alpha;
    p.save();
    p.translate(left, 0);
    for (const mirrored of left > 0 ? [true, false] : [false]) {
      for (const at of mirrored ? [0, width * 2] : [0]) {
        p.save();
        p.translate(at, 0);
        if (mirrored) p.scale(-1, 1);
        if (top > 0) p.drawImage(art, 0, 0, 1, 1, 0, 0, width, top);
        p.drawImage(art, 0, top);
        p.restore();
      }
    }
    p.restore();
    p.globalAlpha = 1;
  }

  /** A block of ground `cols` tiles wide, built from its open end at `tip` to past the edge of the stage. `up` says it stands. */
  function block(material: Material, x: number, tip: number, end: number, cols: number, up: boolean, seed: number) {
    const art = sheet('terrain');
    if (!art) return;
    const rows = Math.ceil(Math.abs(end - tip) / TILE);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        // Only ground that stands ends in turf; what hangs goes on into the rock above it.
        const [north, south] = up ? [row > 0 ? 1 : 0, row < rows - 1 ? 1 : 0] : [1, row > 0 ? 1 : 0];
        const mask = north | (col < cols - 1 ? 2 : 0) | (south << 2) | (col > 0 ? 8 : 0);
        const y = up ? tip + row * TILE : tip - (row + 1) * TILE;
        const [sx, sy, sw, sh] = tile(material, Math.floor(noise(seed + row * 3.1 + col * 7.7) * 4), mask);
        p.drawImage(art, sx, sy, sw, sh, Math.round(x - (cols * TILE) / 2) + col * TILE, y, sw, sh);
      }
    }
  }

  /** A name or a score, on the screen itself: lettering stays as sharp as the TV can show it. */
  function label(text: string, x: number, y: number, px: number, fill: string) {
    g.lineWidth = px * 0.36;
    g.strokeStyle = INK;
    g.strokeText(text, x, y);
    g.fillStyle = fill;
    g.fillText(text, x, y);
  }

  return {
    draw(view: SceneView, players: Player[], now: number) {
      const ratio = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      const zoom = Math.max(1, Math.round(height / STAGE_ROWS));
      const w = Math.ceil(width / zoom);
      const h = Math.ceil(height / zoom);
      if (stage.width !== w || stage.height !== h) {
        stage.width = w;
        stage.height = h;
      }
      p.imageSmoothingEnabled = false;

      // The server flies in steps; carry on from its last one up to this frame.
      const t = Math.max(0, now - view.startsAt);
      const ahead = Math.min(t - view.t, 1_000);
      const flyers = Object.entries(view.flyers).map(([id, f]) => [id, { ...f }] as const);
      let stepped = view.t;
      for (; stepped + STEP_MS <= view.t + ahead; stepped += STEP_MS) for (const [, f] of flyers) stepFlyer(f, view.course, stepped);
      const rest = Math.max(0, view.t + ahead - stepped) / 1000;

      const ground = h - FLOOR;
      // At the ceiling there is still room for a name between the flyer and the scores.
      const scores = flyers.length > CHIP_ROW ? TALL_SCORES : SCORES;
      const top = h * (scores + 0.01) + 20;
      const px = w / SCREEN_MS;
      const last = w * FLYER_X;
      const toX = (at: number) => last + (at - t) * px;
      const toY = (y: number) => Math.round(ground - y * (ground - top));
      const legAt = (at: number) => LEGS[Math.min(LEGS.length - 1, Math.floor((at / view.runMs) * LEGS.length))]!;

      LEGS.forEach((leg, i) => backdrop(leg.sky, i === 0 ? 1 : Math.min(1, (t - (view.runMs * i) / LEGS.length) / DUSK_MS + 0.5), w, h));

      const finish = Math.round(toX(view.runMs));
      if (finish < w + TILE) {
        // The kit's chequered tile, from the top of the screen into the lake.
        const [sx, sy] = fixtures.cell('finish', 0);
        const art = sheet('fixtures');
        for (let y = 0; art && y < h; y += TILE) {
          p.drawImage(art, sx + fixtures.pivot[0] - TILE / 2, sy + fixtures.pivot[1] - TILE, TILE, TILE, finish, y, TILE, TILE);
        }
      }

      const front = Math.max(0, ...flyers.map(([, f]) => f.lead));
      const flocks: Array<() => void> = [];
      for (const [i, mark] of view.course.entries()) {
        const x = toX(mark.at);
        if (x < -120 || x > w + 160) continue;
        const { ground: material, plants, bird } = legAt(mark.at);
        if (mark.half > 0) {
          const low = toY(mark.y - mark.half - FLYER_HALF);
          const high = toY(mark.y + mark.half + FLYER_HALF);
          // A narrow tip on a broad foot, so the rock is widest where nobody should be.
          const foot = low + TILE * 2;
          block(material, x, high - TILE * 2, -TILE, 2, false, i);
          block(material, x, high, high - TILE * 2, 1, false, i + 0.3);
          if (foot < h) {
            for (const side of [-1, 1]) {
              const plant = plants[Math.floor(noise(i + side) * plants.length)]!;
              cell(sheet('fixtures'), fixtures.cell(plant, now + i * 170), fixtures.pivot, x + side * 24, foot + 1);
            }
          }
          block(material, x, foot, h, 2, true, i + 0.6);
          block(material, x, low, foot, 1, true, i + 0.9);

          // Something is sitting on every other spire until the pack comes too close.
          const fled = t - (mark.at - front - STARTLE_MS);
          if (i % 4 === 0 && fled < FLEE_MS) {
            const up = Math.max(0, fled);
            flocks.push(() =>
              cell(sheet('life'), birds.cell(bird, up ? 'flap' : 'idle', up || now + i * 400), birds.pivot, x + up * 0.24, low + 2 - up * 0.14 - (up * up) / 9_000),
            );
          }
        } else if (x > last || !caught.has(i)) {
          const y = toY(mark.y) + Math.round(Math.sin(now / 300 + i) * 2);
          p.drawImage(itemCanvas('sunStar', frameAt(STAR, now + i * 90)), Math.round(x) - CELL, y - CELL, CELL * 2, CELL * 2);
        }
      }
      for (const fly of flocks) fly();

      const drift = (at: number) => (t > 0 ? (now - at) * px : 0);
      const seen = new Set<string>();
      const names: Array<{ id: string; text: string; x: number; y: number; colour: string }> = [];
      const cast: Array<{ player: Player; x: number; y: number; action: Action; ms: number; tumble: number }> = [];
      for (const [id, f] of flyers) {
        const player = players.find((one) => one.id === id);
        if (!player) continue;
        seen.add(id);
        const x = Math.round(last + f.lead * px);
        const target = f.y + f.v * rest;
        let was = shown.get(id);
        if (!was) shown.set(id, (was = { y: target, score: f.score, bumps: f.bumps, action: 'glide', since: now, puffAt: 0, low: false, home: false }));
        // Ease toward the server's word so a late hold change bends the path instead of jumping it.
        was.y += (target - was.y) * 0.4;
        // Everyone hovers on the start, and settles out of it as the run begins.
        const hover = Math.max(0, 1 - t / 500) * Math.sin(now / 260 + f.lead) * 3;
        const y = toY(was.y) + Math.round(hover);

        if (f.score > was.score) {
          const star = f.next > 0 && view.course[f.next - 1]!.half === 0;
          if (star) caught.add(f.next - 1);
          pops.push({ text: `+${f.score - was.score}`, colour: player.color, id, at: now });
          bursts.push({ name: star ? 'burst' : 'spark', x: x + 8, y, at: now });
        }
        if (f.bumps > was.bumps) {
          pops.push({ text: 'Bonk!', colour: '#ffffff', id, at: now });
          bursts.push({ name: 'impact', x: x + 14, y, at: now });
        }
        was.score = f.score;
        was.bumps = f.bumps;
        const low = toY(was.y) + Y - MIDDLE[1] >= h - FLOOR + 4;
        if (low && !was.low) bursts.push({ name: 'splash', x, y: h - WATER, at: now });
        was.low = low;
        if (!was.home && t + f.lead >= view.runMs) {
          was.home = true;
          bursts.push({ name: 'confetti', x: x + 20, y: y - 20, at: now });
        }

        const sinceBump = f.bumpedAt >= 0 ? t - f.bumpedAt : TUMBLE_MS;
        const tumbling = sinceBump < TUMBLE_MS;
        const climbing = f.hold && t > 0 && !was.home;
        // Each flyer is its player's own character: it flaps while its phone is held, glides when let go and tucks into a dive.
        const diving = f.v < (was.action === 'dive' ? -LEVEL_AT : -DIVE_AT);
        const action: Action = tumbling ? 'hit' : was.home ? 'cheer' : climbing ? 'flap' : diving ? 'dive' : 'glide';
        if (action !== was.action) {
          was.action = action;
          was.since = now;
        }
        if (climbing && !tumbling && now - was.puffAt >= PUFF_MS) {
          was.puffAt = now;
          bursts.push({ name: 'dust', x: x - 14, y: y + 16, at: now });
        }
        cast.push({ player, x, y, action, ms: now - was.since, tumble: tumbling ? sinceBump : -1 });
        names.push({ id, text: player.name.length > 10 ? `${player.name.slice(0, 9)}…` : player.name, x, y, colour: player.color });
      }
      for (const id of shown.keys()) if (!seen.has(id)) shown.delete(id);

      bursts = bursts.filter((burst) => now - burst.at < duration(effectClips[burst.name]));
      // A hit, a splash and the confetti go over the flyers; the rest would hide their faces.
      const inFront = (burst: Burst) => burst.name === 'impact' || burst.name === 'splash' || burst.name === 'confetti';
      const play = (burst: Burst) => effect(burst.name, now - burst.at, burst.x - drift(burst.at), burst.y);
      bursts.filter((burst) => !inFront(burst)).forEach(play);

      for (const { player, x, y, action, ms, tumble } of cast) {
        const frame = frameAt(clips[action], ms);
        const [chestX, chestY] = chestOf(player.avatar, action, frame);
        // The wings beat while climbing, spread to glide and fold up in a dive.
        const wings = action === 'flap' || action === 'cheer' ? frameAt(WINGS, ms) : action === 'dive' ? 6 : 0;
        p.save();
        p.translate(x, y);
        // A tumble goes round in quarter turns, which keep the pixels square.
        if (tumble >= 0) p.rotate((Math.floor((tumble / TUMBLE_MS) * 4) * Math.PI) / 2);
        p.drawImage(itemCanvas('wings', wings), chestX - MIDDLE[0] - X, chestY - MIDDLE[1] - X);
        p.drawImage(avatarCanvas(player.avatar, action, frame), -MIDDLE[0], -MIDDLE[1]);
        p.restore();
        if (tumble >= 0) effect('stun', tumble, x, y - 22);
        if (shown.get(player.id)!.low) effect('ripple', now % duration(effectClips.ripple), x, h - WATER);
      }
      bursts.filter(inFront).forEach(play);

      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.imageSmoothingEnabled = false;
      g.drawImage(stage, 0, 0, w * zoom, h * zoom);

      const size = Math.max(14, height * 0.032);
      const font = (px: number) => `${px}px Lilita, "Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif`;
      g.font = font(size);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      // Labels that would run into each other are stacked: up from over the flyer, or down from under it once that
      // would reach the scores.
      const placed: Array<{ x: number; y: number; half: number; line: number }> = [];
      const place = (text: string, x: number, over: number, under: number, line: number, highest: number) => {
        const half = g.measureText(text).width / 2 + line * 0.3;
        const at = { x: Math.max(half, x), y: over, half, line };
        const taken = () => placed.some((other) => Math.abs(other.x - at.x) < other.half + half && Math.abs(other.y - at.y) < (other.line + line) / 2);
        while (at.y >= highest && taken()) at.y -= line;
        if (at.y < highest) for (at.y = under; taken(); ) at.y += line;
        placed.push(at);
        return at;
      };
      const highest = height * scores;
      for (const name of names.sort((a, b) => b.y - a.y || a.x - b.x)) {
        const at = place(name.text, name.x * zoom, (name.y - 30) * zoom, (name.y + 30) * zoom, size * 1.05, highest);
        label(name.text, at.x, at.y, size, name.colour);
      }

      const big = height * 0.045;
      const rise = height * 0.05;
      g.font = font(big);
      pops = pops.filter((pop) => now - pop.at < POP_MS);
      for (const pop of pops) {
        const from = names.find((name) => name.id === pop.id);
        if (!from) continue;
        const age = (now - pop.at) / POP_MS;
        const at = place(pop.text, from.x * zoom, (from.y - 42) * zoom, (from.y + 42) * zoom, big * 1.05, highest + rise);
        g.globalAlpha = 1 - age ** 3;
        label(pop.text, at.x, at.y - (at.y < from.y * zoom ? age * rise : 0), big, pop.colour);
        g.globalAlpha = 1;
      }
    },
  };
}
