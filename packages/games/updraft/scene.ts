import { avatarCanvas } from '../../engine/client/avatar';
import { CELL, clips, frameAt, type Action, type Avatar } from '../../engine/avatar';
import type { Player } from '../../shared/protocol';
import { STEP_MS, stepFlyer, type Flyer, type Mark } from './logic';
import { sprite } from './sprites';

export interface SceneView {
  startsAt: number;
  runMs: number;
  t: number;
  course: Mark[];
  flyers: Record<string, Flyer>;
}

/** Take-off ms that fit across the screen. */
const SCREEN_MS = 5_200;
/** How far from the left edge the last plane flies, as a share of the width. */
const PLANE_X = 0.1;
/** Half a plane's height, in course heights: gates are drawn this much wider than they score. */
const PLANE_HALF = 0.035;
const TUMBLE_MS = 600;
const POP_MS = 900;
/** Heights per second a flyer must be sinking at before it tucks into a dive. */
const DIVE_SPEED = 0.3;
/** Where a flyer's middle sits in the avatar cell, as a share of the cell: the cell's feet are at (36, 60). */
const MIDDLE_X = 36 / CELL;
const MIDDLE_Y = 42 / CELL;
/** The avatar cell's side, in flyer sizes: the character fills about half of the cell. */
const CELL_SIZE = 3.3;
const INK = '#1b0d3c';
const TAU = Math.PI * 2;

interface Pop {
  text: string;
  colour: string;
  x: number;
  y: number;
  at: number;
}
interface Shown {
  y: number;
  score: number;
  bumps: number;
}

/** A number in 0..1 that is always the same for the same `n`. */
const noise = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

/** Draws the sky and its gates on a canvas. Flies the players on from the last view so they move every frame. */
export function createScene(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
  const shown = new Map<string, Shown>();
  let pops: Pop[] = [];

  /** The painted sky, scaled to cover the screen. */
  function backdrop(w: number, h: number) {
    const art = sprite('background');
    if (!art) return;
    const scale = Math.max(w / art.naturalWidth, h / art.naturalHeight);
    const width = art.naturalWidth * scale;
    const height = art.naturalHeight * scale;
    g.drawImage(art, (w - width) / 2, h - height, width, height);
  }

  /** One half of a gate: a spire from `from` (its wide end, off-screen side) to its tip at `tip`. */
  function spire(x: number, from: number, tip: number, width: number, seed: number) {
    const lean = (noise(seed) - 0.5) * width * 0.3;
    const cap = tip + (from - tip) * 0.16;
    g.lineJoin = 'round';
    g.lineWidth = width * 0.05;
    g.strokeStyle = INK;
    g.fillStyle = '#d9783a';
    g.beginPath();
    g.moveTo(x - width / 2, from);
    g.lineTo(x - width * 0.16 + lean, tip);
    g.lineTo(x + width * 0.16 + lean, tip);
    g.lineTo(x + width / 2, from);
    g.closePath();
    g.fill();
    g.stroke();
    // The shaded side, then a bright cap at the tip (grass on the ones that stand up) so the opening reads from across the room.
    g.fillStyle = '#a9522a';
    g.beginPath();
    g.moveTo(x + width / 2, from);
    g.lineTo(x + width * 0.16 + lean, tip);
    g.lineTo(x + lean * 0.6, tip + (from - tip) * 0.5);
    g.lineTo(x + width * 0.12, from);
    g.fill();
    g.fillStyle = tip < from ? '#8ee03c' : '#ffd98a';
    g.beginPath();
    g.moveTo(x - width * 0.16 + lean, tip);
    g.lineTo(x + width * 0.16 + lean, tip);
    g.lineTo(x + width * 0.21 + lean * 0.8, cap);
    g.lineTo(x + lean * 0.9, cap - (from - tip) * 0.05);
    g.lineTo(x - width * 0.21 + lean * 0.8, cap);
    g.closePath();
    g.fill();
    g.stroke();
  }

  function star(x: number, y: number, r: number, tilt: number) {
    const art = sprite('star');
    if (!art) return;
    g.save();
    g.translate(x, y);
    g.rotate(tilt);
    g.drawImage(art, -r, -r, r * 2, r * 2);
    g.restore();
  }

  /** A player's avatar as a flyer `size` tall, centred on the origin, `ms` into `action`. */
  function flyer(avatar: Avatar, size: number, action: Action, ms: number) {
    const side = size * CELL_SIZE;
    g.imageSmoothingEnabled = false;
    g.drawImage(avatarCanvas(avatar, action, frameAt(clips[action], ms)), -side * MIDDLE_X, -side * MIDDLE_Y, side, side);
    g.imageSmoothingEnabled = true;
  }

  function puff(x: number, y: number, r: number, alpha: number) {
    const art = sprite('puff');
    if (!art) return;
    g.globalAlpha = alpha;
    g.drawImage(art, x - r, y - r, r * 2, (r * 2 * art.naturalHeight) / art.naturalWidth);
    g.globalAlpha = 1;
  }

  function label(text: string, x: number, y: number, px: number, fill: string) {
    g.font = `${px}px Lilita, "Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = px * 0.36;
    g.strokeStyle = INK;
    g.strokeText(text, x, y);
    g.fillStyle = fill;
    g.fillText(text, x, y);
  }

  return {
    draw(view: SceneView, players: Player[], now: number) {
      const scale = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
      }
      g.setTransform(scale, 0, 0, scale, 0, 0);

      // The server flies in steps; carry on from its last one up to this frame.
      const t = Math.max(0, now - view.startsAt);
      const ahead = Math.min(t - view.t, 1_000);
      const flyers = Object.entries(view.flyers).map(([id, f]) => [id, { ...f }] as const);
      let stepped = view.t;
      for (; stepped + STEP_MS <= view.t + ahead; stepped += STEP_MS) for (const [, f] of flyers) stepFlyer(f, view.course, stepped);
      const rest = Math.max(0, view.t + ahead - stepped) / 1000;

      const ground = h * 0.97;
      const top = h * 0.13;
      const px = w / SCREEN_MS;
      const toY = (y: number) => ground - y * (ground - top);
      // Drawn a little larger than they collide, so a near miss on screen is a pass.
      const size = PLANE_HALF * 2.6 * (ground - top);

      backdrop(w, h);

      const finish = w * PLANE_X + (view.runMs - t) * px;
      if (finish < w) {
        const cell = (ground - top) / 14;
        for (let row = 0; row * cell < h; row++) {
          for (let col = 0; col < 2; col++) {
            g.fillStyle = (row + col) % 2 ? '#ffffff' : INK;
            g.fillRect(finish + col * cell, row * cell, cell, cell);
          }
        }
      }

      for (const [i, mark] of view.course.entries()) {
        const x = w * PLANE_X + (mark.at - t) * px;
        if (x < -w * 0.1 || x > w * 1.1) continue;
        if (mark.half > 0) {
          spire(x, h * 1.02, toY(mark.y - mark.half - PLANE_HALF), w * 0.085, i);
          spire(x, -h * 0.02, toY(mark.y + mark.half + PLANE_HALF), w * 0.085, i + 0.5);
        } else if (x > w * PLANE_X) {
          star(x, toY(mark.y) + Math.sin(now / 300 + i) * h * 0.006, size * 0.55, Math.sin(now / 500 + i) * 0.25);
        }
      }

      const seen = new Set<string>();
      for (const [id, f] of flyers) {
        const player = players.find((p) => p.id === id);
        if (!player) continue;
        seen.add(id);
        const x = w * PLANE_X + f.lead * px;
        const target = toY(f.y + f.v * rest);
        const was = shown.get(id);
        // Ease toward the server's word so a late hold change bends the path instead of jumping it.
        const y = was ? was.y + (target - was.y) * 0.4 : target;
        if (was && f.score > was.score) pops.push({ text: `+${f.score - was.score}`, colour: player.color, x, y: y - size, at: now });
        if (was && f.bumps > was.bumps) pops.push({ text: 'Bonk!', colour: '#ffffff', x, y: y - size, at: now });
        shown.set(id, { y, score: f.score, bumps: f.bumps });

        if (f.hold && t > 0) {
          for (let i = 0; i < 4; i++) {
            const age = ((now / 90 + i * 0.25 + noise(f.lead)) % 1 + 1) % 1;
            puff(x - size * (1.3 + age * 1.6), y + size * (0.15 + age * 0.5), size * (0.12 + age * 0.2), 0.8 * (1 - age));
          }
        }
        const sinceBump = f.bumpedAt >= 0 ? t - f.bumpedAt : TUMBLE_MS;
        const tumble = Math.min(1, sinceBump / TUMBLE_MS);
        // Each flyer is its player's own character: it flaps while its phone is held, glides when let go and tucks into a dive.
        const action: Action = tumble < 1 ? 'hit' : f.hold && t > 0 ? 'flap' : f.v < -DIVE_SPEED ? 'dive' : 'glide';
        g.save();
        g.translate(x, y + (t === 0 ? Math.sin(now / 260 + f.lead) * size * 0.12 : 0));
        g.rotate(-f.v * 0.5 + (1 - tumble) * TAU);
        if (tumble < 1 && Math.floor(tumble * 8) % 2) g.globalAlpha = 0.45;
        flyer(player.avatar, size, action, tumble < 1 ? sinceBump : now + f.lead);
        g.restore();
        label(player.name, x, y - size * 1.2, h * 0.03, player.color);
      }
      for (const id of shown.keys()) if (!seen.has(id)) shown.delete(id);

      pops = pops.filter((pop) => now - pop.at < POP_MS);
      for (const pop of pops) {
        const age = (now - pop.at) / POP_MS;
        g.globalAlpha = 1 - age * age;
        label(pop.text, pop.x, pop.y - age * h * 0.06, h * 0.045, pop.colour);
        g.globalAlpha = 1;
      }
    },
  };
}
