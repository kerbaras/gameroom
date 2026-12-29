import {
  Pic,
  G,
  ink,
  line,
  white,
  gold,
  lemon,
  red,
  sky,
  ice,
  blue,
  navy,
  violet,
  R,
  S,
  C,
  A,
  lo,
  cap,
  lerp,
  cache,
  blend,
  rng,
  actor,
  shadow,
  looks,
  effect,
} from "./pixel.js";
import { tile, road, decor, diamond, maskAt } from "./terrain.js";
import { W, H, project, solid, gateState } from "./maps.js";
import { ride } from "./vehicles.js";
import { life } from "./life.js";
import { equipped, gearIndex, projectile, inventory } from "./gear.js";
const themes = {
  morning: [
    "#3b7df4",
    "#4bd9ff",
    "#ffefae",
    "#80c9ee",
    "#5396cc",
    "#3476ae",
    "#256579",
  ],
  sunset: [
    "#47239e",
    "#fc77ad",
    "#ffcc72",
    "#e5758f",
    "#aa508c",
    "#653e89",
    "#3b386e",
  ],
  winter: [
    "#565bd8",
    "#7fc8ff",
    "#fff3ea",
    "#bfdaf6",
    "#8aa9df",
    "#6373b2",
    "#425c9f",
  ],
  lagoon: [
    "#257fea",
    "#54ddff",
    "#fff6b8",
    "#87d9d0",
    "#3cb4b9",
    "#18859c",
    "#226d86",
  ],
  night: [
    "#1a144a",
    "#2f206b",
    "#933c95",
    "#74439d",
    "#482b83",
    "#39236a",
    "#251846",
  ],
};
export const scenery = cache((style = "morning", seed = 1) => {
  const p = new Pic(W, H),
    r = rng(seed),
    colors = themes[style],
    night = style === "night";
  for (let j = 0; j < H; j++)
    p.b(
      0,
      j,
      W,
      1,
      j < 107
        ? blend(colors[0], colors[1], (Math.floor(j / 3) * 3) / 107)
        : blend(colors[1], colors[2], (Math.floor((j - 107) / 3) * 3) / 80),
    );
  const x = 401 + R(r(119)),
    y = night ? 80 : style === "sunset" ? 131 : 68;
  for (let j = 0; j < 8; j++)
    p.dot(
      x,
      y,
      69 - 5 * j,
      blend(colors[1], night ? violet : lemon, 0.05 + 0.043 * j),
    );
  p.dot(x, y, 32, night ? ice : lemon);
  p.dot(x - 2, y - 2, 29, white);
  if (night) {
    p.dot(x + 12, y - 7, 28, colors[1]);
    for (let j = 0; j < 150; j++) {
      const u = r(W),
        v = r(205);
      if (j % 18) p.px(u, v, white);
      else p.star(u, v, 2, lemon);
    }
  }
  for (let k = 0; k < 12; k++) {
    const u = r(760) - 46,
      v = 24 + r(102),
      scale = 0.4 + r(1.1);
    const light = night
        ? "#7441a3"
        : style === "sunset"
          ? "#ffbb9f"
          : "#fffced",
      shade = night ? "#4d2f91" : style === "sunset" ? "#e56c99" : "#a1e9ff";
    for (let i = 0; i < 2; i++) {
      const col = i ? light : shade;
      for (let j of [-1, 0, 1])
        p.dot(
          u + j * 21 * scale,
          v + S(j * 2 + k) * 4 - i * 3,
          (20 - A(j) * 6) * scale,
          col,
          (16 - A(j) * 6) * scale,
        );
      p.q(u - 48 * scale, v - 1 - i * 3, 100 * scale, 9 * scale, col, 4);
    }
    p.b(u + 38, v + 4, 26, 2, light);
  }
  // Distant peaks have faceted light, snow caps and atmospheric depth.
  for (let k = 0; k < 8; k++) {
    const u = 106 * k - 50,
      v = 95 + r(53),
      w = 55 + r(63);
    p.poly(
      [
        [u - w, 216],
        [u - 13, v + 9],
        [u, v],
        [u + 12, v + 5],
        [u + w, 216],
      ],
      colors[3],
    );
    p.poly(
      [
        [u - 7, v + 7],
        [u, v],
        [u + 12, v + 5],
        [u + w, 216],
        [u + 7, 216],
        [u + 17, v + 35],
      ],
      colors[4],
    );
    p.poly(
      [
        [u - w * 0.32, v + 33],
        [u - 13, v + 9],
        [u, v],
        [u + 12, v + 5],
        [u + w * 0.28, v + 26],
        [u + 11, v + 19],
        [u + 4, v + 25],
        [u - 7, v + 15],
      ],
      night ? colors[4] : style === "sunset" ? "#ffbd9d" : "#e8faff",
    );
  }
  for (let layer = 0; layer < 3; layer++) {
    const color = colors[layer + 4],
      phase = r(7);
    for (let i = 0; i < 640; i += 2) {
      const v = R(
        165 + layer * 23 + 12 * S(i * 0.04 + layer) + 16 * C(i * 0.021 + phase),
      );
      p.b(i, v, 2, 230, color);
      if (i % 6 === 0) {
        const height = R(6 + r(11) + layer * 4);
        p.poly(
          [
            [i - 5, v + 5],
            [i, v - height],
            [i + 6, v + 5],
          ],
          color,
        );
      }
    }
  }
  for (let j = 0; j < 155; j++) {
    p.b(
      0,
      200 + j,
      640,
      1,
      blend(
        night ? "#513585" : style === "sunset" ? "#d16b99" : "#45c7ef",
        colors[5],
        j / 140,
      ),
    );
    if (j % 2)
      p.b(
        x - 50 + r(60),
        200 + j,
        9 + r(44),
        1,
        night ? violet : style === "sunset" ? gold : ice,
      );
    for (let k = 0; k < 2; k++)
      p.b(r(640), j + 200, 4 + r(28), 1, blend(colors[4], white, 0.23));
  }
  return p;
}, 12);
function background(p, style, seed, ms) {
  p.blit(scenery(style, seed), 0, 0);
  const r = rng(seed);
  for (let k = 0; k < 4; k++)
    decor(
      p,
      "cloud",
      ((ms * (0.007 + k * 0.001) + k * 169) % 760) - 55,
      34 + r(76),
      0,
      0.47 + 0.17 * k,
    );
}
function skyBits(p, seed, ms, snow = false) {
  const r = rng(seed + 3324);
  for (let i = 0; i < (snow ? 75 : 23); i++) {
    const x = (r(640) + ms * 0.009) % 640,
      y = (r(350) + ms * (snow ? 0.035 : 0.012)) % 352;
    if (snow) p.b(x, y, 2, 2, white);
    else if (i % 4 === 0) p.star(x, y, R(2 + S(ms * 0.004 + i)), lemon);
    else p.b(x, y, 3, 1, lemon);
  }
}
function scatter(p, map, ms) {
  for (const e of map.entities)
    if (["rock", "flower", "palm", "bush", "spruce"].includes(e.name))
      decor(p, e.name, e.x, e.y, ms / 220, 0.89);
}
function collect(p, x, y, ms) {
  p.place(G.item("coin", Math.floor(ms / 104) % 8), x, y, 36, 36, 0.77);
}
function surface(p, map, ms, state) {
  const garden = map.kind === "gardens",
    k = Math.floor(ms / 130) % 8;
  background(p, garden ? "morning" : "sunset", map.seed, ms);
  if (garden) {
    for (const [x, y] of [
      [29, 288],
      [285, 288],
      [588, 288],
      [633, 288],
    ])
      decor(p, "oak", x, y, k, 1.25);
    for (let i = 0; i < 4; i++)
      decor(p, "cloud", 128 + i * 132, 244 + 9 * S(i + ms * 0.0008), k, 1.55);
  }
  const mask = new Pic(W, H);
  map.grid.forEach((row, y) =>
    row.forEach((c, x) => {
      if (!c) return;
      const adj = maskAt(map.grid, x, y, (a, b) => !!b && a.mat === b.mat);
      mask.blit(tile(c.mat, adj, "side", c.variant), x * 32, y * 32);
    }),
  );
  for (const [x, y, r] of map.craters) {
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++)
        if (i * i + j * j <= r * r) mask.px(i + x, j + y, 0);
  }
  p.blit(mask, 0, 0);
  const switches = gateState(map, state?.players || []);
  if (state?.players) switches.gateOpen = state.unlocked;
  for (const e of map.entities) {
    if (e.name === "coin") {
      if (!e.taken) collect(p, e.x, e.y + S(ms * 0.004 + e.x) * 3, ms + e.x);
      continue;
    }
    if (e.name === "barrel" || e.name === "boulder") {
      if (solid(map, e.x, e.y)) life(p, e.name, "idle", ms, e.x, e.y);
      continue;
    }
    let j = k;
    if (["gate", "plate", "lift"].includes(e.name))
      j = (
        e.name === "plate"
          ? state?.players?.some((p) => A(p.x - e.x) < 17 && A(p.y - e.y) < 6)
          : e.switch === "A"
            ? switches.gateOpen
            : switches.liftRaised
      )
        ? 7
        : 0;
    decor(p, e.name, e.x, e.y, j);
  }
  if (garden) {
    life(
      p,
      "bluebird",
      "flap",
      ms,
      345 + S(ms * 0.0008) * 72,
      74 + 9 * C(ms * 0.002),
      0.92,
    );
    life(p, "tabby", "idle", ms, 93, 32 * map.grid.findIndex((r) => r[1]));
    life(p, "jelly", "idle", ms, 463, 192);
    if (state?.players)
      state.players.forEach((b, i) => {
        if (b.ground) shadow(p, b.x, b.y, 12);
        actor(
          p,
          looks[i],
          state.win
            ? "cheer"
            : b.ground
              ? b.move
                ? "runRight"
                : "idle"
              : b.vy < 0
                ? "jump"
                : "fall",
          ms,
          b.x,
          b.y,
          1,
          b.dir < 0,
        );
      });
    else {
      actor(p, looks[0], "runRight", ms, 72 + ((ms * 0.067) % 161), 288);
      actor(p, looks[1], "wave", ms % 1800, 518, 128);
      actor(p, looks[2], "jump", ms % 1180, 222, 224);
    }
    decor(p, "bush", 13, 359, k, 1.8);
    decor(p, "bush", 625, 360, k, 2);
  } else {
    for (const [i, [x, y]] of map.spawns.entries()) {
      let v = y;
      while (v < H && !solid(map, x, v)) v++;
      if (v >= H) continue;
      shadow(p, x, v);
      const f = equipped(
        i ? "peaCannon" : state?.gear || "rocketPod",
        state?.shot && !i ? 4 : 2,
        looks[i ? 3 : 0],
        !!i,
      );
      p.place(f.art, x, v, 80, 100);
    }
    if (state?.shot) {
      const { path, k } = state.shot;
      for (let i = 0; i <= k; i += 12) p.dot(...path[i], 1, lemon);
      if (path[k])
        p.place(
          projectile(inventory[state.gear][1], Math.floor(k / 18) % 8),
          ...path[k],
          20,
          20,
          0.73,
        );
    }
    if (state?.impact)
      effect(
        p,
        "impact",
        state.impact.x,
        state.impact.y,
        ms - state.impact.at,
        1.85,
      );
    life(p, "gull", "flap", ms, 158 + S(ms * 0.001) * 70, 67, 0.75);
  }
  skyBits(p, map.seed, ms);
}
function paintTop(p, map, ms) {
  const water = map.kind === "regatta",
    vault = map.kind === "vault";
  p.b(0, 0, W, H, vault ? "#170f32" : "#67c842");
  if (vault)
    for (let y = 0; y < 11; y++)
      for (let x = 0; x < 20; x++)
        if (!map.grid[y][x] && map.grid[y + 1]?.[x]) {
          p.blit(tile("dungeon", 10, "face"), x * 32, y * 32 + 6);
          p.b(x * 32, y * 32 + 5, 32, 4, "#997aca");
          p.b(x * 32, y * 32 + 9, 32, 3, "#514477");
          if ((x + y) % 3 === 0)
            decor(p, "lamp", x * 32 + 16, y * 32 + 34, ms / 160, 0.7);
        }
  map.grid.forEach((row, y) =>
    row.forEach((cell, x) => {
      if (cell) {
        const mask = maskAt(map.grid, x, y, (a, b) => a.mat === b.mat);
        p.blit(
          tile(
            cell.mat,
            mask,
            "top",
            water && cell.mat === "lagoon"
              ? Math.floor(ms / 214 + cell.variant) % 4
              : cell.variant,
          ),
          x * 32,
          y * 32,
        );
      }
    }),
  );
}
function overhead(p, map, ms, state) {
  const k = Math.floor(ms / 106) % 8;
  paintTop(p, map, ms);
  scatter(p, map, ms);
  if (map.kind === "regatta") {
    for (let i = 0; i < 8; i++) {
      const x = R(48 + i * 82),
        y = map.route[lo(20, i * 3)][1];
      for (let dir of [-1, 1])
        decor(p, "buoy", x, y + dir * 79 + 4 * S(ms * 0.003 + i), k, 0.72);
      life(
        p,
        i % 2 ? "koi" : "puffer",
        "swim",
        ms + i * 280,
        (x + ms * 0.017) % 640,
        y + (i % 2 ? 63 : -54),
        0.57,
      );
    }
    for (let j = 0; j < 2; j++) {
      const u = ((ms * 0.048 + j * 320 + 104) % 770) - 60,
        x = cap(u, 0, 639);
      const a = Math.floor(x / 32),
        y =
          map.route[a][1] +
          (map.route[a + 1][1] - map.route[a][1]) * (x / 32 - a) +
          (j ? 48 : -31);
      effect(p, "foam", u - 50, y, (ms + j * 95) % 510, 0.9);
      p.place(
        ride(
          j ? "speedboat" : "skiff",
          "right",
          k,
          j,
          looks.slice(j * 2, j ? 6 : 2),
        ),
        u,
        y,
        112,
        96,
        0.79,
      );
    }
  } else if (map.kind === "vault") {
    for (const e of map.entities) {
      if (e.name === "stairs" || e.name === "portal")
        decor(p, e.name, e.x, e.y, k, 0.87);
      else if (e.name === "chest") p.place(G.item("chest", k), e.x, e.y - 8);
      else life(p, e.name, "idle", ms, e.x, e.y);
    }
    for (let i = 0; i < 2; i++) {
      const pos = state?.walkers?.[i] || map.spawns[i];
      shadow(p, ...pos);
      actor(
        p,
        looks[i],
        i ? "idle" : state?.path?.length ? "walkRight" : "ready",
        ms,
        ...pos,
        0.93,
        !i && state?.path?.[0]?.[0] < pos[0],
      );
    }
    map.route
      .slice(1)
      .forEach(([x, y], i) => collect(p, x - 31, y - 10, ms + i * 54));
    life(
      p,
      "bat",
      "flap",
      ms,
      map.route[2][0] + 26,
      map.route[2][1] - 21,
      0.64,
    );
  } else {
    map.roads.forEach((row, y) =>
      row.forEach((present, x) => {
        if (present)
          p.blit(
            road(
              "asphalt",
              maskAt(map.roads, x, y, (a, b) => !!b),
              map.lanes,
            ),
            x * 64,
            y * 64 + 16,
          );
      }),
    );
    decor(p, "finish", map.finish[0] * 64 + 32, map.finish[1] * 64 + 63, 0, 1);
    const r = rng(map.seed);
    for (let i = 0; i < 12; i++) {
      const x = i % 2 ? 4 : 634,
        y = 48 + r(310);
      decor(p, "spruce", x, y, k, 0.76);
    }
    const route = map.route,
      N = route.length;
    for (let i = 0; i < 4; i++) {
      const pos = (ms / 905 + (i * N) / 4 + 0.5) % N,
        j = Math.floor(pos),
        t = pos - j;
      const [u, v] = route[(j + N - 1) % N],
        [x, y] = route[j],
        [a, b] = route[(j + 1) % N];
      const s = 1 - t,
        dx = (x - u) * s + (a - x) * t,
        dy = (y - v) * s + (b - y) * t;
      const xx = x + (u - x) * 0.5 * s * s + (a - x) * 0.5 * t * t,
        yy = y + (v - y) * 0.5 * s * s + (b - y) * 0.5 * t * t;
      const view =
        A(dx) > A(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "front" : "back";
      const offset = ((i % map.lanes) - (map.lanes - 1) / 2) * 8;
      shadow(p, xx, yy + 8, 18);
      p.place(
        ride("kart", view, k, i, [looks[i]]),
        xx - (dy * offset) / 64,
        yy + 10 + (dx * offset) / 64,
        112,
        96,
        0.55,
      );
    }
  }
}
function isometric(p, map, ms) {
  const k = Math.floor(ms / 140) % 8;
  background(p, "lagoon", map.seed, ms);
  for (let y = 0; y < H; y += 32)
    for (let x = 0; x < W; x += 32)
      p.blit(tile("lagoon", 15, "top", (R(x / 32) + k) % 4), x, y);
  for (const [x, y] of [
    [45, 124],
    [537, 315],
    [605, 227],
    [133, 58],
  ])
    life(p, "koi", "swim", ms + x, x, y, 0.67);
  for (let sum = 0; sum <= 16; sum++)
    for (let x = 0; x < 9; x++) {
      const y = sum - x,
        c = map.grid[y]?.[x];
      if (!c) continue;
      const [u, v] = project(map, x, y);
      const mask = maskAt(map.grid, x, y, (a, b) => b.z >= a.z);
      const image = diamond(
        tile(c.mat, mask, "top", c.variant),
        c.mat,
        12 + 12 * c.z,
      );
      p.blit(image, u - 32, v - 16);
      if (c.ramps && sum % 3 === 0) {
        for (let tick = 0; tick < 3; tick++)
          p.l(
            u - 9 + tick * 4,
            v + 2 - tick * 2,
            u - 3 + tick * 4,
            v + 5 - tick * 2,
            1,
            white,
          );
      }
      for (const e of map.entities)
        if (e.x === x && e.y === y)
          decor(p, e.name, u, v + 6, k, e.name === "spruce" ? 0.65 : 0.8);
      for (const [j, pt] of map.spawns.entries())
        if (pt[0] === x && pt[1] === y) {
          const f = equipped(
            j ? "shovel" : "pickaxe",
            gearIndex(ms + j * 450),
            looks[j + 1],
            j === 1,
          );
          shadow(p, u, v + 4);
          p.place(f.art, u, v + 4, 80, 100, 0.8);
        }
    }
  for (const [x, y] of [
    [8, 225],
    [595, 290],
    [77, 317],
    [512, 42],
  ])
    decor(p, "cloud", x + S(ms * 0.001 + x) * 16, y, k, 1.28);
}
function rally(p, map, ms) {
  const lanes = map.lanes,
    k = Math.floor(ms / 93) % 8,
    sz = lo(1.3, 184 / lanes / 66);
  background(p, "sunset", map.seed, ms);
  p.b(0, 169, W, 186, "#5abd5a");
  for (let i = 0; i < 11; i++)
    decor(
      p,
      "oak",
      680 - ((i * 84 + ms * 0.012) % 800),
      180,
      k,
      0.66 + (i % 4) * 0.17,
    );
  for (let i = 0; i < 19; i++)
    decor(p, "bush", 690 - ((i * 46 + ms * 0.035) % 744), 182, k, 0.78);
  for (let i = 0; i < 25; i++)
    p.b(i * 32 - Math.floor((ms * 0.089) % 32), 171, 5, 17, ink);
  p.b(0, 173, W, 5, white);
  for (let i = 0; i <= lanes; i++) {
    const y = R(184 + (i * 146) / lanes);
    if (i < lanes)
      p.b(0, y, 640, Math.ceil(146 / lanes), i % 2 ? "#c55843" : "#de6b45");
    p.b(0, y, W, 2, white);
  }
  const r = rng(map.seed);
  for (let k = 0; k < 84; k++)
    p.b(
      (r(640) + 650 - ((ms * 0.12) % 640)) % 640,
      187 + r(138),
      4 + r(8),
      2,
      "#b34a37",
    );
  const finish = 800 - ((ms * 0.078) % 1080);
  for (let x = 0; x < 3; x++)
    for (let y = 0; y < 18; y++)
      p.b(finish + x * 8, 185 + 8 * y, 8, 8, (x + y) % 2 ? ink : white);
  decor(p, "checkpoint", finish, 185, k);
  for (let i = 0; i < lanes; i++) {
    const u = 118 + R(35 * S(ms * 0.0013 + i * 4 + map.seed)) + i * 125,
      v = 179 + ((i + 1) * 146) / lanes;
    shadow(p, u, v, 33 * sz);
    effect(p, "dust", u - 25 * sz, v, (ms + 120 * i) % 510, sz);
    p.place(
      ride(
        i === 1 ? "rallyCar" : "kart",
        "right",
        k,
        i,
        looks.slice(i * 2, i * 2 + (i === 1 ? 2 : 1)),
      ),
      u,
      v,
      112,
      96,
      sz,
    );
  }
  for (let j = 0; j < 16; j++)
    decor(
      p,
      j % 3 ? "bush" : "flower",
      680 - ((ms * 0.19 + 54 * j) % 754),
      364,
      k,
      1.1,
    );
}
export function projectRoad(map, z, distance, lane = 0) {
  const length = map.route.length,
    dt = (distance + z) / 64,
    f = dt - Math.floor(dt),
    u = map.route[Math.floor(dt) % length],
    v = map.route[(Math.floor(dt) + 1) % length];
  const depth = cap(145 / (145 + z)),
    half = depth * 253;
  return {
    x: 320 + lerp(u.bend, v.bend, f) * (1 - depth) + lane * half,
    y: 94 + depth * 273 + lerp(u.height, v.height, f) * depth,
    scale: depth,
    half,
  };
}
function slopes(p, map, ms) {
  background(p, "winter", map.seed, ms);
  p.b(0, 122, 640, 230, "#cbe6fc");
  const d = ms * 0.085;
  for (let line = 123; line < 352; line++) {
    const z = 145 * (273 / (line - 94) - 1),
      { x, half } = projectRoad(map, z, d),
      seg = Math.floor((z + d) / 20);
    p.b(x - half - 6, line, 2 * half + 12, 1, seg % 2 ? "#8598df" : "#719cda");
    p.b(x - half, line, half * 2, 1, seg % 2 ? "#f6faff" : "#e9f5ff");
    for (let k = 0; k <= map.lanes; k++)
      if (k === 0 || k === map.lanes || seg % 2 === 0)
        p.b(
          x - half + (2 * k * half) / map.lanes,
          line,
          2,
          1,
          k === 0 || k === map.lanes ? (seg % 2 ? red : gold) : "#abd3f0",
        );
  }
  for (let i = 19; i >= 0; i--) {
    const z = i * 52 - (d % 52);
    if (z < 1) continue;
    for (let dir of [-1, 1]) {
      const a = projectRoad(map, z, d, dir * 1.22);
      decor(
        p,
        i % 4 ? "snowPine" : "checkpoint",
        a.x,
        a.y,
        ms / 150,
        2.2 * a.scale,
      );
    }
  }
  for (let i = 0; i < map.lanes; i++) {
    const u = projectRoad(map, 40 + 25 * i, d, (2 * i + 1) / map.lanes - 1);
    const x = u.x + 8 * S(ms * 0.003 + i);
    shadow(p, x, u.y, 41 * u.scale);
    effect(p, "landing", x, u.y - 5, (ms + 71 * i) % 520, 1.33);
    p.place(
      ride(i % 2 ? "skis" : "snowboard", "back", Math.floor(ms / 98) % 8, i, [
        looks[i],
      ]),
      x,
      u.y,
      112,
      96,
      2.05 * u.scale,
    );
  }
  skyBits(p, map.seed, ms, true);
}
export function spaceBG(p, seed, ms) {
  p.blit(spaceSky(seed), 0, 0);
  const r = rng(seed);
  for (let j = 0; j < 82; j++) {
    const v = (r(670) + 1340 - ((ms * (0.02 + (j % 4) * 0.035)) % 670)) % 670,
      y = r(352);
    p.b(v, y, 1 + (j % 6), 1, j % 2 ? sky : white);
  }
}
const spaceSky = cache((seed) => {
  const p = new Pic(W, H),
    r = rng(seed);
  for (let y = 0; y < H; y++)
    p.b(0, y, W, 1, blend("#161344", "#582b93", Math.floor(y / 8) / 44));
  for (let j = 0; j < 480; j++) {
    let x = r(640),
      y = 240 - x * 0.22 + R(r(107) - 52);
    p.dot(x, y, 3 + r(9), r(2) > 1 ? "#452282" : "#4c2a92", r(7) + 1);
  }
  for (let i = 0; i < 310; i++) {
    const x = r(640),
      y = r(352);
    if (i % 22 === 0) p.star(x, y, 3, sky);
    else p.px(x, y, white);
  }
  p.dot(480, 80, 49, "#4a388e");
  p.dot(480, 80, 44, "#b15fe8");
  p.dot(472, 73, 36, "#fc8dcc");
  for (let j = -34; j < 31; j += 6)
    p.b(471, j + 77, lo(32, 42 - A(j)), 2, "#d56bd3");
  for (let i = 0; i < 210; i++)
    p.dot(
      480 + 80 * C(i * 0.015),
      80 + 12 * S(i * 0.015) - 17 * C(i * 0.015),
      3,
      i % 3 ? gold : lemon,
    );
  p.dot(4, 390, 114, blue);
  p.dot(6, 395, 112, sky);
  p.dot(19, 406, 114, navy);
  return p;
}, 6);
export function scene(map, ms = 0, state = null) {
  const p = new Pic(W, H);
  switch (map.kind) {
    case "artillery":
    case "gardens":
      surface(p, map, ms, state);
      break;
    case "circuit":
    case "regatta":
    case "vault":
      overhead(p, map, ms, state);
      break;
    case "quarry":
      isometric(p, map, ms);
      break;
    case "race":
      rally(p, map, ms);
      break;
    case "slope":
      slopes(p, map, ms);
      break;
    case "orbit":
      spaceBG(p, map.seed, ms);
      for (let i = 0; i < 5; i++)
        life(
          p,
          i % 2 ? "bat" : "drone",
          "flap",
          ms + i * 214,
          396 + i * 48 + 20 * C(ms * 0.002),
          154 + S(ms * 0.002 + i * 4) * 86,
        );
      p.place(
        ride(
          "dropship",
          "right",
          Math.floor(ms / 85) % 8,
          1,
          looks.slice(0, 4),
        ),
        156,
        201 + S(ms * 0.002) * 29,
        112,
        96,
      );
      p.place(
        projectile("plasma", Math.floor(ms / 71) % 8),
        258 + ((ms * 0.18) % 368),
        166,
        20,
        20,
      );
      break;
  }
  return p;
}
