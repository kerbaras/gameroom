// Bench harness: flies a scripted, deterministic Paper Planes round and draws it with one of three renderers.
//   ?r=canvas (main's scene, as shipped) | lite (canvas at half resolution, backdrop scaled once) | pixi (WebGL)
//   &n=4 players  &sky=lakeside|storm-front|canyon  &scale=0.5 (lite backing store / pixi resolution)
import { avatarColor, avatarFor } from '@tapup/engine/avatar';
import type { Player } from '@tapup/shared/protocol';
import { buildCourse, skyOf, STEP_MS, stepPlane, type Plane, type SkyId } from '../../packages/games/paper-planes/logic';
import { createScene as canvasScene, type SceneView } from '../../packages/games/paper-planes/scene';
import { createScene as liteScene } from './scene-lite';
import { createScene as pixiScene } from './scene-pixi';

const q = new URLSearchParams(location.search);
const r = q.get('r') ?? 'canvas';
const n = Number(q.get('n') ?? 4);
const skyId = (q.get('sky') ?? 'storm-front') as SkyId;
const scale = q.has('scale') ? Number(q.get('scale')) : undefined;
const canvas = document.querySelector<HTMLCanvasElement>('#c')!;

const names = ['Mati', 'Robin', 'Sam', 'Alex', 'Juno', 'Kit', 'Noor', 'Pia'];
const players = Array.from({ length: n }, (_, i): Player => {
  const avatar = avatarFor(i);
  return { id: `p${i}`, name: names[i]!, color: avatarColor(avatar), avatar, connected: true } as unknown as Player;
});

const sky = skyOf(skyId);
let seed = 1234;
let course = buildCourse(seed, sky);
let planes: Record<string, Plane> = {};
let flown = 0;
let startedAt = performance.now() + 500;
let overAt = -1;
function launch() {
  planes = Object.fromEntries(players.map((p) => [p.id, { x: 0, y: 62, v: 22, pitch: 0, steer: 0, heard: 0, next: 0, rings: 0, storms: 0, downAt: -1 }]));
  flown = 0;
}
launch();
/** Each pilot aims for the next ring, a little differently, so they spread out, take rings and some hit clouds. */
function fly(to: number) {
  for (; flown + STEP_MS <= to; flown += STEP_MS) {
    players.forEach((player, i) => {
      const p = planes[player.id]!;
      const mark = course.slice(p.next).find((c) => !c.storm);
      const aim = (mark?.y ?? 30) + Math.sin(flown / (900 + i * 170) + i) * (3 + i);
      p.steer = Math.max(-1, Math.min(1, (aim - p.y) / 8 - 0.1));
      p.heard = flown;
      stepPlane(p, course, flown, sky);
    });
  }
}

const bench = { frames: 0, jsMs: 0, gaps: [] as number[], sprites: 0, ready: false, reset() { this.frames = 0; this.jsMs = 0; this.gaps = []; } };
(window as unknown as { bench: typeof bench }).bench = bench;

const scene =
  r === 'pixi' ? await pixiScene(canvas, scale ?? 1) : r === 'lite' ? liteScene(canvas, scale ?? 0.5) : canvasScene(canvas);
if (r === 'lite') canvas.classList.add('px');
await document.fonts.ready;
bench.ready = true;

const fpsEl = document.querySelector('#fps')!;
let last = performance.now();
let shownAt = last;
let shownFrames = 0;
requestAnimationFrame(function frame(stamp) {
  const now = performance.now();
  const t = now - startedAt;
  if (t > 0) fly(t);
  const over = Object.values(planes).every((p) => p.downAt >= 0);
  const view: SceneView = { startsAt: startedAt, t: flown, seed, sky: skyId, planes, over };
  const a = performance.now();
  scene.draw(view, players, now);
  bench.jsMs += performance.now() - a;
  bench.frames++;
  bench.gaps.push(stamp - last);
  last = stamp;
  shownFrames++;
  if (now - shownAt > 1000) {
    fpsEl.textContent = `${r} ${Math.round((shownFrames * 1000) / (now - shownAt))} fps`;
    shownAt = now;
    shownFrames = 0;
  }
  if (over && overAt < 0) overAt = now;
  if (over && now > overAt + 2500) {
    overAt = -1;
    seed++;
    course = buildCourse(seed, sky);
    startedAt = performance.now() + 500;
    launch();
  }
  requestAnimationFrame(frame);
});
