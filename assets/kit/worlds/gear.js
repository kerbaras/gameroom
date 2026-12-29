import {
  Pic,
  G,
  ink,
  line,
  white,
  gold,
  lemon,
  amber,
  red,
  ruby,
  pink,
  sky,
  ice,
  blue,
  navy,
  purple,
  violet,
  green,
  mint,
  teal,
  wood,
  tan,
  tau,
  R,
  S,
  C,
  hi,
  cache,
  looks,
  effect,
} from "./pixel.js";
export const inventory = {
  rocketPod: ["launcher", "rocket", 0.48, 14],
  peaCannon: ["launcher", "pea", 0.22, 6],
  iceRay: ["launcher", "snowball", 0.04, 8],
  plasmaBlaster: ["launcher", "plasma", 0, 5],
  bubbleGun: ["launcher", "bubble", -0.12, 3],
  dartGun: ["launcher", "dart", 0.12, 4],
  catapult: ["launcher", "stone", 0.75, 11],
  starBow: ["launcher", "arrow", 0.21, 4],
  cherryBomb: ["thrown", "bomb", 0.86, 19],
  boomerang: ["thrown", "disc", 0, 5],
  sparkFlask: ["thrown", "flask", 0.85, 10],
  beehive: ["thrown", "swarm", 0.7, 7],
  saber: ["melee", "slash", 0, 0],
  hammer: ["melee", "shock", 0, 0],
  boxingMitt: ["melee", "impact", 0, 0],
  wand: ["launcher", "star", 0.13, 4],
  fishingRod: ["tool", "float", 0.62, 0],
  pickaxe: ["tool", "ore", 0, 0],
  shovel: ["tool", "soil", 0, 0],
  axe: ["tool", "log", 0, 0],
  net: ["tool", "butterfly", 0, 0],
  wateringCan: ["tool", "droplet", 0.78, 0],
  drill: ["tool", "chip", 0, 0],
  wrench: ["tool", "nut", 0, 0],
};
export const gearNames = Object.keys(inventory),
  ammoNames = gearNames.map((k) => inventory[k][1]);
export const toolset = gearNames.filter((n) => inventory[n][0] === "tool");
export const gearTimes = [108, 100, 88, 74, 86, 100, 115, 142];
export const gearLabels = [
  "ready",
  "windup",
  "aim",
  "commit",
  "contact",
  "follow",
  "recover",
  "rest",
];
export const gearDuration = gearTimes.reduce((a, b) => a + b);
export function gearIndex(time) {
  let v = time % gearDuration;
  for (let i = 0; i < 8; i++) {
    v -= gearTimes[i];
    if (v < 0) return i;
  }
  return 7;
}
const alloy = "#7386be",
  steel = "#c2d6fe";
export const gear = cache(function gear(name, i = 0) {
  const [kind, projectile] = inventory[name],
    a = new Pic(64);
  const b = (...args) => a.b(...args),
    l = (...args) => a.l(...args),
    q = (...args) => a.q(...args),
    p = (...args) => a.panel(...args),
    c = (...args) => a.dot(...args);
  let origin = [16, 42],
    tip = [44, 36];
  const recoil = i === 4 ? -3 : i === 5 ? -1 : 0,
    beat = [0, 1, 2, 3, 4, 3, 2, 1][i],
    glow = i > 1 && i < 5;
  const shaft = (x, y) => {
    l(16, 46, x, y, 5, ink);
    l(16, 45, x, y, 3, tan);
    l(15, 44, x - 1, y, 1, lemon);
    b(14, 43, 5, 3, wood);
    b(14, 42, 5, 1, gold);
    tip = [x, y];
  };
  const ray = [
    "rocketPod",
    "peaCannon",
    "iceRay",
    "plasmaBlaster",
    "bubbleGun",
    "dartGun",
  ];
  if (ray.includes(name)) {
    const n = ray.indexOf(name),
      [color, dark, light] = [
        [red, ruby, pink],
        [green, teal, mint],
        [sky, blue, white],
        [purple, navy, violet],
        [pink, ruby, white],
        [amber, red, lemon],
      ][n];
    const len = [43, 34, 39, 42, 31, 45][n] + recoil,
      thick = n === 0 ? 15 : n === 5 ? 7 : 11;
    p(12, 34, 9, 15, wood, line, tan);
    b(14, 42, 5, 2, dark);
    b(15, 45, 3, 1, gold);
    p(15, 34 - R(thick / 2), len - 14, thick, alloy, navy, steel);
    p(6 + recoil, 27, 21, 14, color, dark, light, 4);
    q(10 + recoil, 30, 14, 7, ink);
    for (let j = 0; j < 3; j++)
      b(12 + recoil + j * 4, 32, 2, 3, beat >= j + 1 ? lemon : alloy);
    p(len - 4, 32 - R(thick / 2), 8, thick + 4, color, dark, light);
    b(len + 1, 33 - R(thick / 2), 2, thick + 1, line);
    if (n === 0) {
      p(hi(2, 3 + recoil), 25, 7, 18, alloy, navy, steel);
      p(18 + recoil, 22, 10, 6, gold, amber, white);
      b(31 + recoil, 29, 2, 10, gold);
    }
    if (n === 1) {
      c(17, 25, 6, ink);
      c(17, 25, 5, green);
      c(15, 23, 2, mint);
      l(18, 21, 21, 17, 2, teal);
      l(21, 17, 26, 17, 3, mint);
    }
    if (n === 2) {
      for (let v of [29, 33]) {
        b(v + recoil, 27, 2, 14, ice);
        b(v + recoil, 28, 2, 5, sky);
      }
      a.star(18, 24, 5, white);
    }
    if (n === 3) {
      p(11 + recoil, 22, 15, 7, navy, ink, sky);
      for (let v = 0; v < 3; v++)
        b(13 + recoil + 4 * v, 24, 2, 3, glow ? sky : violet);
      b(30 + recoil, 33, 8, 2, sky);
    }
    if (n === 4) {
      c(16, 22, 7, ink);
      c(16, 22, 6, sky);
      c(14, 20, 2, white);
      c(16, 25, 3, blue, 2);
      c(len + 1, 34, 6, ink);
      c(len + 1, 34, 5, gold);
      c(len + 1, 34, 3, 0);
    }
    if (n === 5) {
      p(12, 23, 15, 5, navy, ink, sky);
      b(29 + recoil, 32, 11, 2, gold);
      if (i < 4) {
        l(46, 33, 51, 33, 2, ice);
        b(51, 31, 3, 5, red);
      }
    }
    tip = [len + 4, 34];
  } else if (name === "catapult" || name === "starBow") {
    const bow = name === "starBow",
      sx = 14 - (i < 4 ? beat * 2 : 0);
    if (!bow) {
      shaft(16, 30);
      l(16, 33, 9, 21, 5, wood);
      l(16, 33, 25, 21, 5, tan);
      l(9, 21, sx, 24, 2, ruby);
      l(sx, 24, 25, 21, 2, ruby);
      if (i < 4) c(sx, 24, 4, alloy);
      tip = [20, 22];
    } else {
      origin = [21, 33];
      tip = [33, 33];
      for (let s of [-1, 1]) {
        l(8, 33 + s * 20, 21, 33 + s * 9, 4, amber);
        l(21, 33 + s * 9, 21, 33, 4, gold);
        l(8, 33 + s * 20, sx, 33, 1, ice);
        c(8, 33 + s * 20, 2, lemon);
      }
      p(18, 28, 7, 10, purple, navy, violet);
      if (i < 4) {
        l(sx - 3, 33, sx + 24, 33, 2, tan);
        a.star(sx + 25, 33, 4, lemon);
      }
    }
  } else if (kind === "thrown") {
    origin = [25, 35];
    tip = [28, 35];
    if (name === "cherryBomb") {
      l(24, 31, 25, 20, 3, wood);
      a.star(25, 19, 3 + beat, lemon);
      c(24, 35, 11, ink);
      c(24, 35, 10, ruby);
      c(23, 33, 8, red);
      c(19, 31, 3, pink, 2);
      b(20, 30, 2, 1, white);
    } else if (name === "boomerang") {
      l(17, 20, 29, 32, 6, amber);
      l(29, 32, 16, 45, 6, gold);
      for (let s of [-1, 1]) l(20, 32 + s * 12, 23, 32 + s * 8, 2, red);
      a.star(26, 32, beat + 1, white);
    } else if (name === "sparkFlask") {
      p(20, 22, 9, 10, ice, blue, white);
      p(19, 20, 11, 5, tan, wood, lemon);
      c(24, 36, 10, ice);
      c(24, 37, 8, purple);
      b(19, 34, 11, 4, violet);
      a.star(22, 36, beat + 1, white);
    } else {
      for (let k = -2; k <= 2; k++) {
        const r = 12 - k * k;
        p(24 - r, 32 + k * 4, 2 * r, 7, gold, amber, lemon);
      }
      c(24, 36, 4, ink);
      q(28 + beat, 19, 6, 5, gold);
      b(30 + beat, 20, 2, 4, ink);
      b(29 + beat, 18, 4, 2, ice);
    }
  } else if (name === "fishingRod") {
    shaft(16, 23);
    l(16, 24, 22, 13, 3, tan);
    l(22, 13, 33, 9 + beat, 2, gold);
    l(33, 9 + beat, 39, 11 + beat, 2, tan);
    c(20, 37, 5, navy);
    c(20, 37, 3, sky);
    l(39, 12 + beat, 43, 33 + beat, 1, ice);
    c(43, 33 + beat, 3, red);
    b(41, 34 + beat, 5, 2, white);
    tip = [43, 35 + beat];
  } else if (name === "drill" || name === "wateringCan") {
    if (name === "drill") {
      p(12, 33, 9, 16, alloy, navy, steel);
      p(6, 26, 22, 16, amber, ruby, lemon);
      for (let k = 0; k < 5; k++) {
        p(
          27 + k * 4,
          27 + k,
          6,
          14 - 2 * k,
          (k + i) % 2 ? alloy : steel,
          navy,
          white,
          1,
        );
      }
      b(10, 32, 13, 4, ink);
      b(12, 33, beat * 2 + 2, 2, lemon);
      tip = [49, 34];
    } else {
      c(12, 35, 9, teal);
      c(12, 35, 6, 0);
      l(25, 39, 40, 27, 5, teal);
      l(36, 25, 42, 31, 4, gold);
      p(13, 27, 20, 19, green, teal, mint, 4);
      a.star(22, 36, 5, lemon);
      for (let k = 0; k < 3; k++)
        c(46 + k * 3, 34 + ((k * 3 + i) % 9), 1, sky, 2);
      tip = [43, 29];
      origin = [11, 39];
    }
  } else {
    shaft(16, 18);
    if (name === "saber") {
      a.poly(
        [
          [12, 34],
          [12, 10],
          [16, 4],
          [21, 10],
          [21, 34],
        ],
        ice,
      );
      b(17, 10, 3, 21, blue);
      b(14, 12, 1, 20, white);
      p(6, 31, 21, 6, gold, amber, lemon);
      c(16, 34, 3, red);
      tip = [16, 4];
    } else if (name === "wand") {
      c(16, 17, 7, navy);
      a.star(16, 17, 9, gold);
      a.star(16, 17, 5, lemon);
      tip = [16, 9];
    } else if (name === "hammer") {
      p(5, 11, 27, 14, alloy, navy, steel);
      p(5, 10, 7, 16, sky, blue, ice);
      p(26, 10, 7, 16, sky, blue, ice);
      b(15, 13, 4, 9, gold);
      tip = [33, 17];
    } else if (name === "boxingMitt") {
      p(9, 28, 15, 11, red, ruby, white);
      p(5, 14, 23, 18, red, ruby, pink, 6);
      c(26, 26, 5, ruby);
      b(9, 20, 5, 3, white);
      b(10, 35, 13, 3, gold);
      tip = [16, 13];
    } else if (name === "pickaxe") {
      a.poly(
        [
          [3, 23],
          [6, 15],
          [13, 12],
          [24, 12],
          [32, 17],
          [35, 24],
          [24, 18],
          [12, 18],
        ],
        alloy,
      );
      b(9, 13, 16, 2, white);
      p(13, 10, 8, 10, amber, wood, lemon);
      tip = [34, 23];
    } else if (name === "shovel") {
      a.poly(
        [
          [7, 15],
          [16, 6],
          [26, 15],
          [23, 27],
          [9, 27],
        ],
        alloy,
      );
      a.poly(
        [
          [9, 15],
          [16, 8],
          [16, 25],
          [10, 25],
        ],
        steel,
      );
      b(14, 19, 5, 10, navy);
      tip = [16, 6];
    } else if (name === "axe") {
      a.poly(
        [
          [9, 12],
          [18, 13],
          [28, 8],
          [33, 16],
          [32, 26],
          [19, 21],
          [9, 21],
        ],
        blue,
      );
      l(28, 10, 31, 23, 4, ice);
      p(12, 10, 8, 13, tan, wood, lemon);
      tip = [31, 19];
    } else if (name === "net") {
      c(16, 17, 12, red);
      c(16, 17, 10, 0);
      for (let k = -1; k <= 1; k++) {
        l(16 + k * 5, 9, 16 + k * 5, 25, 1, sky);
        l(8, 17 + k * 5, 24, 17 + k * 5, 1, ice);
      }
      tip = [16, 6];
    } else if (name === "wrench") {
      l(16, 42, 16, 16, 6, alloy);
      l(14, 40, 14, 19, 2, steel);
      c(16, 16, 9, steel);
      b(12, 5, 8, 13, 0);
      c(16, 42, 5, navy);
      c(16, 42, 2, sky);
      tip = [16, 8];
    }
    a.star(14 + beat, 14 + R(S(i) * 3), i === 2 || i === 3 ? 3 : 1, white);
  }
  a.outline();
  return { art: a, origin, tip };
});
export const projectile = cache(function projectile(name, i = 0) {
  const a = new Pic(40),
    t = (tau * i) / 8,
    v = R(S(t) * 2);
  const gem = (m, d, h) => {
    a.dot(20, 20, 7, d);
    a.dot(19, 19, 6, m);
    a.dot(17, 17, 2, h);
  };
  switch (name) {
    case "rocket":
      a.poly(
        [
          [9, 16],
          [4, 20],
          [9, 24],
        ],
        amber,
      );
      a.l(5 + v, 20, 12, 20, 3, lemon);
      a.panel(10, 15, 18, 11, white, alloy, ice);
      a.poly(
        [
          [25, 15],
          [33, 20],
          [25, 26],
        ],
        red,
      );
      for (const d of [-1, 1]) a.l(10, 20 + d * 7, 15, 20 + d * 4, 3, red);
      a.dot(20, 20, 3, navy);
      a.dot(20, 20, 2, sky);
      break;
    case "arrow":
    case "dart":
      a.l(9, 20, 29, 20, 2, name === "dart" ? ice : tan);
      for (let d of [-1, 1]) a.l(8, 20 + 4 * d, 15, 20, 3, red);
      if (name === "dart") a.b(28, 16, 4, 9, ruby);
      else
        a.poly(
          [
            [26, 15],
            [33, 20],
            [26, 26],
          ],
          gold,
        );
      break;
    case "disc":
      for (let j of [-1, 1])
        a.l(
          20,
          20,
          20 + 12 * C(t + j),
          20 + 12 * S(t + j),
          5,
          j === 1 ? gold : amber,
        );
      break;
    case "bomb":
      gem(red, ruby, white);
      a.star(22, 11, 3 + v, gold);
      break;
    case "float":
      gem(white, red, ice);
      a.b(13, 19, 15, 5, red);
      a.b(19, 7, 3, 9, amber);
      break;
    case "snowball":
      gem(ice, sky, white);
      a.star(22, 17, 3, white);
      break;
    case "bubble":
      a.dot(20, 20, 8, sky);
      a.dot(20, 20, 6, 0);
      a.dot(15, 16, 2, white);
      a.star(26, 20 + v, 2, pink);
      break;
    case "star":
    case "impact":
    case "shock":
    case "slash":
      a.place(G.effect(name, (i + 1) % 9), 20, 20, 36, 36, 0.54);
      break;
    case "log":
      a.panel(9, 15, 19, 11, tan, wood, gold);
      a.dot(28, 20, 5, gold);
      a.dot(28, 20, 3, wood);
      break;
    case "butterfly":
    case "swarm":
      for (const d of [-1, 1])
        a.dot(20 + d * (6 + v), 18, 5 + v, name === "swarm" ? ice : pink, 6);
      a.q(17, 14, 7, 14, gold);
      a.b(17, 19, 7, 3, ink);
      break;
    case "droplet":
      gem(blue, navy, sky);
      a.poly(
        [
          [15, 16],
          [20, 7],
          [25, 16],
        ],
        blue,
      );
      break;
    case "pea":
      gem(green, teal, mint);
      break;
    case "flask":
    case "plasma":
      gem(purple, navy, ice);
      a.star(19, 20, 4 + v, sky);
      break;
    case "nut":
      a.q(14, 14, 13, 13, alloy, 4);
      a.dot(20, 20, 3, 0);
      break;
    case "ore":
    case "chip":
      a.poly(
        [
          [12, 18],
          [17, 12],
          [26, 11],
          [29, 17],
          [20, 30],
        ],
        name === "ore" ? gold : sky,
      );
      a.star(17, 17, 3, white);
      break;
    default:
      gem(name === "soil" ? tan : alloy, name === "soil" ? wood : navy, white);
  }
  return a.outline();
});
export function equipped(name, i, look = looks[0], flip = false) {
  const art = new Pic(160, 128),
    [kind, ammo] = inventory[name];
  const attack = kind === "thrown" ? "throw" : "punch";
  const f = G.character(
      look,
      attack,
      kind === "thrown"
        ? [0, 1, 2, 2, 3, 4, 5, 5][i]
        : [0, 1, 1, 2, 3, 4, 5, 6][i],
    ),
    it = gear(name, i);
  const arm = kind === "thrown" && i < 4 ? "pawA" : "pawB";
  const [u, v] = f.sockets[arm],
    x =
      80 +
      (flip ? -1 : 1) * (u - 36 + (kind === "launcher" && i !== 4 ? 5 : 0)),
    y = 100 + v - 60;
  let r =
    (kind === "launcher" && name !== "wand") ||
    name === "wateringCan" ||
    name === "drill"
      ? [-0.12, -0.25, -0.14, -0.07, -0.27, -0.14, 0, 0.09][i]
      : kind === "thrown"
        ? 0
        : [0.38, -0.12, -0.34, 0.5, 1.42, 1.8, 1.23, 0.64][i];
  if (name === "fishingRod") r *= 0.45;
  const [px, py] = it.origin,
    [tx, ty] = it.tip;
  const tip = [
    R(x + (flip ? -1 : 1) * ((tx - px) * C(r) - (ty - py) * S(r))),
    R(y + (tx - px) * S(r) + (ty - py) * C(r)),
  ];
  art.place(f.art, 80, 100, 36, 60, 1, flip);
  if (kind !== "thrown" || i <= 3) {
    art.rotate(it.art, x, y, px, py, r, flip);
    const [, col, shade, light] = G.colors[look.color];
    art.dot(x, y, 4, ink);
    art.dot(x, y, 3, shade);
    art.dot(x, y - 1, 2, col);
    art.b(x - 1, y - 2, 2, 1, light);
  }
  return {
    art,
    pivot: [80, 100],
    hand: [x, y],
    tip,
    angle: r,
    ammo,
    fire: i === 4,
  };
}
// Pure game-space preview. Velocity units are pixels per second.
export function flight(name, start, v, t, wind = 0) {
  const g = inventory[name][2] * 360;
  return [
    start[0] + v[0] * t + (wind * t * t) / 2,
    start[1] + v[1] * t + (g * t * t) / 2,
  ];
}
