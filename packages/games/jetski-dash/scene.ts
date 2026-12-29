import { avatarCanvas } from '../../engine/client/avatar';
import { CELL, clips, frameAt, type Action, type Avatar } from '../../engine/avatar';
import type { Player } from '../../shared/protocol';
import { buildCourse, KINDS, MAX_BEHIND_MS, RIGHT_BANK, SPIN_MS, STEP_MS, stepRace, type Mark, type Rider } from './logic';
import { sprite } from './sprites';

export interface SceneView {
  startsAt: number;
  runMs: number;
  t: number;
  seed: number;
  riders: Record<string, Rider>;
  /** Each rider's score once the line is crossed, in metres. */
  final: Record<string, number> | null;
}

/** Where the painted backdrop's horizon is, as a share of its height. */
const ART_HORIZON = 0.449;
/** Where the horizon sits on the screen, as a share of its height. */
const HORIZON = 0.36;
/** Where something `NEAR_MS` ahead of the camera touches the water, as a share of the screen height. */
const FRONT = 0.9;
/** The camera rides this far behind the leader, in course ms, so the whole pack is in shot. */
const LEAD_MS = MAX_BEHIND_MS + 420;
const NEAR_MS = 400;
/** How quickly things shrink with distance: larger is flatter. */
const DEPTH_MS = 1_700;
const FAR_MS = 11_000;
/** The bay's width where `NEAR_MS` ahead of the camera, in screen widths. */
const BAY = 1.1;
/** A jetski's drawn width, in bay widths. */
const SKI = 0.1;
/** Obstacles are drawn this much wider than they collide, foam included. */
const DRAWN = 1.25;
/** The least two riders side by side are drawn apart, in bay widths. */
const APART = SKI * 0.6;
const POP_MS = 900;
const INK = '#1b0d3c';
const TAU = Math.PI * 2;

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

/** Draws the bay from behind the pack. Rides the players on from the last view so they move every frame. */
export function createScene(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
  const hits = new Map<string, number>();
  const hulls = new Map<string, HTMLCanvasElement>();
  let pops: Pop[] = [];
  let course: Mark[] = [];
  let seed = -1;
  let camera = -1;

  /** The painted bay, scaled to cover the screen with its horizon on ours. */
  function backdrop(w: number, h: number) {
    const art = sprite('bay');
    g.fillStyle = '#5b3f93';
    g.fillRect(0, 0, w, h);
    if (!art) return;
    const scale = Math.max(
      w / art.naturalWidth,
      (h * HORIZON) / (art.naturalHeight * ART_HORIZON),
      (h * (1 - HORIZON)) / (art.naturalHeight * (1 - ART_HORIZON)),
    );
    const width = art.naturalWidth * scale;
    g.drawImage(art, (w - width) / 2, h * HORIZON - art.naturalHeight * ART_HORIZON * scale, width, art.naturalHeight * scale);
  }

  /** The jetski sprite with its white hull dyed the player's colour. */
  function hull(colour: string): HTMLCanvasElement | undefined {
    const art = sprite('jetski');
    if (!art) return undefined;
    let dyed = hulls.get(colour);
    if (!dyed) {
      dyed = document.createElement('canvas');
      dyed.width = art.naturalWidth;
      dyed.height = art.naturalHeight;
      const c = dyed.getContext('2d')!;
      c.drawImage(art, 0, 0);
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = colour;
      c.fillRect(0, 0, dyed.width, dyed.height);
      c.globalCompositeOperation = 'destination-in';
      c.drawImage(art, 0, 0);
      hulls.set(colour, dyed);
    }
    return dyed;
  }

  /** A sprite `width` wide standing on the water at (x, y). */
  function stand(name: string, x: number, y: number, width: number, sunk = 0.08) {
    const art = sprite(name);
    if (!art) return;
    const height = (width * art.naturalHeight) / art.naturalWidth;
    g.drawImage(art, x - width / 2, y - height * (1 - sunk), width, height);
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
      const ratio = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
      }
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (view.seed !== seed) {
        seed = view.seed;
        course = buildCourse(seed);
        camera = -1;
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
      const horizon = h * HORIZON;
      const size = (d: number) => DEPTH_MS / (d - camera + LEAD_MS + DEPTH_MS - NEAR_MS);
      const toY = (k: number) => horizon + (h * FRONT - horizon) * k;
      const toX = (x: number, k: number) => w / 2 + (x - 0.5) * w * BAY * k;
      const inShot = (d: number) => d - camera + LEAD_MS > 120 && d - camera + LEAD_MS < FAR_MS;
      /** Things fade in out of the haze at the horizon. */
      const haze = (d: number) => Math.min(1, (FAR_MS - (d - camera + LEAD_MS)) / 2_500);

      backdrop(w, h);

      // Foam streaks rushing past: the only thing that says how fast everyone is going.
      const GAP = 140;
      for (let d = Math.ceil((camera - LEAD_MS + 150) / GAP) * GAP; d < camera - LEAD_MS + FAR_MS; d += GAP) {
        const k = size(d);
        const k2 = size(d - 90 - 160 * k);
        const x = -0.25 + noise(d) * 1.5;
        g.globalAlpha = 0.5 * haze(d) * Math.min(1, k * 1.6);
        g.strokeStyle = noise(d + 0.5) < 0.7 ? '#ffffff' : '#ffe9a8';
        g.lineCap = 'round';
        g.lineWidth = Math.max(1, h * 0.007 * k);
        g.beginPath();
        g.moveTo(toX(x, k), toY(k));
        g.lineTo(toX(x, k2), toY(k2));
        g.stroke();
      }
      g.globalAlpha = 1;

      // The edges of the bay: a line of floats down each side.
      for (let d = Math.ceil((camera - LEAD_MS + 150) / 260) * 260; d < camera - LEAD_MS + FAR_MS; d += 260) {
        const k = size(d);
        g.globalAlpha = haze(d);
        for (const side of [0.005, 0.995]) {
          g.beginPath();
          g.arc(toX(side, k), toY(k), h * 0.016 * k, 0, TAU);
          g.fillStyle = Math.round(d / 260) % 2 ? '#ffffff' : '#ff5a7a';
          g.fill();
          g.lineWidth = h * 0.005 * k;
          g.strokeStyle = INK;
          g.stroke();
        }
      }
      g.globalAlpha = 1;

      if (inShot(view.runMs)) {
        const far = size(view.runMs + 160);
        const near = size(view.runMs);
        const COLS = 20;
        for (let row = 0; row < 2; row++) {
          const a = row ? size(view.runMs + 80) : far;
          const b = row ? near : size(view.runMs + 80);
          for (let col = 0; col < COLS; col++) {
            g.fillStyle = (row + col) % 2 ? '#ffffff' : INK;
            g.beginPath();
            g.moveTo(toX(col / COLS, a), toY(a));
            g.lineTo(toX((col + 1) / COLS, a), toY(a));
            g.lineTo(toX((col + 1) / COLS, b), toY(b));
            g.lineTo(toX(col / COLS, b), toY(b));
            g.fill();
          }
        }
      }

      // Far things first, so whatever is nearer the camera is drawn over them.
      const things: Array<{ d: number; draw: () => void }> = [];
      for (const [i, mark] of course.entries()) {
        if (!inShot(mark.at)) continue;
        things.push({
          d: mark.at,
          draw() {
            const k = size(mark.at);
            g.globalAlpha = haze(mark.at);
            const bob = Math.sin(now / 320 + i) * h * 0.004 * k;
            stand(KINDS[mark.kind]!, toX(mark.x, k), toY(k) + bob, mark.r * 2 * DRAWN * w * BAY * k);
            g.globalAlpha = 1;
          },
        });
      }
      // Riders pass through each other, so those side by side are nudged apart on screen to keep everyone in view.
      const shown = new Map<Rider, number>();
      const abreast = [...riders].map(([, f]) => f).sort((a, b) => a.x - b.x);
      const beside = (a: Rider, b: Rider) => Math.abs(along(a) - along(b)) < 300;
      for (const f of abreast) shown.set(f, f.x + (f.v * Math.min(rest, STEP_MS)) / 1000);
      for (let i = 1; i < abreast.length; i++) {
        const [a, b] = [abreast[i - 1]!, abreast[i]!];
        if (beside(a, b)) shown.set(b, Math.max(shown.get(b)!, shown.get(a)! + APART));
      }
      for (let i = abreast.length - 1; i >= 0; i--) {
        const [a, b] = [abreast[i]!, abreast[i + 1]];
        shown.set(a, Math.min(shown.get(a)!, b && beside(a, b) ? shown.get(b)! - APART : RIGHT_BANK));
      }
      const seen = new Set<string>();
      for (const [id, f] of riders) {
        const player = players.find((p) => p.id === id);
        if (!player) continue;
        seen.add(id);
        const d = along(f);
        things.push({
          d,
          draw() {
            const k = size(d);
            const x = toX(shown.get(f)!, k);
            const y = toY(k) + (t === 0 ? 0 : Math.sin(now / 70 + f.x * 40) * h * 0.004 * k);
            const width = SKI * w * BAY * k;
            const spin = raced < f.spinUntil;
            const was = hits.get(id) ?? 0;
            if (f.hits > was) pops.push({ text: 'Splash!', x, y: y - width * 1.9, at: now });
            hits.set(id, f.hits);

            // The wake trails toward the camera, swept to the side the jetski is leaving.
            if (t > 0 && !spin) {
              const tail = y + width * 1.9;
              const sweep = -f.v * width * 2.4;
              const foam = g.createLinearGradient(0, y, 0, tail);
              foam.addColorStop(0, 'rgb(255 255 255 / 0.85)');
              foam.addColorStop(1, 'rgb(255 255 255 / 0)');
              g.fillStyle = foam;
              g.beginPath();
              g.moveTo(x - width * 0.28, y);
              g.quadraticCurveTo(x - width * 0.4 + sweep * 0.3, y + width * 0.8, x - width * 0.75 + sweep, tail);
              g.lineTo(x + width * 0.75 + sweep, tail);
              g.quadraticCurveTo(x + width * 0.4 + sweep * 0.3, y + width * 0.8, x + width * 0.28, y);
              g.fill();
              // Spray kicked up either side of the hull.
              g.fillStyle = '#ffffff';
              for (let i = 0; i < 6; i++) {
                const age = (((now / 260 + i / 6 + noise(i)) % 1) + 1) % 1;
                const out = (i % 2 ? 1 : -1) * width * (0.42 + age * 0.5);
                g.globalAlpha = 0.9 * (1 - age);
                g.beginPath();
                g.arc(x + out + sweep * age * 0.4, y - width * 0.12 + age * width * 0.9 - Math.sin(age * Math.PI) * width * 0.35, width * (0.11 - age * 0.05), 0, TAU);
                g.fill();
              }
              g.globalAlpha = 1;
            }
            g.save();
            // Banks into the turn from the waterline; a hit spins it right round its middle, so it stays in shot.
            const pivot = spin ? width * 0.6 : 0;
            g.translate(x, y - pivot);
            g.rotate(spin ? (1 - (f.spinUntil - raced) / SPIN_MS) * TAU : f.v * 0.45);
            g.translate(0, pivot);
            const ski = hull(player.color);
            if (ski) {
              const height = (width * ski.height) / ski.width;
              g.drawImage(ski, -width / 2, -height * 0.86, width, height);
            }
            // Each rider is its player's own character, seen from behind at the handlebars.
            const action: Action = view.final && f.d >= view.runMs ? 'win' : spin ? 'hit' : 'runBack';
            const side = width * 1.3;
            g.imageSmoothingEnabled = false;
            g.drawImage(avatarCanvas(player.avatar as Avatar, action, action === 'runBack' ? 0 : frameAt(clips[action], now)), -side / 2, -width * 0.34 - side * (60 / CELL), side, side);
            g.imageSmoothingEnabled = true;
            g.restore();
            if (spin) stand('splash', x, y + width * 0.35, width * 1.9, 0);
            label(player.name, x, y - width * 1.2 - h * 0.02, Math.max(h * 0.028, h * 0.038 * k), player.color);
          },
        });
      }
      for (const id of hits.keys()) if (!seen.has(id)) hits.delete(id);
      things.sort((a, b) => b.d - a.d).forEach((thing) => thing.draw());

      pops = pops.filter((pop) => now - pop.at < POP_MS);
      for (const pop of pops) {
        const age = (now - pop.at) / POP_MS;
        g.globalAlpha = 1 - age * age;
        label(pop.text, pop.x, pop.y - age * h * 0.06, h * 0.05, '#ffffff');
        g.globalAlpha = 1;
      }
    },
  };
}
