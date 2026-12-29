import {
  Pic,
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
  A,
  lo,
  hi,
  cap,
  cache,
  blend,
  rng,
} from "./pixel.js";
// surface, sun, middle, cliff, deep, pebble
export const palettes = {
  meadow: ["#6cca41", "#d0fa51", "#2fa958", "#ae5540", "#692c38", "#e58847"],
  frost: ["#d9f2ff", "#ffffff", "#91ddff", "#4679c2", "#353c94", "#78b4f2"],
  dunes: ["#ffcf68", "#fff0a0", "#f39949", "#d7653c", "#86313d", "#ef8c44"],
  orchard: ["#76dc70", "#d7ff77", "#269875", "#277076", "#244063", "#48a378"],
  copper: ["#e67a48", "#ffcb6f", "#b9483b", "#944442", "#59253a", "#c95638"],
  moon: ["#aaa4d6", "#ede0ff", "#78699c", "#675699", "#382968", "#8977bc"],
  dungeon: ["#786aab", "#aa8dd5", "#584984", "#483664", "#241939", "#64487d"],
  deck: ["#5187ba", "#8acfff", "#395998", "#344480", "#202451", "#47588e"],
  timber: ["#db8552", "#ffcb73", "#a74a3c", "#9a4532", "#552036", "#b8623a"],
  moss: ["#40bb98", "#91ed6d", "#198279", "#476782", "#2b345a", "#628e8d"],
  lagoon: ["#21bdea", "#73faff", "#1987d8", "#1667b7", "#243a89", "#498be3"],
  magma: ["#ff772a", "#fffa63", "#ff4728", "#bc3550", "#602450", "#ee4661"],
};
export const materials = Object.keys(palettes);
export const directions = [
  [0, -1, 1],
  [1, 0, 2],
  [0, 1, 4],
  [-1, 0, 8],
];
export function maskAt(grid, x, y, connect = (a, b) => a === b) {
  const a = grid[y]?.[x];
  let out = 0;
  for (const [dx, dy, bit] of directions) {
    const b = grid[y + dy]?.[x + dx];
    if (b != null && connect(a, b)) out |= bit;
  }
  return out;
}
export const tile = cache(function tile(
  type,
  mask = 15,
  view = "top",
  variant = 0,
) {
  const [base, light, mid, soil, deep, rock] = palettes[type],
    a = new Pic(32),
    r = rng(1871 + (variant % 4) * 11297 + materials.indexOf(type) * 43);
  const n = !(mask & 1),
    e = !(mask & 2),
    s = !(mask & 4),
    w = !(mask & 8),
    liquid = ["lagoon", "magma"].includes(type);
  if (view === "face" || (view === "side" && !liquid)) {
    a.b(0, 0, 32, 32, soil);
    for (let k = 0; k < 13; k++) {
      const x = R(r(33)),
        y = R(r(32)),
        v = k % 3;
      if (v) a.q(x - 2, y, 3 + v, 2, blend(deep, soil, 0.68), 1);
      else {
        a.q(x - 4, y, 8, 5, deep, 2);
        a.q(x - 3, y, 6, 3, rock, 1);
        a.b(x - 2, y, 3, 1, blend(rock, light, 0.3));
      }
    }
    if (view === "side" && n) {
      a.b(0, 0, 32, 11, deep);
      for (let i = 0; i < 4; i++) {
        const z = R(r(4));
        a.q(i * 8 - 1, 2, 11, 10 + z, deep, 2);
        a.q(i * 8 - 1, 0, 11, 10 + z, mid, 3);
        a.q(i * 8 - 1, 0, 10, 8 + z, base, 3);
      }
      a.b(0, 0, 32, 6, base);
      a.b(0, 0, 32, 2, light);
      for (let k = 0; k < 5; k++)
        a.b(R(r(31)), 3 + R(r(2)), 2 + R(r(3)), 1, k % 2 ? light : mid);
    }
    if (w) {
      a.b(0, 0, 2, 32, deep);
      a.b(2, 1, 1, 29, n ? mid : rock);
    }
    if (e) a.b(30, 0, 2, 32, deep);
    if (s) {
      a.b(0, 28, 32, 4, deep);
      a.b(0, 31, 32, 1, ink);
    }
  } else {
    a.b(0, 0, 32, 32, base);
    if (liquid) {
      for (let j = 0; j < 7; j++) {
        const y = (j * 11) % 32,
          x = (j * 19 + variant * 2) % 32;
        for (let k = 0; k < 4 + (j % 5); k++)
          a.px(
            (x + k) % 32,
            y + R(S((k + variant) * 0.7)),
            j % 2 ? mid : light,
          );
      }
    } else if (["dungeon", "deck", "timber"].includes(type)) {
      const step = type === "timber" ? 8 : 16;
      for (let y = 0; y < 32; y += step)
        for (let x = -((y / step) % 2) * 8; x < 32; x += 16) {
          a.b(x, y, 16, step, mid);
          a.q(x + 1, y, 15, step - 1, base, 1);
          a.b(x + 2, y, 13, 1, light);
          a.b(x + 3, y + 4, 5, 1, blend(mid, base, 0.7));
          if (type === "deck")
            for (let j of [2, 12]) a.b(x + j, y + 2, 2, 2, mid);
          if (type === "timber") a.b(x + 2, y + 3, 1, 1, mid);
        }
    } else {
      for (let k = 0; k < 9; k++) {
        let x = R(r(30)),
          y = R(r(31));
        a.b(x, y, 2 + R(r(2)), 1, k % 3 ? blend(mid, base, 0.62) : light);
        if (k % 4 === 0 && type !== "frost") a.b(x + 1, y - 1, 1, 1, mid);
      }
    }
    for (let v = 0; v < 32; v++) {
      const offset = 1 + ((v + 3) % 9 < 3 ? 1 : 0);
      if (n) {
        a.b(v, 0, 1, 1 + offset, light);
        a.px(v, 0, liquid ? white : deep);
      }
      if (w) {
        a.b(0, v, offset, 1, light);
        a.px(0, v, liquid ? white : deep);
      }
      if (s) {
        a.b(v, 29 - offset, 1, 3 + offset, mid);
        a.px(v, 31, deep);
      }
      if (e) {
        a.b(29, v, 3, 1, mid);
        a.px(31, v, deep);
      }
    }
  }
  return a;
}, 3000);
export const roads = ["asphalt", "clay", "bridge", "circuit"];
export const road = cache(function road(
  style = "asphalt",
  mask = 10,
  lanes = 2,
) {
  if (!Number.isInteger(lanes) || lanes < 1 || lanes > 4)
    throw RangeError("Use one to four lanes");
  const a = new Pic(64),
    half = [0, 13, 20, 24, 28][lanes],
    turn = [3, 6, 9, 12].includes(mask),
    cross = [7, 11, 13, 14, 15].includes(mask);
  const [base, edge, dash, lip] = {
    asphalt: ["#505071", "#272044", "#fff5d5", "#fb4b54"],
    clay: ["#d96d45", "#983d39", "#fff1ba", "#ffc16b"],
    bridge: [tan, wood, lemon, "#ffd47d"],
    circuit: ["#494492", "#191638", sky, "#687eff"],
  }[style];
  const horiz = !!(mask & 10),
    vert = !!(mask & 5);
  for (let j = 0; j < 64; j++)
    for (let i = 0; i < 64; i++) {
      const x = i - 31.5,
        y = j - 31.5;
      let axis, dist, along;
      if (turn) {
        const u = mask & 2 ? 63.5 - i : i + 0.5,
          v = mask & 4 ? 63.5 - j : j + 0.5;
        dist = Math.hypot(u, v) - 32;
        along = Math.atan2(v, u) * 32;
      } else {
        const dw = horiz
          ? Math.hypot(
              y,
              (x < 0 && !(mask & 8)) || (x > 0 && !(mask & 2)) ? x : 0,
            )
          : 1e3;
        const dh = vert
          ? Math.hypot(
              x,
              (y < 0 && !(mask & 1)) || (y > 0 && !(mask & 4)) ? y : 0,
            )
          : 1e3;
        axis = dw < dh;
        dist = mask ? lo(dw, dh) : Math.hypot(x, y);
        along = axis ? i : j;
      }
      const u = A(dist);
      if (u > half + 3) continue;
      let col = base;
      if (u >= half + 2) col = edge;
      else if (u >= half - 1) col = Math.floor(along / 6) % 2 ? lip : dash;
      else if (u >= half - 2) col = edge;
      else {
        if (style === "bridge" && Math.floor(along) % 8 === 0) col = edge;
        if (style === "circuit" && u > half - 4) col = lip;
        const dots = Math.floor(along) % 12;
        if (!cross || hi(A(x), A(y)) > half + 1) {
          for (let k = 1; k < lanes; k++)
            if (A(u - A(half - (2 * half * k) / lanes)) < 0.86 && dots < 7)
              col = k === lanes / 2 && style === "asphalt" ? gold : dash;
        }
        if (col === base && (i * 219 + j * 83) % 137 < 3)
          col = blend(base, edge, 0.14);
      }
      a.px(i, j, col);
    }
  return a;
}, 280);
export function diamond(src, material = "meadow", rise = 0, mask = 0) {
  const a = new Pic(64, 32 + rise),
    [, light, mid, soil, deep, rock] = palettes[material];
  for (let x = 0; x < 64; x++) {
    const d = A(x - 31.5),
      top = Math.floor(d / 2),
      bottom = 32 - top;
    for (let y = top; y < bottom; y++) {
      const u = cap(Math.floor(y - 15.5 + (x - 31.5) * 0.5 + 16), 0, 31),
        v = cap(Math.floor(y - 15.5 - (x - 31.5) * 0.5 + 16), 0, 31);
      a.px(x, y, src.at(u * (src.w / 32), v * (src.h / 32)));
    }
    for (let y = 0; y < rise; y++) {
      const shaded = x >= 32,
        k = (x * 13 + y * 7) % 58;
      let col = shaded ? deep : soil;
      if (y === 0) col = mid;
      if (y === 1 && !shaded) col = rock;
      if (k < 4 && y > 1) col = shaded ? soil : rock;
      if (y % 12 === 11) col = shaded ? ink : deep;
      a.px(x, bottom + y, col);
    }
  }
  return a;
}
export const fixtures = [
  "ladder",
  "rope",
  "lift",
  "stairs",
  "slopeUp",
  "slopeDown",
  "plate",
  "gate",
  "lever",
  "portal",
  "ramp",
  "finish",
  "rail",
  "lamp",
  "box",
  "oreVein",
  "spruce",
  "oak",
  "palm",
  "bush",
  "flower",
  "rock",
  "mushroom",
  "cactus",
  "coral",
  "reed",
  "cloud",
  "buoy",
  "sign",
  "snowPine",
  "lantern",
  "checkpoint",
];
export const fixture = cache(function fixture(name, i = 0) {
  const p = new Pic(80, 96),
    b = (...v) => p.b(...v),
    q = (...v) => p.q(...v),
    d = (...v) => p.dot(...v),
    l = (...v) => p.l(...v),
    panel = (...v) => p.panel(...v);
  const swing = R(2 * S((tau * i) / 8)),
    r = rng(179);
  const trunk = (x, v, w, ht) => {
    q(x, v, w, ht, ink, 2);
    b(x + 2, v + 1, w - 4, ht - 2, wood);
    b(x + 2, v + 2, 2, ht - 4, tan);
  };
  if (["spruce", "snowPine", "oak", "bush"].includes(name)) {
    const snow = name === "snowPine",
      shrub = name === "bush",
      pine = snow || name === "spruce";
    const top = snow ? white : "#baff5b",
      lit = snow ? "#b2edff" : "#75d939",
      body = snow ? "#65a2d0" : "#28ab4c",
      shadow = snow ? "#42599a" : "#147258";
    if (!shrub) {
      trunk(34, 49, 12, 32);
      l(40, 74, 30, 80, 5, wood);
      l(40, 74, 49, 80, 5, wood);
    }
    if (pine) {
      for (let k = 0; k < 3; k++) {
        const x = 40 + R((k * swing) / 2),
          y = 68 - k * 14,
          w = 23 - 4 * k;
        for (const [inset, color] of [
          [0, ink],
          [2, shadow],
          [5, body],
          [8, lit],
          [12, top],
        ]) {
          p.poly(
            [
              [x - w + inset, y - inset * 0.6],
              [x, y - 30 + inset * 0.52],
              [x + w - inset, y - inset * 0.6],
              [x, y + 4 - inset * 0.64],
            ],
            color,
          );
        }
        if (snow) {
          b(x - w + 6, y - 5, 7, 3, ice);
          b(x + 6, y - 7, 5, 2, ice);
        }
      }
    } else {
      const base = shrub ? 77 : 53;
      const blobs = shrub
        ? [
            [-10, -4, 8],
            [9, -5, 9],
            [0, -9, 11],
          ]
        : [
            [-15, -8, 15],
            [14, -9, 16],
            [0, -18, 22],
            [0, -6, 15],
            [-7, -24, 13],
          ];
      for (const pass of [0, 1, 2, 3])
        for (const [u, v, w] of blobs) {
          const x = 40 + u + swing,
            y = base + v;
          d(
            x - pass,
            y - pass * 2,
            w - pass * 2,
            [ink, shadow, body, lit][pass],
            hi(1, w - 2 * pass - 2),
          );
        }
      for (let j = 0; j < 9; j++) {
        const x = 36 + R(r(19)) - 8 + swing,
          y = base - 8 - R(r(shrub ? 7 : 23));
        q(x, y, 3 + R(r(3)), 2, top, 1);
      }
      if (!shrub)
        for (let j of [-1, 1]) {
          d(40 + 14 * j + swing, 37 + j * 5, 3, red);
          b(39 + 14 * j + swing, 35 + j * 5, 2, 1, lemon);
        }
    }
  } else if (name === "palm") {
    for (let j = 0; j < 8; j++)
      panel(37 + R(4 * S(j * 0.6)), 72 - 5 * j, 9, 8, tan, wood, gold, 1);
    for (let j = -2; j <= 2; j++) {
      const x = 40 + 13 * j + swing,
        y = 27 + A(j) * 10;
      l(39, 39, x, 22 + 4 * A(j), 7, teal);
      l(x, 22 + 4 * A(j), x + 3 * Math.sign(j), y, 6, green);
      l(39, 36, x, 21 + 4 * A(j), 3, mint);
    }
    d(37, 40, 4, wood);
    d(44, 39, 4, tan);
  } else if (
    name === "flower" ||
    name === "reed" ||
    name === "coral" ||
    name === "cactus" ||
    name === "mushroom"
  ) {
    if (name === "mushroom") {
      panel(36, 65, 9, 15, white, tan, lemon);
      d(40, 65, 13, ink, 8);
      d(40, 64, 12, ruby, 7);
      d(38, 62, 9, red, 5);
      d(35, 61, 2, white);
      d(44, 63, 3, pink);
    } else
      for (let j = -1; j <= 1; j++) {
        const x = 40 + 9 * j + swing,
          v =
            78 -
            (name === "flower"
              ? 11
              : name === "reed"
                ? 16
                : name === "cactus"
                  ? 32
                  : 21) +
            A(j) * 6;
        const weight = name === "cactus" ? 8 : name === "coral" ? 4 : 2;
        l(40, 77, x, v + 5, weight + 2, ink);
        l(40, 77, x, v + 5, weight, name === "coral" ? ruby : teal);
        l(x, v + 5, x, v - 2, weight, name === "coral" ? red : green);
        if (name === "flower") {
          d(x, v, 4, j === 0 ? white : pink);
          d(x, v, 2, gold);
        }
        if (name === "reed") b(x - 1, v - 5, 3, 7, gold);
        if (name === "cactus" || name === "coral")
          b(x - 2, v - 2, 2, 5, name === "coral" ? pink : mint);
      }
  } else if (name === "rock" || name === "oreVein") {
    d(39, 69, 16, line, 10);
    d(38, 66, 13, "#655785", 10);
    d(36, 64, 10, "#9e90b8", 6);
    b(31, 60, 10, 2, "#d5cde7");
    if (name === "oreVein")
      for (let j = -1; j <= 1; j++) {
        const u = 40 + j * 10,
          y = 48 + j * j * 6;
        p.poly(
          [
            [u - 5, y + 10],
            [u, y],
            [u + 5, y + 6],
            [u + 3, 69],
            [u - 3, 69],
          ],
          purple,
        );
        l(u - 3, y + 9, u, y + 3, 3, violet);
        p.star(u, y + 6, 3 + swing, ice);
      }
  } else if (name === "cloud") {
    for (const [x, y, w] of [
      [20, 69, 11],
      [39, 62, 17],
      [56, 67, 12],
      [64, 71, 8],
    ]) {
      d(x, y, w, "#91cfff", w * 0.67);
      d(x - 1, y - 3, w - 2, white, w * 0.62);
    }
    q(19, 69, 44, 7, ice);
  } else if (name === "rope") {
    for (let j = 0; j < 32; j++) {
      const x = 40 + R(S((j / 32) * tau) * swing);
      b(x - 3, 48 + j, 7, 1, ink);
      b(x - 2, 48 + j, 5, 1, wood);
      b(x - 2 + (j % 4), 48 + j, 2, 1, lemon);
    }
    panel(35, 64, 11, 7, tan, wood, lemon);
  } else if (name === "ladder") {
    for (let x of [30, 48]) panel(x, 48, 4, 32, tan, wood, gold, 1);
    for (let k = 0; k < 4; k++)
      panel(
        31,
        49 + 8 * k,
        20,
        5,
        name === "ladder" ? tan : lemon,
        wood,
        gold,
        1,
      );
  } else if (
    name === "slopeUp" ||
    name === "slopeDown" ||
    name === "ramp" ||
    name === "stairs"
  ) {
    for (let j = 0; j < 32; j++) {
      const height = name === "stairs" ? 4 * Math.ceil((j + 1) / 4) : j + 1;
      const x = name === "slopeDown" ? 55 - j : j + 24;
      b(x, 80 - height, 1, height, name === "ramp" ? steelShade : wood);
      b(x, 80 - height, 1, lo(height, 3), name === "ramp" ? gold : mint);
    }
  } else if (name === "portal" || name === "gate") {
    q(22, 34, 36, 46, ink, 6);
    q(25, 37, 30, 43, navy, 5);
    q(28, 40, 24, 40, line, 4);
    if (name === "portal") {
      q(29, 42, 22, 35, purple, 4);
      q(32, 45, 16, 31, violet, 4);
      q(35, 47 + swing, 10, 25, ice);
      p.star(28, 44 + swing, 4, white);
    } else
      for (let k = 0; k < 4; k++)
        q(29 + k * 6, 40, 4, hi(3, 40 - 5 * i), steelShade);
    for (let k = 0; k < 5; k++)
      panel(20 + k * 8, 33, 9, 9, k === 2 ? gold : violet, navy, ice);
  } else if (name === "buoy") {
    const v = 70 + swing;
    d(40, 77, 16, ice, 3);
    d(40, 77, 12, blue, 2);
    q(29, v - 7, 23, 14, ink, 6);
    q(31, v - 5, 19, 10, red, 5);
    b(31, v - 1, 19, 3, white);
    panel(37, v - 21, 7, 16, red, ruby, pink);
    d(40, v - 21, 5, ink);
    d(40, v - 21, 3, i < 4 ? lemon : amber);
    if (i < 2) p.star(40, v - 21, 6, white);
  } else if (name === "lamp") {
    trunk(34, 25, 7, 55);
    panel(32, 23, 26, 6, steelShade, navy, silver);
    panel(49, 27, 7, 7, steelShade, navy, silver);
    q(43, 31, 19, 18, ink, 5);
    q(45, 33, 15, 13, amber, 4);
    q(47, 34, 11, 10, gold, 3);
    p.star(52, 39, 5 + swing, white);
    panel(30, 73, 15, 7, steelShade, navy, silver);
  } else if (name === "lantern" || name === "checkpoint" || name === "sign") {
    const flag = name === "checkpoint",
      sign = name === "sign";
    trunk(37, flag ? 38 : 58, 7, flag ? 42 : 22);
    if (flag) {
      for (let j = 0; j < 18; j++)
        b(
          43 + j,
          38 + R(2 * S(j * 0.3 + i)),
          1,
          14 - R(j * 0.44),
          j % 5 ? red : pink,
        );
      d(40, 38, 4, gold);
    } else if (sign) {
      panel(24, 51, 32, 16, tan, wood, gold);
      l(32, 58, 48, 58, 3, white);
      l(43, 54, 48, 58, 3, white);
      l(43, 62, 48, 58, 3, white);
    } else {
      panel(33, 48 + swing, 15, 17, amber, ruby, gold);
      panel(36, 51 + swing, 9, 10, lemon, amber, white);
      b(32, 46 + swing, 17, 4, ink);
      p.star(39, 55 + swing, 3, white);
    }
  } else if (name === "rail" || name === "finish") {
    for (let j = 0; j < 8; j++) {
      if (name === "rail") b(24 + j * 4, 49, 3, 30, tan);
      else
        for (let k = 0; k < 8; k++)
          b(24 + 4 * j, 48 + 4 * k, 4, 4, (k + j) % 2 ? ink : white);
    }
    if (name === "rail")
      for (const y of [53, 70]) panel(24, y, 32, 6, steelShade, line, ice, 1);
  } else if (name === "box") {
    panel(25, 50, 30, 30, tan, wood, gold);
    l(30, 54, 50, 75, 4, wood);
    l(50, 54, 30, 75, 4, wood);
    p.star(40, 65, 3, gold);
  } else if (name === "lever") {
    panel(28, 71, 24, 9, steelShade, navy, sky);
    l(40, 70, 30 + 3 * i, 56, 4, silver);
    d(30 + 3 * i, 55, 5, i < 4 ? red : green);
  } else if (name === "lift") {
    const y = 72 - i * 4;
    panel(19, y, 42, 10, purple, line, violet);
    for (let j = -1; j <= 1; j++) {
      l(35 + j * 12, y + 5, 40 + j * 12, y + 1, 2, gold);
      l(40 + j * 12, y + 1, 44 + j * 12, y + 5, 2, gold);
    }
  } else {
    panel(24, 72, 32, 8, steelShade, line, ice);
    b(27, i < 4 ? 69 : 72, 26, 5, i < 4 ? red : mint);
  }
  return p;
}, 300);
const steelShade = "#6985c5",
  silver = "#b7c8f5";
export function decor(dst, n, x, y, i = 0, s = 1) {
  dst.place(fixture(n, Math.floor(i) % 8), x, y, 40, 80, s);
}
