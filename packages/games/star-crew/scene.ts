import { avatarCanvas } from '../../engine/client/avatar';
import { CELL, clips, frameAt } from '../../engine/avatar';
import type { Player } from '../../shared/protocol';
import { BARREL, PIVOT, RADIUS, SHIELD_MS, SKY_H, SKY_W, moveFoe, moveShip, type Flash } from './logic';

export interface SceneShip {
  x: number;
  y: number;
  a: number;
  dx: number;
  dy: number;
  rot: number;
  score: number;
  hitAt: number;
  firedAt: number;
  crew: string[];
}
export interface SceneView {
  startsAt: number;
  t: number;
  ships: SceneShip[];
  /** id, kind, x, y, vx, vy, hp */
  foes: number[][];
  /** id, x, y, vx, vy, ship */
  bolts: number[][];
  flashes: Flash[];
}

const INK = '#1b0d3c';
const TAU = Math.PI * 2;
/** Hull, shade and light for each ship, from the console's own player colours. */
export const LIVERY = [
  ['#ff9535', '#f35427', '#ffcc57'],
  ['#36e6ce', '#119fae', '#95fff1'],
] as const;
const FLASH_MS = 700;
/** The view is flown on by at most this much: past it the server has gone quiet and the sky waits. */
const AHEAD_MS = 400;

/** A number in 0..1 that is always the same for the same `n`. */
const noise = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

/** Draws the battle on a canvas. Flies everything on from the last view so it moves every frame. */
export function createScene(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
  /** Where each ship is drawn: it eases to where the server says, so a late correction slides instead of jumping. */
  const shown: Array<{ x: number; y: number; a: number }> = [];
  let last = 0;
  /** Canvas px per sky unit, and the sky's top-left corner. */
  let u = 1, ox = 0, oy = 0;

  const outlined = (fill: string, width = 0.07) => {
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = width;
    g.strokeStyle = INK;
    g.lineJoin = 'round';
    g.stroke();
  };
  const blob = (points: number[][]) => {
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.lineTo(x!, y!) : g.moveTo(x!, y!)));
    g.closePath();
  };
  const disc = (x: number, y: number, r: number, ry = r) => {
    g.beginPath();
    g.ellipse(x, y, r, ry, 0, 0, TAU);
  };

  function backdrop(w: number, h: number, ms: number) {
    const dusk = g.createLinearGradient(0, 0, 0, h);
    dusk.addColorStop(0, '#1b0d3c');
    dusk.addColorStop(0.45, '#4a1f86');
    dusk.addColorStop(0.78, '#c2378f');
    dusk.addColorStop(1, '#ff8a4c');
    g.fillStyle = dusk;
    g.fillRect(0, 0, w, h);
    // Three layers of square stars drifting past at different speeds.
    for (let i = 0; i < 90; i++) {
      const layer = i % 3;
      const size = Math.max(2, Math.round((0.035 + layer * 0.03) * u));
      const x = (((noise(i) * w - (ms / 1000) * (0.25 + layer * 0.4) * u) % w) + w) % w;
      g.globalAlpha = 0.45 + 0.25 * layer + 0.2 * Math.sin(ms / 400 + i);
      g.fillStyle = i % 7 === 0 ? '#ffdf4d' : i % 5 === 0 ? '#57f5ce' : '#fff';
      g.fillRect(Math.round(x), Math.round(noise(i + 200) * h * 0.86), size, size);
    }
    g.globalAlpha = 1;
    // A ringed planet low on the right and a moon up on the left, both barely moving.
    g.save();
    g.translate(w - 3.1 * u - ((ms / 1000) * 0.02 * u) % u, h - 1.5 * u);
    g.scale(u, u);
    disc(0, 0, 1.55);
    outlined('#ff5d8f', 0.09);
    g.save();
    g.clip();
    g.fillStyle = '#c42d78';
    disc(0.5, 0.55, 1.6);
    g.fill();
    g.fillStyle = '#ffa2b8';
    g.fillRect(-1.6, -0.75, 3.2, 0.2);
    g.fillRect(-1.6, -0.2, 3.2, 0.12);
    g.restore();
    g.beginPath();
    g.ellipse(0, 0.1, 2.5, 0.42, -0.22, 0.12, Math.PI - 0.12);
    g.lineWidth = 0.3;
    g.strokeStyle = INK;
    g.stroke();
    g.lineWidth = 0.16;
    g.strokeStyle = '#ffdf4d';
    g.stroke();
    g.restore();
    g.save();
    g.translate(2.2 * u, 1.5 * u);
    g.scale(u, u);
    disc(0, 0, 0.55);
    outlined('#c9b9ff', 0.08);
    g.fillStyle = '#8961e7';
    for (const [x, y, r] of [[-0.18, -0.12, 0.13], [0.2, 0.12, 0.1], [-0.02, 0.28, 0.07]]) {
      disc(x!, y!, r!);
      g.fill();
    }
    g.restore();
  }

  /** Each foe is drawn around the origin, one unit to a sky unit, facing left. */
  function foe(kind: number, r: number, hp: number, ms: number, seed: number) {
    const bob = Math.sin(ms / 160 + seed);
    if (kind === 0) {
      // A round bug: wings that beat, two feelers, one big eye.
      for (const side of [-1, 1]) {
        blob([[0.1, side * 0.2], [0.55 + 0.08 * bob, side * (0.75 + 0.12 * bob)], [0.75, side * 0.2]].map(([x, y]) => [x! * r * 1.6, y! * r * 1.6]));
        outlined('#95fff1');
      }
      disc(0, 0, r);
      outlined('#64ec70');
      g.fillStyle = '#13ac63';
      g.beginPath();
      g.arc(0, 0, r - 0.03, 0.25, Math.PI - 0.6);
      g.fill();
      disc(-r * 0.3, -r * 0.1, r * 0.48);
      outlined('#fff', 0.05);
      disc(-r * 0.45, -r * 0.08, r * 0.2);
      g.fillStyle = INK;
      g.fill();
    } else if (kind === 1) {
      // A tank: an armoured saucer with one light for each hit it can still take.
      disc(0.05, -r * 0.35, r * 0.55, r * 0.5);
      outlined('#6beaff');
      g.fillStyle = '#fff';
      disc(-0.1, -r * 0.55, r * 0.14, r * 0.1);
      g.fill();
      blob([[-r * 1.15, 0], [-r * 0.7, -r * 0.42], [r * 0.75, -r * 0.42], [r * 1.15, 0], [r * 0.7, r * 0.5], [-r * 0.7, r * 0.5]]);
      outlined('#ad83ff');
      g.fillStyle = '#7140cc';
      blob([[-r * 1.1, 0.04], [r * 1.1, 0.04], [r * 0.7, r * 0.47], [-r * 0.7, r * 0.47]]);
      g.fill();
      for (let i = 0; i < 3; i++) {
        disc((i - 1) * r * 0.55, r * 0.04, r * 0.15);
        outlined(i < hp ? '#ffdf4d' : '#45318f', 0.05);
      }
    } else if (kind === 2) {
      // A dart: all nose, with a flame behind it.
      blob([[r * 0.9, -r * 0.3], [r * (1.7 + 0.25 * bob), 0], [r * 0.9, r * 0.3]]);
      outlined('#ffdf4d', 0.05);
      blob([[-r * 1.5, 0], [r * 0.3, -r * 0.75], [r, -r * 0.4], [r, r * 0.4], [r * 0.3, r * 0.75]]);
      outlined('#ff5963');
      g.fillStyle = '#bd2756';
      blob([[-r * 1.4, 0.03], [r * 0.97, 0.03], [r * 0.97, r * 0.37], [r * 0.3, r * 0.7]]);
      g.fill();
      disc(-r * 0.35, 0, r * 0.22);
      outlined('#fff', 0.04);
    } else if (kind === 3) {
      // A rock: cannot be shot, only flown around.
      g.rotate((ms / 1400) * (seed % 2 ? 1 : -1) + seed);
      const edge = Array.from({ length: 9 }, (_, i) => {
        const far = r * (0.82 + 0.3 * noise(seed * 13 + i));
        return [Math.cos((i / 9) * TAU) * far, Math.sin((i / 9) * TAU) * far];
      });
      blob(edge);
      outlined('#b0643c', 0.08);
      g.save();
      g.clip();
      g.fillStyle = '#7d3f25';
      disc(r * 0.35, r * 0.45, r);
      g.fill();
      g.restore();
      for (const [x, y, size] of [[-0.3, -0.25, 0.22], [0.25, 0.1, 0.16], [-0.1, 0.4, 0.11]]) {
        disc(x! * r, y! * r, size! * r);
        outlined('#7d3f25', 0.04);
      }
    } else {
      // A star to fly into.
      g.rotate(ms / 500 + seed);
      g.scale(1 + 0.08 * bob, 1 + 0.08 * bob);
      blob(Array.from({ length: 10 }, (_, i) => {
        const far = i % 2 ? r * 0.5 : r * 1.1;
        return [Math.sin((i / 10) * TAU) * far, -Math.cos((i / 10) * TAU) * far];
      }));
      outlined('#ffdf4d');
      disc(-r * 0.2, -r * 0.2, r * 0.16);
      g.fillStyle = '#fff89c';
      g.fill();
    }
  }

  /** A ship around the origin: a chunky hull with a window for each of its crew and a cannon on the roof. */
  function ship(s: SceneShip, index: number, pose: { a: number }, players: Map<string, Player>, t: number, ms: number) {
    const [main, shade, light] = LIVERY[index % LIVERY.length]!;
    const shielded = s.hitAt >= 0 && t - s.hitAt < SHIELD_MS;
    if (shielded && Math.floor(ms / 90) % 2) g.globalAlpha = 0.45;
    // Engine flame, longer while the ship pushes forward.
    const push = 0.45 + 0.2 * s.dx + 0.1 * Math.sin(ms / 45);
    blob([[-1.2, -0.22], [-1.25 - push, 0.02], [-1.2, 0.26]]);
    outlined('#ffdf4d', 0.06);
    blob([[-1.2, -0.1], [-1.22 - push * 0.5, 0.02], [-1.2, 0.14]]);
    g.fillStyle = '#fff';
    g.fill();
    // Fins, then the hull.
    blob([[-1.05, -0.3], [-1.55, -0.85], [-0.55, -0.42]]);
    outlined(shade);
    blob([[-1.05, 0.34], [-1.5, 0.82], [-0.5, 0.45]]);
    outlined(shade);
    g.beginPath();
    g.moveTo(-1.25, -0.42);
    g.lineTo(0.55, -0.48);
    g.quadraticCurveTo(1.45, -0.3, 1.5, 0.05);
    g.quadraticCurveTo(1.3, 0.5, 0.5, 0.52);
    g.lineTo(-1.25, 0.46);
    g.closePath();
    outlined(main, 0.08);
    g.save();
    g.clip();
    g.fillStyle = shade;
    g.fillRect(-1.4, 0.26, 3, 0.4);
    g.fillStyle = light;
    g.fillRect(-1.4, -0.5, 3, 0.1);
    g.restore();
    // The cannon: a turret on the roof that turns with the gunner.
    g.save();
    g.translate(PIVOT.x, PIVOT.y);
    g.rotate(pose.a);
    const kick = s.firedAt >= 0 && t - s.firedAt < 90 ? 0.1 : 0;
    g.beginPath();
    g.rect(0.05 - kick, -0.11, BARREL - 0.05, 0.22);
    outlined('#c9b9ff', 0.06);
    g.beginPath();
    g.rect(BARREL - 0.14 - kick, -0.15, 0.16, 0.3);
    outlined('#fff', 0.06);
    g.restore();
    disc(PIVOT.x, PIVOT.y + 0.05, 0.27);
    outlined('#8961e7', 0.07);
    // A window for each of the crew, with their own avatar looking out.
    const seats = s.crew.length;
    const gap = Math.min(0.6, 2.1 / seats);
    s.crew.forEach((id, seat) => {
      const x = (seat - (seats - 1) / 2) * gap - 0.1;
      const player = players.get(id);
      disc(x, 0.02, 0.24);
      outlined('#24184f', 0.06);
      if (player) {
        g.save();
        g.clip();
        g.imageSmoothingEnabled = false;
        const side = 1.05;
        g.drawImage(avatarCanvas(player.avatar, 'idle', frameAt(clips.idle, ms)), x - side * 0.5, 0.03 - side * (33 / CELL), side, side);
        g.imageSmoothingEnabled = true;
        g.restore();
      }
      disc(x, 0.02, 0.24);
      g.lineWidth = 0.05;
      g.strokeStyle = player?.color ?? '#fff';
      g.stroke();
    });
    if (shielded) {
      disc(0, 0, 1.75, 1.05);
      g.lineWidth = 0.06;
      g.strokeStyle = '#6beaff';
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  function flash(f: Flash, age: number) {
    const k = age / FLASH_MS;
    g.globalAlpha = 1 - k;
    if (f.k === 'spark') {
      g.fillStyle = '#fff';
      for (let i = 0; i < 4; i++) g.fillRect(Math.cos(i * 1.7 + f.id) * k * 0.5 - 0.05, Math.sin(i * 1.7 + f.id) * k * 0.5 - 0.05, 0.1, 0.1);
    } else {
      const colour = f.k === 'hit' ? '#ff5963' : f.k === 'star' ? '#ffdf4d' : '#ff9535';
      // Square chunks flying apart, and a ring.
      for (let i = 0; i < 8; i++) {
        const far = (0.3 + 0.9 * noise(f.id + i)) * Math.sqrt(k);
        const size = 0.28 * (1 - k) + 0.04;
        g.fillStyle = i % 2 ? colour : '#fff';
        g.fillRect(Math.cos((i / 8) * TAU + f.id) * far - size / 2, Math.sin((i / 8) * TAU + f.id) * far - size / 2, size, size);
      }
      disc(0, 0, 0.3 + k * 0.9);
      g.lineWidth = 0.1 * (1 - k);
      g.strokeStyle = colour;
      g.stroke();
      // A white burst at the very start.
      if (k < 0.25) {
        disc(0, 0, 0.25 + k * 1.6);
        g.fillStyle = '#fff';
        g.fill();
      }
      if (f.pts) {
        // Lettering is drawn at a real font size and scaled down: a canvas rounds a font of half a pixel badly.
        g.globalAlpha = Math.min(1, 2 - 2 * k);
        g.translate(0, -0.5 - k * 0.6);
        g.scale(0.01, 0.01);
        g.font = '52px Lilita, sans-serif';
        g.textAlign = 'center';
        g.lineJoin = 'round';
        g.lineWidth = 12;
        g.strokeStyle = INK;
        g.fillStyle = f.pts < 0 ? '#ff9d92' : '#fff36b';
        const text = f.pts > 0 ? `+${f.pts}` : `${f.pts}`;
        g.strokeText(text, 0, 0);
        g.fillText(text, 0, 0);
      }
    }
    g.globalAlpha = 1;
  }

  return {
    /** `now` is server ms. */
    draw(view: SceneView, players: Player[], now: number) {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(canvas.clientWidth * ratio);
      const h = Math.round(canvas.clientHeight * ratio);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
      u = Math.min(w / SKY_W, h / SKY_H);
      ox = (w - SKY_W * u) / 2;
      oy = (h - SKY_H * u) / 2;
      const ms = now - view.startsAt;
      const ahead = Math.min(AHEAD_MS, Math.max(0, ms - view.t));
      const t = view.t + ahead;
      const byId = new Map(players.map((p) => [p.id, p]));
      const frame = Math.min(100, now - last);
      last = now;

      g.setTransform(1, 0, 0, 1, 0, 0);
      backdrop(w, h, now % 3_600_000);
      g.setTransform(u, 0, 0, u, ox, oy);

      for (const [id, kind, x, y, vx, vy, hp] of view.foes as Array<[number, number, number, number, number, number, number]>) {
        const at = { x, y, vx, vy };
        moveFoe(at, ahead);
        g.save();
        g.translate(at.x, at.y);
        foe(kind, RADIUS[kind]!, hp, now % 3_600_000, id);
        g.restore();
      }
      for (const [, x, y, vx, vy, owner] of view.bolts as Array<[number, number, number, number, number, number]>) {
        g.save();
        g.translate(x + (vx * ahead) / 1000, y + (vy * ahead) / 1000);
        g.rotate(Math.atan2(vy, vx));
        g.beginPath();
        g.roundRect(-0.42, -0.1, 0.55, 0.2, 0.1);
        outlined(LIVERY[owner % LIVERY.length]![2], 0.06);
        g.fillStyle = '#fff';
        g.fillRect(-0.1, -0.04, 0.16, 0.08);
        g.restore();
      }
      shown.length = view.ships.length;
      view.ships.forEach((s, i) => {
        const to = { x: s.x, y: s.y, a: s.a };
        moveShip(to, s.dx, s.dy, s.rot, ahead);
        const pose = (shown[i] ??= to);
        const ease = 1 - Math.exp(-frame / 55);
        pose.x += (to.x - pose.x) * ease;
        pose.y += (to.y - pose.y) * ease;
        pose.a += (to.a - pose.a) * ease;
        g.save();
        g.translate(pose.x, pose.y + 0.04 * Math.sin(now / 300 + i * 2));
        g.rotate(0.05 * s.dy);
        ship(s, i, pose, byId, t, now % 3_600_000);
        g.restore();
      });
      for (const f of view.flashes) {
        const age = t - f.t;
        if (age < 0 || age >= FLASH_MS) continue;
        g.save();
        g.translate(f.x, f.y);
        flash(f, age);
        g.restore();
      }
    },
  };
}
