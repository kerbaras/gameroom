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
const PLANE_COLOURS = ['Red', 'Blue', 'Green', 'Yellow'];
const INK = '#2b1b4a';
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

/** Draws the canyon on a canvas. Flies the planes on from the last view so they move every frame. */
export function createScene(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
  const shown = new Map<string, Shown>();
  let pops: Pop[] = [];

  function tile(image: HTMLImageElement, top: number, height: number, shift: number, w: number) {
    const width = (image.naturalWidth / image.naturalHeight) * height;
    for (let x = -(((shift % width) + width) % width); x < w; x += width - 1) g.drawImage(image, x, top, width, height);
  }

  function backdrop(w: number, h: number, ground: number, t: number) {
    const art = sprite('background');
    if (art) return tile(art, 0, ground, t * (w / SCREEN_MS) * 0.25, w);

    const sky = g.createLinearGradient(0, 0, 0, ground);
    sky.addColorStop(0, '#1e9bff');
    sky.addColorStop(0.55, '#6fe3ff');
    sky.addColorStop(1, '#fff3a6');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, ground);

    g.fillStyle = '#fff9c4';
    g.beginPath();
    g.arc(w * 0.82, h * 0.24, h * 0.09, 0, TAU);
    g.fill();
    g.fillStyle = 'rgb(255 249 196 / 0.35)';
    g.beginPath();
    g.arc(w * 0.82, h * 0.24, h * 0.14, 0, TAU);
    g.fill();

    // Clouds drift slowest, then two rows of hills.
    g.fillStyle = '#ffffff';
    const lap = w * 1.4;
    for (let i = 0; i < 7; i++) {
      const x = ((((i * lap) / 7 + noise(i) * w * 0.1 - t * (w / SCREEN_MS) * 0.12) % lap) + lap) % lap - w * 0.2;
      const y = h * (0.14 + noise(i + 20) * 0.34);
      const r = h * (0.035 + noise(i + 40) * 0.03);
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.arc(x + r * 1.1, y - r * 0.45, r * 1.25, 0, TAU);
      g.arc(x + r * 2.3, y, r * 0.95, 0, TAU);
      g.rect(x, y, r * 2.3, r);
      g.fill();
    }
    for (const [colour, speed, base, swell] of [
      ['#35c9a5', 0.25, 0.3, 0.1],
      ['#1fae6b', 0.5, 0.17, 0.07],
    ] as const) {
      const shift = (t * (w / SCREEN_MS) * speed) / w;
      g.fillStyle = colour;
      g.beginPath();
      g.moveTo(0, ground);
      for (let x = 0; x <= w + 8; x += 8) {
        const a = (x / w + shift) * TAU;
        g.lineTo(x, ground - h * (base + swell * (Math.sin(a * 1.5) * 0.6 + Math.sin(a * 3.7 + 1) * 0.4)));
      }
      g.lineTo(w, ground);
      g.fill();
    }
  }

  function floor(w: number, h: number, ground: number, t: number) {
    const shift = t * (w / SCREEN_MS);
    const art = sprite('groundGrass');
    if (art) return tile(art, ground - (h - ground) * 0.25, (h - ground) * 1.25, shift, w);
    g.fillStyle = '#c9712f';
    g.fillRect(0, ground, w, h - ground);
    g.fillStyle = '#a85a22';
    const stripe = w * 0.05;
    for (let x = -(shift % stripe) - stripe; x < w + stripe; x += stripe) {
      g.beginPath();
      g.moveTo(x, h);
      g.lineTo(x + stripe * 0.5, h);
      g.lineTo(x + stripe, ground);
      g.lineTo(x + stripe * 0.5, ground);
      g.fill();
    }
    g.fillStyle = '#7be04b';
    g.fillRect(0, ground, w, (h - ground) * 0.32);
    g.fillStyle = '#3fb52e';
    g.fillRect(0, ground + (h - ground) * 0.32, w, (h - ground) * 0.1);
  }

  /** One half of a gate: a spire from `from` (its wide end, off-screen side) to its tip at `tip`. */
  function spire(x: number, from: number, tip: number, width: number, seed: number) {
    const art = sprite(tip < from ? 'rockGrass' : 'rockGrassDown');
    if (art) return g.drawImage(art, x - width / 2, Math.min(from, tip), width, Math.abs(from - tip));
    const lean = (noise(seed) - 0.5) * width * 0.3;
    const cap = tip + (from - tip) * 0.16;
    g.lineJoin = 'round';
    g.lineWidth = width * 0.05;
    g.strokeStyle = INK;
    g.fillStyle = '#ff9838';
    g.beginPath();
    g.moveTo(x - width / 2, from);
    g.lineTo(x - width * 0.16 + lean, tip);
    g.lineTo(x + width * 0.16 + lean, tip);
    g.lineTo(x + width / 2, from);
    g.closePath();
    g.fill();
    g.stroke();
    // The shaded side, then a bright cap at the tip so the opening reads from across the room.
    g.fillStyle = '#e0641f';
    g.beginPath();
    g.moveTo(x + width / 2, from);
    g.lineTo(x + width * 0.16 + lean, tip);
    g.lineTo(x + lean * 0.6, tip + (from - tip) * 0.5);
    g.lineTo(x + width * 0.12, from);
    g.fill();
    g.fillStyle = '#fff36b';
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

  function star(x: number, y: number, r: number, spin: number) {
    const art = sprite('starGold');
    if (art) return g.drawImage(art, x - r, y - r, r * 2, r * 2);
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = spin + (i * TAU) / 10 - Math.PI / 2;
      const reach = i % 2 ? r * 0.48 : r;
      g.lineTo(x + Math.cos(a) * reach, y + Math.sin(a) * reach);
    }
    g.closePath();
    g.fillStyle = '#ffd500';
    g.strokeStyle = INK;
    g.lineWidth = r * 0.16;
    g.lineJoin = 'round';
    g.fill();
    g.stroke();
    g.fillStyle = '#fff7a8';
    g.beginPath();
    g.arc(x - r * 0.15, y - r * 0.15, r * 0.22, 0, TAU);
    g.fill();
  }

  /** A plane `size` tall, nose to the right, centred on the origin. */
  function plane(colour: string, index: number, size: number, clock: number) {
    const frame = sprite(`plane${PLANE_COLOURS[index % PLANE_COLOURS.length]}${1 + (Math.floor(clock / 60) % 3)}`);
    if (frame) {
      const width = (frame.naturalWidth / frame.naturalHeight) * size;
      return g.drawImage(frame, -width / 2, -size / 2, width, size);
    }
    const r = size / 2;
    g.lineJoin = 'round';
    g.lineWidth = size * 0.07;
    g.strokeStyle = INK;
    // tail fin
    g.fillStyle = colour;
    g.beginPath();
    g.moveTo(-r * 1.25, -r * 0.1);
    g.lineTo(-r * 1.7, -r * 1.05);
    g.lineTo(-r * 1.05, -r * 0.95);
    g.lineTo(-r * 0.55, -r * 0.3);
    g.closePath();
    g.fill();
    g.stroke();
    // body
    g.beginPath();
    g.ellipse(0, 0, r * 1.45, r * 0.78, 0, 0, TAU);
    g.fill();
    g.stroke();
    g.fillStyle = 'rgb(255 255 255 / 0.3)';
    g.beginPath();
    g.ellipse(-r * 0.1, -r * 0.3, r * 1.05, r * 0.28, 0, 0, TAU);
    g.fill();
    // cockpit
    g.fillStyle = '#c8f6ff';
    g.beginPath();
    g.ellipse(r * 0.45, -r * 0.42, r * 0.42, r * 0.34, -0.2, Math.PI, TAU);
    g.closePath();
    g.fill();
    g.stroke();
    // wing
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.ellipse(-r * 0.1, r * 0.22, r * 0.72, r * 0.24, 0.12, 0, TAU);
    g.fill();
    g.stroke();
    // nose and propeller
    g.fillStyle = INK;
    g.beginPath();
    g.ellipse(r * 1.45, 0, r * 0.16, r * 0.3, 0, 0, TAU);
    g.fill();
    g.fillStyle = 'rgb(43 27 74 / 0.55)';
    g.beginPath();
    g.ellipse(r * 1.62, 0, r * 0.09, r * (0.35 + 0.6 * Math.abs(Math.sin(clock / 28))), 0, 0, TAU);
    g.fill();
  }

  function puff(x: number, y: number, r: number, alpha: number) {
    g.globalAlpha = alpha;
    const art = sprite('puffLarge');
    if (art) g.drawImage(art, x - r, y - r, r * 2, r * 2);
    else {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  function label(text: string, x: number, y: number, px: number, fill: string) {
    g.font = `900 ${px}px ui-rounded, "Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = px * 0.3;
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

      const ground = h * 0.9;
      const top = h * 0.13;
      const px = w / SCREEN_MS;
      const toY = (y: number) => ground - y * (ground - top);
      // Drawn a little larger than they collide, so a near miss on screen is a pass.
      const size = PLANE_HALF * 2.6 * (ground - top);

      backdrop(w, h, ground, t);

      const finish = w * PLANE_X + (view.runMs - t) * px;
      if (finish < w) {
        const cell = (ground - top) / 14;
        for (let row = 0; row * cell < ground; row++) {
          for (let col = 0; col < 2; col++) {
            g.fillStyle = (row + col) % 2 ? '#ffffff' : INK;
            g.fillRect(finish + col * cell, row * cell, cell, Math.min(cell, ground - row * cell));
          }
        }
      }

      for (const [i, mark] of view.course.entries()) {
        const x = w * PLANE_X + (mark.at - t) * px;
        if (x < -w * 0.1 || x > w * 1.1) continue;
        if (mark.half > 0) {
          spire(x, ground + h * 0.02, toY(mark.y - mark.half - PLANE_HALF), w * 0.085, i);
          spire(x, -h * 0.02, toY(mark.y + mark.half + PLANE_HALF), w * 0.085, i + 0.5);
        } else if (x > w * PLANE_X) {
          star(x, toY(mark.y) + Math.sin(now / 300 + i) * h * 0.006, size * 0.55, Math.sin(now / 500 + i) * 0.25);
        }
      }

      floor(w, h, ground, t);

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
        const tumble = f.bumpedAt >= 0 && t - f.bumpedAt < TUMBLE_MS ? (t - f.bumpedAt) / TUMBLE_MS : 1;
        g.save();
        g.translate(x, y + (t === 0 ? Math.sin(now / 260 + f.lead) * size * 0.12 : 0));
        g.rotate(-f.v * 0.7 + (1 - tumble) * TAU);
        if (tumble < 1 && Math.floor(tumble * 8) % 2) g.globalAlpha = 0.45;
        plane(player.color, players.indexOf(player), size, now);
        g.restore();
        label(`${player.glyph} ${player.name}`, x, y - size * 1.05, h * 0.026, player.color);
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
