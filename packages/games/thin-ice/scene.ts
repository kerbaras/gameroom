import { avatarCanvas } from '../../engine/client/avatar';
import { CELL, clips, duration, frameAt, type Action, type Avatar } from '../../engine/avatar';
import type { Player } from '../../shared/protocol';
import { INK, noise, paintIces, paintLake, SCENE_H, SCENE_W, SHORE, TILE_H, TILE_LIP } from './art';
import { BALL_MS, BREAK_MS, type Ball, type Dir, type Move, type Skater } from './logic';

export interface SceneView {
  round: number;
  startsAt: number;
  overAt: number;
  cols: number;
  rows: number;
  tiles: Array<[cracks: number, goneAt: number]>;
  skaters: Record<string, Skater>;
  balls: Ball[];
}

const TRAVEL_MS: Record<Move['kind'], number> = { none: 0, hop: 230, leap: 330, shoved: 260, teeter: 380 };
/** How high each move goes, in tiles. */
const ARC: Record<Move['kind'], number> = { none: 0, hop: 0.3, leap: 0.75, shoved: 0.35, teeter: 0 };
const SINK_MS = 420;
const STOMP_SHOW_MS = 420;
/** From the splash until the skater surfaces beside the rink. */
const UNDER_MS = 900;
const POP_MS = 1_100;
const ROCK: Record<Dir, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
/** The avatar's feet in its cell, and how much of the cell the standing character fills. */
const FEET_Y = 60 / CELL;
const BODY = 44 / CELL;

interface Shown {
  n: number;
  kind: Move['kind'];
  dir: Dir;
  from: { x: number; y: number };
  since: number;
  fellAt: number;
  stompAt: number;
}
interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  size: number;
  colour: string;
}
interface Pop {
  text: string;
  colour: string;
  x: number;
  y: number;
  born: number;
}

/** Draws the rink on a canvas that fills the TV. Everything is placed from the newest view and the server clock. */
export function createScene(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
  const lake = paintLake();
  const ices = paintIces();
  const shown = new Map<string, Shown>();
  let round = 0;
  let cracks: number[] = [];
  let balls = new Map<number, Ball>();
  let bits: Bit[] = [];
  let pops: Pop[] = [];
  let lastNow = 0;

  return {
    draw(view: SceneView, players: Player[], now: number) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.imageSmoothingEnabled = false;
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
      const top = h * 0.335;
      const th = Math.min((h * 0.945 - top) / view.rows, (w * 0.79) / view.cols / 1.5);
      const tw = th * 1.5;
      const left = (w - tw * view.cols) / 2;
      const rinkTop = top + (h * 0.945 - top - th * view.rows) / 2;
      const at = (x: number, y: number) => ({ x: left + (x + 0.5) * tw, y: rinkTop + (y + 0.62) * th });
      const bodyH = Math.min(th * 1.3, h * 0.17);

      // ---------- lake ----------
      const scale = Math.max(w / SCENE_W, h / SCENE_H);
      g.drawImage(lake, (w - SCENE_W * scale) / 2, 0, SCENE_W * scale, h);
      const p = h / SCENE_H;
      const shore = SHORE * p;
      for (let i = 0; i < 70; i++) {
        const depth = noise(i, 21);
        const y = shore + 5 * p + depth * (h - shore - 6 * p);
        const phase = (now / (2_600 + noise(i, 23) * 2_000) + noise(i, 24)) % 1;
        const long = (3 + depth * 9) * Math.sin(phase * Math.PI);
        if (long < 1.5) continue;
        g.fillStyle = i % 5 ? '#8f6bff' : '#ff8fc0';
        g.fillRect(noise(i, 22) * w + phase * 6 * p, y, Math.round(long) * p, p);
      }

      // ---------- ice ----------
      const burst = (x: number, y: number, count: number, colours: string[], force: number) => {
        for (let i = 0; i < count; i++) {
          const a = Math.random() * Math.PI * 2;
          const v = force * (0.4 + Math.random() * 0.6);
          bits.push({
            x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.5 - force * 0.8, born: now, life: 450 + Math.random() * 350,
            size: p * (1 + Math.floor(Math.random() * 3)), colour: colours[i % colours.length]!,
          });
        }
      };
      view.tiles.forEach(([n, goneAt], i) => {
        const [cx, cy] = [i % view.cols, Math.floor(i / view.cols)];
        const x = left + cx * tw;
        const y = rinkTop + cy * th;
        if (n > (cracks[i] ?? 0)) burst(x + tw / 2, y + th * 0.6, 7, ['#ffffff', '#c9f5ff', '#5fb4f5'], th * 1.7);
        cracks[i] = n;
        const art = ices[Math.floor(noise(cx + view.round * 13, cy) * ices.length)]!;
        // Tiles nearly touch: the ink round each one is the gap.
        const [dw, dh] = [tw, (th * (TILE_H + TILE_LIP)) / TILE_H];
        const bob = Math.round(Math.sin(now / 700 + cx * 0.7 + cy * 1.1) * 1.4) * p * 0.5;
        if (!goneAt) {
          g.drawImage(art.whole[Math.min(n, 2)]!, x, y + bob, dw, dh);
          return;
        }
        if (now > goneAt + SINK_MS) {
          // Rings where it went down.
          const age = (now - goneAt - SINK_MS) / 900;
          if (age < 1) ripple(x + tw / 2, y + th * 0.6, tw * (0.2 + age * 0.4), 1 - age, p);
          return;
        }
        const broken = Math.min(1, Math.max(0, 1 - (goneAt - now) / BREAK_MS));
        const sunk = Math.max(0, (now - goneAt) / SINK_MS);
        const shake = Math.sin(now / 22 + i) * p * (0.5 + broken);
        g.globalAlpha = 1 - sunk;
        for (const { c, dx, dy } of art.chunks) {
          const apart = broken * 0.13 + sunk * 0.22;
          g.drawImage(c, x + dx * tw * apart + shake, y + bob + dy * th * apart + sunk * th * 0.35, dw, dh);
        }
        // A warm flash over the pieces: this one is going.
        if (!sunk && Math.floor((goneAt - now) / 130) % 2 === 0) {
          g.globalAlpha = 0.5;
          g.fillStyle = '#ff4fa3';
          g.fillRect(x + tw * 0.09, y + bob + th * 0.06, tw * 0.82, th * 0.88);
        }
        g.globalAlpha = 1;
      });

      // Where a snowball is about to land.
      for (const ball of view.balls) {
        const spot = at(ball.x, ball.y);
        const close = Math.min(1, Math.max(0, 1 - (ball.landAt - now) / BALL_MS));
        g.strokeStyle = INK;
        g.lineWidth = p * 2;
        g.beginPath();
        g.ellipse(spot.x, spot.y - th * 0.1, tw * (0.55 - close * 0.3), th * (0.5 - close * 0.28), 0, 0, Math.PI * 2);
        g.stroke();
        balls.set(ball.n, ball);
      }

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
        const here = at(k.x, k.y);
        let s = shown.get(player.id);
        if (!s) {
          s = { n: k.move.n, kind: 'none', dir: 'down', from: here, since: now, fellAt: k.fellAt, stompAt: k.stompAt };
          shown.set(player.id, s);
        }
        const place = whereIs(s, here, now);
        if (k.move.n !== s.n) {
          Object.assign(s, { n: k.move.n, kind: k.move.kind, dir: k.move.dir, from: { x: place.x, y: place.y }, since: now });
          if (k.move.kind === 'shoved') pops.push({ text: 'Bump!', colour: '#ffffff', x: here.x, y: here.y - bodyH, born: now });
        }
        // A shoved skater flies out over the water before going under.
        const goesUnder = k.fellAt ? Math.max(k.fellAt, s.kind === 'shoved' && k.shoved ? s.since + TRAVEL_MS.shoved : 0) : 0;
        if (goesUnder && !s.fellAt && now >= goesUnder) {
          s.fellAt = now;
          burst(here.x, here.y, 26, ['#ffffff', '#8fd8ff', '#8f6bff'], th * 3.2);
          pops.push({ text: 'Splash!', colour: '#8ff3ff', x: here.x, y: here.y - bodyH * 0.7, born: now });
        }
        if (k.stompAt !== s.stompAt) {
          s.stompAt = k.stompAt;
          s.since = Math.min(s.since, now - TRAVEL_MS.leap);
          if (k.stompAt) burst(here.x, here.y, 12, ['#ffffff', player.color], th * 2.4);
        }
        return { player, k, s, here };
      });

      actors.sort((a, b) => a.here.y - b.here.y);
      for (const { player, k, s, here } of actors) {
        const tag = (x: number, y: number) => labels.push(() => label(player.name, x, y, h * 0.032, player.color, tw * 1.5));
        if (s.fellAt) {
          const under = now - s.fellAt;
          if (under < UNDER_MS) {
            ripple(here.x, here.y, tw * (0.25 + (under / UNDER_MS) * 0.6), 1 - under / UNDER_MS, p);
            continue;
          }
          const spot = slot(player.id);
          const up = Math.min(1, (under - UNDER_MS) / 300);
          const bob = Math.sin(now / 420 + noise(spot.y) * 9) * p * 1.5;
          const thrown = [...balls.values()].find((ball) => ball.by === player.id && now - (ball.landAt - BALL_MS) < 480);
          // Only the part above the water line shows.
          g.save();
          g.beginPath();
          g.rect(0, 0, w, spot.y);
          g.clip();
          const clip: Action = thrown ? 'throw' : view.overAt ? 'wave' : 'swim';
          avatar(player.avatar, spot.x, spot.y + bodyH * (0.3 + (1 - up) * 0.8) + bob, bodyH, clip, thrown ? now - (thrown.landAt - BALL_MS) : now);
          g.restore();
          ripple(spot.x, spot.y, tw * 0.36 + Math.sin(now / 420) * p, 0.9, p);
          tag(spot.x, spot.y - bodyH * 0.92 + bob);
          continue;
        }
        const spot = whereIs(s, here, now);
        const moving = spot.done < 1;
        const lift = Math.sin(spot.done * Math.PI) * ARC[s.kind] * th;
        const [cracked, goneAt] = view.tiles[k.y * view.cols + k.x] ?? [0, 0];
        const doomed = !view.overAt && !moving && goneAt > 0 && now >= goneAt;
        const rock = s.kind === 'teeter' && moving ? Math.sin(spot.done * Math.PI) * 0.16 : 0;
        const stomp = k.stompAt && now - k.stompAt < STOMP_SHOW_MS ? (now - k.stompAt) / STOMP_SHOW_MS : 1;
        const age = now - s.since;

        // Whose tile this is, before the character is drawn on it.
        g.fillStyle = 'rgb(27 13 60 / 0.4)';
        g.beginPath();
        g.ellipse(spot.x, spot.y, tw * 0.27 * (1 - lift / th / 3), th * 0.17, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = player.color;
        g.lineWidth = p * 1.4;
        g.stroke();
        if (stomp < 1) {
          g.globalAlpha = 1 - stomp;
          g.strokeStyle = '#ffffff';
          g.lineWidth = p * 3 * (1 - stomp) + p;
          g.beginPath();
          g.ellipse(spot.x, spot.y, tw * (0.3 + stomp * 1.15), th * (0.25 + stomp * 1.1), 0, 0, Math.PI * 2);
          g.stroke();
          g.globalAlpha = 1;
        }

        let action: Action = 'idle';
        let ms = now + noise(player.name.length) * 900;
        if (now < view.startsAt) action = 'ready';
        else if (view.overAt) action = 'win';
        else if (stomp < 1) [action, ms] = ['jump', stomp * duration(clips.jump)];
        else if (doomed) action = 'fall';
        else if (moving && s.kind === 'shoved') [action, ms] = ['hit', age];
        else if (moving && s.kind === 'teeter') action = 'fall';
        else if (moving) [action, ms] = [s.dir === 'left' ? 'hopLeft' : s.dir === 'right' ? 'hopRight' : 'jump', spot.done * duration(clips[s.dir === 'left' || s.dir === 'right' ? 'hopRight' : 'jump'])];
        else if (goneAt || cracked === 2) action = 'shake';
        const [rx, ry] = ROCK[s.dir];
        const sink = doomed ? Math.min(1, (now - goneAt) / SINK_MS) * th * 0.25 : 0;
        avatar(player.avatar, spot.x + rx * rock * tw, spot.y + ry * rock * th - lift + sink, bodyH, action, ms);
        // Over the head, or under the feet when someone is on the tile above: never across a face.
        const taken = (dy: number) => actors.some((other) => !other.k.fellAt && other.k.x === k.x && other.k.y === k.y + dy);
        if (!taken(-1)) tag(spot.x, spot.y - bodyH * 1.12 - lift);
        else if (!taken(1)) tag(spot.x, spot.y + th * 0.17 + h * 0.032);
      }
      for (const id of shown.keys()) if (!(id in view.skaters)) shown.delete(id);

      // ---------- snowballs, spray and words ----------
      for (const [n, ball] of balls) {
        const done = 1 - (ball.landAt - now) / BALL_MS;
        const to = at(ball.x, ball.y);
        if (done >= 1) {
          burst(to.x, to.y, 14, ['#ffffff', '#e8dcff'], th * 2);
          balls.delete(n);
          continue;
        }
        const from = slot(ball.by);
        const x = from.x + (to.x - from.x) * done;
        const y = from.y - bodyH * 0.5 + (to.y - from.y + bodyH * 0.5) * done - Math.sin(done * Math.PI) * h * 0.2;
        snowball(x, y, p * 2);
      }
      bits = bits.filter((bit) => now - bit.born < bit.life);
      for (const bit of bits) {
        bit.vy += th * 11 * dt;
        bit.x += bit.vx * dt;
        bit.y += bit.vy * dt;
        g.fillStyle = bit.colour;
        g.fillRect(bit.x, bit.y, bit.size, bit.size);
      }
      for (const draw of labels) draw();
      pops = pops.filter((pop) => now - pop.born < POP_MS);
      for (const pop of pops) {
        const age = (now - pop.born) / POP_MS;
        g.globalAlpha = 1 - age ** 3;
        label(pop.text, pop.x, pop.y - age * h * 0.07, h * 0.055, pop.colour);
        g.globalAlpha = 1;
      }
      g.fillStyle = '#ffffff';
      for (let i = 0; i < 40; i++) {
        const y = ((now / (9_000 + noise(i, 31) * 8_000) + noise(i, 32)) % 1) * h;
        g.fillRect(noise(i, 33) * w + Math.sin(now / 1_300 + i) * 12, y, p * (i % 3 ? 1 : 2), p * (i % 3 ? 1 : 2));
      }
    },
  };

  /** Where a skater is on the way to their tile, and how far along, 0 to 1. */
  function whereIs(s: Shown, to: { x: number; y: number }, now: number) {
    const ms = TRAVEL_MS[s.kind];
    const done = ms ? Math.min(1, (now - s.since) / ms) : 1;
    const ease = 1 - (1 - done) ** 2;
    return { x: s.from.x + (to.x - s.from.x) * ease, y: s.from.y + (to.y - s.from.y) * ease, done };
  }

  function avatar(look: Avatar, x: number, y: number, height: number, action: Action, ms: number) {
    const side = height / BODY;
    g.drawImage(avatarCanvas(look, action, frameAt(clips[action], ms)), x - side / 2, y - side * FEET_Y, side, side);
  }

  function ripple(x: number, y: number, r: number, alpha: number, p: number) {
    g.globalAlpha = Math.max(0, alpha);
    g.strokeStyle = '#c9f5ff';
    g.lineWidth = p * 1.5;
    g.beginPath();
    g.ellipse(x, y, r, r * 0.32, 0, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1;
  }

  function snowball(x: number, y: number, p: number) {
    for (const [grow, colour] of [[1, INK], [0, '#ffffff']] as const) {
      g.fillStyle = colour;
      g.fillRect(x - p * (2 + grow), y - p * (1 + grow), p * (4 + grow * 2), p * (2 + grow * 2));
      g.fillRect(x - p * (1 + grow), y - p * (2 + grow), p * (2 + grow * 2), p * (4 + grow * 2));
    }
    g.fillStyle = '#b9a6f0';
    g.fillRect(x, y + p, p, p);
  }

  function label(text: string, x: number, y: number, size: number, colour: string, max?: number) {
    g.font = `400 ${size}px Lilita, sans-serif`;
    g.textAlign = 'center';
    g.lineJoin = 'round';
    g.lineWidth = size * 0.3;
    g.strokeStyle = INK;
    g.strokeText(text, x, y, max);
    g.fillStyle = colour;
    g.fillText(text, x, y, max);
  }
}
