import {
  Pic,
  G,
  frame,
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
  A,
  lo,
  hi,
  cap,
  cache,
} from "./pixel.js";
export const species = {
  tabby: ["pet", "#ffab41", "#d65538", "#ffe581"],
  corgi: ["pet", "#e7864c", "#a5403c", "#ffcf78"],
  chick: ["pet", gold, amber, lemon],
  bluebird: ["bird", "#419bfe", "#3f50bd", ice],
  gull: ["bird", white, "#81b3e4", ice],
  koi: ["fish", "#ff6841", "#c72857", "#ffbf69"],
  puffer: ["fish", "#ffce42", "#ed7044", lemon],
  reefShark: ["fish", "#618fec", "#3e46a0", "#96e9ff"],
  turtle: ["pet", "#6cda63", "#188774", "#dbff6c"],
  jelly: ["monster", "#6bdfaa", "#21919b", "#c8ff96"],
  imp: ["monster", "#fa587a", "#a62e64", "#ff9c88"],
  wisp: ["monster", "#c8afff", "#7456c7", "#f8f4ff"],
  bat: ["monster", "#a073ff", "#6140b6", "#e5b1ff"],
  mimic: ["monster", tan, wood, gold],
  bee: ["bug", gold, amber, lemon],
  beetle: ["bug", "#ff4c59", "#aa255a", "#ff9796"],
  spider: ["bug", "#9f67e9", "#5a3493", "#eea6ff"],
  drone: ["monster", sky, blue, ice],
  spikes: ["trap", "#a8dcff", "#5c74bd", white],
  buzzsaw: ["trap", "#c5e2ff", "#7683bf", white],
  snapper: ["trap", red, ruby, pink],
  coil: ["trap", sky, navy, ice],
  boulder: ["obstacle", "#9486b3", "#605384", "#d3cae8"],
  barrel: ["obstacle", tan, wood, lemon],
  stump: ["obstacle", "#bf6742", "#76353f", "#ffc66a"],
  barricade: ["obstacle", amber, ruby, white],
  iceBlock: ["obstacle", "#67d5f9", "#4583d1", ice],
  crystal: ["obstacle", "#c687ff", "#7040c2", "#ffbeeb"],
};
export const lifeNames = Object.keys(species);
export const friendly = lifeNames.slice(0, 9),
  hostile = lifeNames.slice(9, 18),
  traps = lifeNames.slice(18, 22),
  obstacles = lifeNames.slice(22);
export const beast = cache(function beast(name, action = "idle", i = 0) {
  const clip = G.clips[action],
    key = clip.frames[i],
    p = key.pose,
    [kind, m, d, h] = species[name];
  const a = new Pic(72),
    dir = p.flip ? -1 : 1;
  const t = (i * tau) / clip.frames.length,
    fly = kind === "bird" || ["bee", "bat", "drone", "wisp"].includes(name),
    fish = kind === "fish",
    foe = hostile.includes(name);
  const active = /run|swim|walk|flap|glide|dive|climb|shake/i.test(action);
  const attack = /punch|throw|bowl|pop|blow/i.test(action),
    dead = action === "down" || action === "lose";
  const dy = R(p.dip * 0.61) - p.rise - (fly || fish ? R(5 + 2 * S(t)) : 0);
  const x = 36 + dir * cap(p.x + p.lean, -6, 6),
    y = 58 + dy;
  const ox = (u) => x + dir * R(u),
    oy = (v) => y + R(v);
  const b = (u, v, w, z, c) =>
    a.b(ox(u) - (dir < 0 ? w - 1 : 0), oy(v), w, z, c);
  const q = (u, v, w, z, c, r) =>
    a.q(ox(u) - (dir < 0 ? w - 1 : 0), oy(v), w, z, c, r);
  const circle = (u, v, r, c, ry = r) => a.dot(ox(u), oy(v), r, c, ry);
  const l = (u, v, k, n, w, c) => a.l(ox(u), oy(v), ox(k), oy(n), w, c);
  const poly = (pts, c) =>
    a.poly(
      pts.map(([u, v]) => [ox(u), oy(v)]),
      c,
    );
  const glint = (u, v, r) => a.star(ox(u), oy(v), r, white);
  const capY = dead ? 3 : 0,
    j = p.turn * 3 + (attack ? 1 : 0);
  const wing = R((active ? 6 : 3) * S(t)),
    thump = R(C(t) * 2),
    wag = R(p.tail + 2 * S(t));
  let top = -27,
    width = 14,
    eyeY = -15,
    eyes = 6,
    face = true,
    feet = true,
    hands = true;
  const rigid = ["trap", "obstacle"].includes(kind);
  let trigger = null;
  const hurt = action === "hit" && i < 3,
    blink = p.face === "blink" || p.face === "sleep",
    happy = ["happy", "grin", "wink"].includes(p.face);
  const mid = R(2 * S(t)),
    anim = R(3 * C(t));
  function blob(u, v, r, ry, main = m, shade = d, light = h) {
    circle(u, v, r, ink, ry);
    circle(u, v, r - 1, shade, ry - 1);
    circle(u - 1, v - 1, r - 2, main, ry - 2);
    q(u - r * 0.52, v - ry + 2, hi(2, R(r * 0.65)), 2, light, 1);
  }
  function pad(u, v, r, c, sh) {
    circle(u, v, r, ink, r - 1);
    circle(u, v, r - 1, sh, r - 2);
    circle(u, v - 1, r - 2, c, r - 3);
    b(u - 1, v - r + 2, 2, 1, white);
  }
  function eye(u, v, side) {
    if (p.face === "dizzy" || p.face === "ouch" || dead) {
      l(u - 2, v - 2, u + 2, v + 2, 2, ink);
      l(u - 2, v + 2, u + 2, v - 2, 2, ink);
      return;
    }
    if (blink || (happy && (side === 1 || p.face !== "wink"))) {
      b(u - 2, v, 5, 1, ink);
      b(u - 1, v + (blink ? 1 : -1), 3, 1, ink);
      return;
    }
    if (foe || p.face === "focus") {
      b(u + (side > 0 ? -2 : 0), v - 2, 3, 1, ink);
      b(u + side - 1, v - 3, 3, 1, ink);
    }
    q(u - 2, v - 2, 4, 5, ink, 1);
    b(u - 1, v - 1, 1, 1, white);
  }
  function faceAt(v, u = j) {
    if (p.back) return;
    for (const s of [-1, 1]) {
      eye(u + eyes * s, v, s);
      if (!foe) b(u + (eyes + 2) * s - 2, v + 3, 4, 2, pink);
    }
    if (["chick", "gull", "bluebird"].includes(name)) {
      q(u - 4, v, 9, 5, ink);
      b(u - 3, v + 1, 7, 2, amber);
      b(u - 2, v + 1, 4, 1, lemon);
    } else if (p.face === "gasp" || p.face === "puff" || p.face === "sleep") {
      circle(u, v + 4, 2, ink);
      b(u - 1, v + 5, 2, 1, red);
    } else if (p.face === "sad" || p.face === "ouch" || dead) {
      b(u - 2, v + 3, 5, 1, ink);
      b(u - 3, v + 4, 1, 1, ink);
      b(u + 3, v + 4, 1, 1, ink);
    } else {
      b(u - 3, v + 3, 7, 2, ink);
      b(u - 2, v + 5, 5, 1, ink);
      if (foe) {
        b(u - 2, v + 3, 1, 2, white);
        b(u + 2, v + 3, 1, 2, white);
      }
      if (happy) {
        b(u - 1, v + 5, 3, 1, pink);
      }
      if (name === "corgi" || name === "tabby") {
        b(u - 2, v, 5, 2, ink);
        b(u, v + 1, 1, 3, ink);
      }
    }
  }
  if (!rigid && !fish && !fly && name !== "jelly" && name !== "spider") {
    for (const k of [0, 2]) {
      const fx = R(p.feet[k] * 0.86),
        fy = p.feet[k + 1] - hi(0, dy);
      pad(
        fx,
        fy - 2,
        4,
        name === "chick" ? gold : m,
        name === "chick" ? amber : d,
      );
    }
  }
  if (name === "tabby" || name === "corgi") {
    const dog = name === "corgi";
    l(-7, -6, -17, -7, 7, ink);
    l(-17, -7, -19, -14 - wag, 7, ink);
    l(-7, -6, -17, -7, 5, d);
    l(-17, -7, -19, -14 - wag, 5, m);
    b(-21, -15 - wag, 5, 3, dog ? white : d);
    for (const s of [-1, 1]) {
      const u = s * (11 + lo(1, thump)),
        v = -32 - p.ear;
      if (dog) {
        q(s * 11 - 4, -27 - p.ear, 9, 14, ink, 3);
        q(s * 11 - 3, -26 - p.ear, 7, 11, d, 2);
        b(s * 11 - 2, -24 - p.ear, 4, 5, pink);
        continue;
      }
      poly(
        [
          [s * 3, -21],
          [u, v],
          [s * 13, -20],
          [s * 13, -15],
        ],
        ink,
      );
      poly(
        [
          [s * 5, -20],
          [u, v + 3],
          [s * 12, -18],
        ],
        m,
      );
      poly(
        [
          [s * 8, -20],
          [u, v + 6],
          [s * 11, -18],
        ],
        pink,
      );
    }
    top = -32;
    eyeY = -16;
    blob(0, -11, 13, 11);
    q(-7, -13, 15, 11, white, 4);
    b(-10, -8, 21, 3, dog ? red : teal);
    q(-2, -8, 5, 5, gold, 1);
    b(0, -7, 1, 2, lemon);
    blob(0, -17, 15, 11);
    if (!p.back) {
      if (dog) {
        q(-2 + j, -25, 5, 12, white);
        q(-10 + j, -22, 8, 10, d, 3);
        q(j - 10, -15, 21, 8, white, 3);
      } else {
        for (let k = -1; k <= 1; k++)
          b(k * 4 - 1, -26, 2, 3 + (k === 0 ? 2 : 0), d);
        q(j - 6, -15, 13, 7, white, 3);
      }
    }
  } else if (fish) {
    const puff = name === "puffer",
      shark = name === "reefShark";
    top = shark ? -31 : -27;
    eyeY = -14;
    feet = false;
    hands = false;
    const tail = -13 - wag;
    poly(
      [
        [-10, -16],
        [-24, tail - 8],
        [-22, tail],
        [-24, tail + 8],
        [-9, -10],
      ],
      ink,
    );
    poly(
      [
        [-11, -15],
        [-22, tail - 5],
        [-20, tail],
        [-22, tail + 5],
        [-10, -11],
      ],
      m,
    );
    poly(
      [
        [-8, -19],
        [-5, -29 - mid],
        [5, -20],
      ],
      ink,
    );
    poly(
      [
        [-7, -19],
        [-4, -26 - mid],
        [3, -20],
      ],
      m,
    );
    if (puff)
      for (let k = 0; k < 12; k++)
        l(
          10 * C((k * tau) / 12),
          -13 + 9 * S((k * tau) / 12),
          15 * C((k * tau) / 12),
          -13 + 14 * S((k * tau) / 12),
          3,
          d,
        );
    blob(0, -13, puff ? 14 : 16, puff ? 13 : 11);
    q(-11, -11, 23, 7, puff ? lemon : white, 3);
    if (!shark && !puff) {
      b(-10, -20, 4, 8, white);
      q(0, -22, 7, 6, white);
      b(-4, -20, 3, 3, white);
    }
    if (shark) {
      b(-12, -15, 1, 3, d);
      b(-10, -16, 1, 4, d);
    }
    pad(-11, -7 + mid, 5, m, d);
    if (!p.back) {
      eye(7 + j, -15, 1);
      b(10 + j, -11, 5, 2, ink);
      if (shark) {
        b(11 + j, -11, 1, 2, white);
        b(13 + j, -11, 1, 2, white);
      } else b(5 + j, -11, 4, 2, pink);
    }
    face = false;
  } else if (["chick", "gull", "bluebird", "bee", "bat"].includes(name)) {
    for (const s of [-1, 1]) {
      const u = s * (name === "chick" ? 13 : 21),
        v = -16 - wing + R(0.4 * (p.hands[s < 0 ? 1 : 3] + 8));
      if (name === "bat") {
        poly(
          [
            [s * 6, -17],
            [u, v - 8],
            [u, v + 5],
            [s * 15, v + 2],
            [s * 12, v + 9],
            [s * 9, v + 4],
            [s * 5, -5],
          ],
          ink,
        );
        poly(
          [
            [s * 8, -15],
            [u - s * 2, v - 5],
            [u - s * 2, v + 1],
            [s * 15, v],
            [s * 12, v + 5],
            [s * 8, v + 2],
          ],
          purple,
        );
        poly(
          [
            [s * 4, -18],
            [s * 10, -30 - p.ear],
            [s * 12, -15],
          ],
          ink,
        );
        l(s * 8, -20, s * 10, -25 - p.ear, 3, pink);
      } else {
        const col = name === "bee" ? ice : name === "gull" ? white : h;
        l(s * 7, -11, u, v, 8, ink);
        l(s * 7, -11, u, v, 6, col);
        pad(u, v, 5, col, name === "bee" ? sky : d);
        if (name !== "bee") {
          l(s * 11, -11, s * 16, v + 5, 3, d);
          l(s * 11, -12, s * 15, v + 4, 2, m);
        } else {
          l(s * 4, -22, s * 7, -27 + mid, 2, ink);
          circle(s * 7, -27 + mid, 2, ink);
        }
      }
    }
    blob(0, -13, 12, 12);
    eyes = 5;
    hands = false;
    eyeY = -15;
    if (name === "bee") {
      b(-10, -10, 21, 3, line);
      b(-7, -5, 15, 2, line);
    } else if (name !== "bat") {
      q(-8, -13, 17, 10, white, 4);
      l(-2, -23, -5, -26 + mid, 3, m);
      l(0, -23, 1, -27 - mid, 3, m);
    }
  } else if (name === "turtle") {
    blob(-4, -11, 13, 10, teal, "#186763", green);
    q(-14, -12, 11, 6, "#48a456");
    q(-8, -18, 9, 5, "#83d949");
    b(-15, -7, 23, 2, lemon);
    blob(4, -16, 11, 10);
    faceAt(-16, 4 + j);
    face = false;
  } else if (name === "spider" || name === "beetle") {
    for (let k = 0; k < (name === "spider" ? 4 : 3); k++)
      for (let s of [-1, 1]) {
        const u = (13 + k * 2) * s,
          v = -5 - k * 3 + R(2 * S(t + 0.9 * k + s));
        l(s * 8, -10, u, v - 3, 3, ink);
        l(u, v - 3, u + s * 3, v + 5, 3, ink);
        l(u, v - 2, u + s * 2, v + 3, 1, h);
      }
    blob(0, -13, 14, 12);
    hands = false;
    if (name === "beetle") {
      b(-1, -24, 2, 18, ink);
      for (let s of [-1, 1])
        for (let k of [0, 1]) circle(s * (6 + 3 * k), -21 + 6 * k, 2, ink);
    } else {
      for (let s of [-1, 1]) circle(s * 4, -21, 2, red);
    }
    blob(0, -10, 12, 8, name === "spider" ? "#da91ff" : "#ff8d78", d, h);
    eyeY = -11;
    eyes = 5;
  } else if (name === "jelly" || name === "wisp") {
    for (let k = -1; k <= 1; k++) circle(8 * k, -5 + R(S(t + k * 2) * 2), 5, d);
    const squish = lo(2, R(p.dip / 2));
    blob(0, -13, 14 + squish, 12 - squish);
    if (name === "wisp") {
      l(1, -21, 7 + wag, -30, 6, m);
      l(7 + wag, -29, 6 + wag, -32, 2, h);
    } else {
      q(-10, -19, 6, 3, ice);
      b(-5, -21, 4, 2, white);
      b(6, -6, 3, 2, teal);
    }
    eyeY = -14;
  } else if (name === "imp") {
    for (let s of [-1, 1]) {
      poly(
        [
          [s * 4, -21],
          [s * 13, -31 - p.ear],
          [s * 13, -14],
        ],
        ink,
      );
      poly(
        [
          [s * 6, -19],
          [s * 12, -28 - p.ear],
          [s * 11, -16],
        ],
        gold,
      );
    }
    blob(0, -13, 14, 13);
    b(-4, -21, 9, 2, d);
    b(-2, -23, 5, 2, d);
    eyeY = -15;
  } else if (name === "drone") {
    for (const s of [-1, 1]) {
      l(s * 8, -12, s * 15, -16 + mid, 5, ink);
      q(14 * s - 3, -16 + mid, 7, 8, blue);
      b(s * 15 - 6, -19 + mid, 13, 2, ink);
      b(s * 15 + R(5 * S(t)) - 2, -19 + mid, 4, 1, white);
      b(s * 15 - 1, -8 + mid, 3, 3 + R(C(t)), lemon);
    }
    q(-13, -23, 27, 19, ink, 4);
    q(-12, -22, 25, 17, blue, 4);
    q(-11, -22, 23, 14, ice, 4);
    q(-10, -19, 21, 10, ink, 3);
    b(-6, -8, 13, 2, m);
    if (!p.back)
      for (let s of [-1, 1])
        q(s * 5 + j - 1, -16, 3, blink ? 1 : 5, happy ? mint : red, 1);
    face = false;
    hands = false;
  } else if (name === "mimic") {
    const v = -23 - (attack ? 6 : hi(0, -mid));
    a.panel(ox(dir > 0 ? -14 : 14), oy(-16), 29, 14, tan, wood, lemon);
    q(-13, v + 4, 27, -9 - v, ink);
    q(-11, -13, 23, 5, ruby);
    q(-5, -11, 11, 4, pink);
    a.panel(ox(dir > 0 ? -14 : 14), oy(v - 2), 29, 10, wood, ruby, tan);
    for (let s of [-1, 1]) {
      b(9 * s - 1, v, 3, 7, gold);
      eye(5 * s, v + 2, s);
    }
    for (let k = -2; k <= 2; k++)
      poly(
        [
          [k * 5 - 2, v + 8],
          [k * 5 + 2, v + 8],
          [k * 5, v + 12],
        ],
        white,
      );
    face = false;
    hands = false;
  } else {
    // Devices use the same timing, posing their mechanisms instead of a face.
    hands = face = feet = false;
    const deploy = dead
      ? 0
      : action === "guard"
        ? 1
        : attack
          ? cap(1 - A(0.48 - i / clip.frames.length) * 2)
          : cap(0.55 + mid * 0.19 - p.dip * 0.05);
    if (kind === "trap" && !dead && action !== "sleep") {
      if (name === "spikes" && deploy > 0.35)
        trigger = [x - 15, y - 9 - R(deploy * 21), 31, 1 + R(deploy * 21)];
      if (name === "coil") trigger = [x - 18, y - 31, 37, 22];
      if (name === "snapper" && deploy < 0.52)
        trigger = [x - 12, y - 21 - R(deploy * 9), 25, 11];
      if (name === "buzzsaw") trigger = [x - 14, y - 29, 29, 29];
    }
    const panel = (u, v, w, z, c, sh, lit, r = 2) =>
      a.panel(ox(dir > 0 ? u : u + w - 1), oy(v), w, z, c, sh, lit, r);
    if (name === "spikes" || name === "buzzsaw" || name === "coil") {
      panel(-15, -8, 31, 10, navy, line, violet);
      for (let k = -1; k <= 1; k++)
        b(k * 10 - 2, -5, 5, 2, deploy > 0.63 ? red : gold);
      if (name === "spikes")
        for (let k = -1; k <= 1; k++) {
          const tip = -9 - R(deploy * (k === 0 ? 21 : 16));
          poly(
            [
              [k * 10 - 5, -8],
              [k * 10, tip],
              [k * 10 + 5, -8],
            ],
            ink,
          );
          poly(
            [
              [k * 10 - 4, -8],
              [k * 10, tip + 3],
              [k * 10 + 4, -8],
            ],
            m,
          );
          b(k * 10 - 1, tip + 5, 1, hi(0, -tip - 14), white);
        }
      if (name === "buzzsaw") {
        for (let k = 0; k < 9; k++) {
          const r = t * 0.66 + (k * tau) / 9;
          poly(
            [
              [9 * C(r), -15 + 9 * S(r)],
              [16 * C(r + 0.2), -15 + 16 * S(r + 0.2)],
              [10 * C(r + 0.55), -15 + 10 * S(r + 0.55)],
            ],
            m,
          );
        }
        blob(0, -15, 11, 11);
        circle(0, -15, 6, navy);
        circle(0, -15, 4, red);
        circle(0, -15, 2, gold);
        b(6 * C(t), -15 + 6 * S(t), 2, 2, white);
      }
      if (name === "coil") {
        for (let k = 0; k < 3; k++)
          panel(-9, -13 - k * 5, 19, 6, blue, navy, sky);
        blob(0, -26, 7, 6);
        for (let s of [-1, 1]) {
          l(5 * s, -26, 16 * s, -22 + anim, 2, ice);
          l(s * 16, -22 + anim, s * 12, -17, 2, sky);
          l(s * 12, -17, s * 18, -10 - mid, 2, white);
        }
      }
    } else if (name === "snapper") {
      l(0, -1, 0, -19, 6, green);
      l(0, -5, -11, -10, 5, teal);
      l(0, -5, 11, -11, 5, green);
      const v = -17 - R(9 * deploy);
      blob(0, v, 13, 7);
      q(-12, v + 1, 25, 6, ink);
      q(-12, -16, 25, 6, m);
      for (let k = -2; k <= 2; k++) {
        b(k * 4 - 1, v + 3, 2, 3, white);
        b(k * 4 - 1, -17, 2, 3, white);
      }
      b(-7, v - 4, 4, 3, white);
      b(5, v - 5, 2, 2, white);
    } else if (
      name === "iceBlock" ||
      name === "barrel" ||
      name === "barricade"
    ) {
      if (name === "barricade") {
        for (let s of [-1, 1]) {
          panel(10 * s - 2, -18, 5, 19, tan, wood, gold);
          b(10 * s - 5, -1, 11, 3, ink);
        }
        for (let v of [-22, -11]) {
          panel(-17, v, 35, 9, white, amber, white);
          for (let k = -14; k <= 9; k += 9) l(k, v + 6, k + 4, v + 2, 3, red);
        }
        circle(0, -25, 4, ruby);
        circle(0, -25, 2, deploy > 0.5 ? gold : red);
      } else {
        panel(-12, -25, 25, 26, m, d, h, 4);
        if (name === "barrel") {
          for (let k = -1; k <= 1; k++) b(k * 6, -23, 1, 22, d);
          for (const v of [-21, -8]) panel(-14, v, 29, 6, navy, line, sky);
        } else {
          l(-8, -11, 1, -20, 2, white);
          l(-5, -7, 8, -20, 1, white);
        }
      }
    } else if (name === "stump") {
      panel(-11, -20, 23, 21, tan, wood, gold);
      b(-8, -16, 2, 15, wood);
      b(4, -19, 2, 19, wood);
      for (let s of [-1, 1]) l(s * 7, -6, s * 15, 0, 4, wood);
      circle(0, -20, 12, wood, 5);
      circle(0, -21, 10, gold, 4);
      circle(0, -21, 6, wood, 2);
      circle(0, -21, 4, tan, 1);
      l(5, -24, 9 + mid, -30, 3, teal);
      l(9 + mid, -29, 15 + mid, -29, 3, green);
    } else if (name === "crystal") {
      for (const k of [-1, 1, 0]) {
        const v = k ? -22 : -32,
          u = 13 * k;
        poly(
          [
            [k * 6, 0],
            [u - 6, v + 9],
            [u, v],
            [u + 6, v + 9],
            [k * 6 + 4, 0],
          ],
          d,
        );
        poly(
          [
            [k * 6, 0],
            [u - 6, v + 9],
            [u, v],
            [u, v + 10],
          ],
          m,
        );
        l(u - 4, v + 7, u, v + 2, 2, h);
      }
    } else {
      blob(-3, -12, 14, 13);
      blob(9, -7, 9, 7);
      q(-9, -20, 7, 5, h);
      b(-11, -10, 6, 3, d);
      b(1, -16, 3, 3, d);
    }
    glint(-6 + R(6 * C(t)), name === "spikes" ? -5 : -16 + mid, 1 + (i % 2));
    if (action === "hit" || dead) {
      l(0, -18, -4, -12, 2, ink);
      l(-4, -12, 2, -10, 2, ink);
      l(2, -10, 0, -5, 2, ink);
    }
  }
  if (face) faceAt(eyeY);
  if (hands)
    for (let k of [0, 2]) {
      const u = R(p.hands[k] * 0.87),
        v = R(p.hands[k + 1] * 0.82);
      l(k ? 8 : -8, -8, u, v, 4, d);
      pad(u, v, 4, m, d);
    }
  if (hurt)
    for (let u = 0; u < a.pixels.length; u++)
      if (a.pixels[u] === G.pack(m)) a.pixels[u] = G.pack(white);
  a.outline();
  const anchors = {
    pawA: [ox(R(p.hands[0] * 0.87)), oy(R(p.hands[1] * 0.82))],
    pawB: [ox(R(p.hands[2] * 0.87)), oy(R(p.hands[3] * 0.82))],
    head: [x, oy(top)],
    mouth: [ox(fish ? 13 : j), oy(eyeY + 4)],
    chest: [x, oy(-10)],
  };
  return {
    art: a,
    sockets: anchors,
    body: [x - 11, y - 22, 23, 22],
    trigger,
    active: !dead && (kind !== "trap" || !!trigger),
  };
}, 500);
export function life(pic, name, action, ms, x, y, scale = 1, flip = false) {
  pic.place(
    beast(name, action, frame(action, ms)).art,
    x,
    y,
    36,
    60,
    scale,
    flip,
  );
}
