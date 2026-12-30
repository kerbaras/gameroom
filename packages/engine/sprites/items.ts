const fist = [
  "..######...",
  ".#ppprrr#..",
  "#pwwprrrr#.",
  "#pprrrrrr#.",
  "#rrrrrrddb#",
  "#rrrrrdbrr#",
  ".#rdddddd#.",
  "..#bbbbbb#.",
  "..#yyyyyy#.",
  "...######..",
];
const pin = [
  "...###...",
  "..#www#..",
  "..#wwb#..",
  "..#rrr#..",
  "..#www#..",
  "..#rrr#..",
  "..#wwb#..",
  ".##wwb##.",
  ".#wwwbb#.",
  "#wwwwwbb#",
  "#wwwwbbb#",
  "#wwwbbbb#",
  "#wwbbbbc#",
  ".#bbbbc#.",
  "..#####..",
];
const storm = [
  ".....#####.....",
  "....#wwbbb#....",
  "..##wbbbbbb##..",
  ".#wbbbbbbbbb#..",
  ".#wb#bbbbb#bb#.",
  "#wbbb#bbb#bbbb#",
  "#bbbbbsssbbbbb#",
  ".#sssssssssss#.",
  "..####yyy####..",
  ".....#yy#......",
  "....#yyyy#.....",
  ".....##y#......",
  ".....#y#.......",
];
const star = [
  ".....##.....",
  "....#ww#....",
  "....#wy#....",
  "...#wyyy#...",
  "###wyyyyy###",
  "#wwyyyyyyyo#",
  ".#yyyyyyyo#.",
  "..#yyyyyo#..",
  "..#yyyyyo#..",
  ".#yyyoooyo#.",
  ".#yo####oo#.",
  ".###....###.",
];
const wing = [
  "........###",
  ".....###ww#",
  "..###wwwww#",
  "##wwwwwww#.",
  "#wwwwwbbb#.",
  "#wwwwww##..",
  "#wwbbbb#...",
  "#bbbbb#....",
  "######.....",
];
import { Art, X, INK, WHITE, GOLD, LEMON, ROSE, IVORY } from "../avatar/pixel";
import { colors } from "../avatar/palette";
export const props = [
  "wings",
  "sunStar",
  "storm",
  "soda",
  "flag",
  "stoplight",
  "ball",
  "pin",
  "glove",
  "shield",
  "balloon",
  "lily",
  "coin",
  "gem",
  "chest",
  "trophy",
  "heart",
  "bell",
  "crate",
  "potion",
  "bomb",
  "key",
  "spring",
  "gift",
] as const;
export const cues = [
  "tap",
  "hold",
  "swipeUp",
  "swipeDown",
  "swipeLeft",
  "swipeRight",
  "shake",
  "tilt",
  "tiltY",
  "blow",
  "doubleTap",
  "punch",
  "block",
] as const;
export const itemNames = [...props, ...cues];
export type Item = (typeof itemNames)[number];
const red = "#f63258",
  dark = "#9b2251",
  mango = "#ff861b",
  ice = "#b3ecff",
  blue = "#2999ff",
  violet = "#7753d2",
  mint = "#58ffb2",
  green = "#138d73",
  tan = "#e79346",
  wood = "#9d4f39";
export function item(name: Item, i = 0, color = 0) {
  const art = new Art(),
    { rect: b, box: q, line: l, stamp } = art;
  const [, main, shade, light] = colors[color]!;
  const t = (i * Math.PI) / 4,
    s = Math.round(2 * Math.sin(t)),
    z = Math.round(2 * Math.cos(t));
  const at = (x = 0, y = 0, d = 1) => art.origin(X + x, X + y, d);
  at();
  function shine(x: number, y: number, r = 2) {
    b(x - r, y, r * 2 + 1, 1, WHITE);
    b(x, y - r, 1, r * 2 + 1, WHITE);
  }
  const drawStar = (x: number, y: number) =>
    stamp(x - 6, y - 6, star, { "#": INK, w: IVORY, y: GOLD, o: mango });
  function panel(
    x: number,
    y: number,
    w: number,
    h: number,
    c: string,
    bright: string,
    r = 2,
  ) {
    q(x, y, w, h, INK, r);
    q(x + 1, y + 1, w - 2, h - 2, c, Math.max(1, r - 1));
    q(x + 1, y + 1, w - 3, h - 4, bright, Math.max(1, r - 1));
  }
  if (name === "wings") {
    for (const d of [-1, 1]) {
      at(0, 0, d);
      for (let j = 0; j < wing.length; j++)
        for (let k = 0; k < 11; k++) {
          const c = (
            { "#": INK, w: WHITE, b: "#b2c8ff" } as Record<string, string>
          )[wing[j]![k]!];
          if (c) b(11 + k * 2, j * 2 - 14 + s * k * 0.45, 2, 3, c);
        }
    }
  } else if (name === "sunStar") {
    drawStar(0, s);
    shine(-7 + z, -6 + s, 2);
  } else if (name === "storm") {
    stamp(-7, -6 + s, storm, {
      "#": INK,
      w: "#e9e6ff",
      b: "#aa8cfa",
      s: "#5b4598",
      y: i % 4 ? GOLD : WHITE,
    });
  } else if (name === "soda" || name === "potion") {
    const soda = name === "soda";
    panel(-5, -14, 10, 9, blue, ice);
    panel(-7, -16, 14, 5, dark, red, 1);
    panel(-10, -7, 20, soda ? 23 : 19, blue, ice, 5);
    q(-8, -4, 16, soda ? 18 : 14, shade, 3);
    q(-7, -4, 13, soda ? 15 : 12, main, 2);
    b(-7, -3, 2, 7, WHITE);
    b(-6, -5, 2, 1, WHITE);
    if (soda) {
      b(-9, 1, 18, 9, IVORY);
      drawStar(0, 5);
    } else {
      b(-2, -2, 4, 10, WHITE);
      b(-5, 1, 10, 4, WHITE);
    }
    for (let j = 0; j < 3; j++)
      b(3 - j * 2, -4 - ((i + j * 3) % 7), 1, 2, WHITE);
  } else if (name === "flag") {
    panel(-12, -14, 4, 30, wood, GOLD, 1);
    panel(-13, -16, 6, 6, mango, GOLD);
    for (let u = 0; u < 5; u++) {
      const y = -12 + Math.round((s * u) / 4);
      b(-9 + u * 4, y - 1, 5, 15, INK);
      for (let v = 0; v < 3; v++)
        b(-9 + u * 4, y + 4 * v, 4, 4, (u + v) % 2 ? INK : IVORY);
    }
  } else if (name === "stoplight") {
    panel(-9, -16, 18, 32, "#281947", "#534374", 4);
    for (let j = 0; j < 2; j++) {
      panel(
        -6,
        -13 + j * 14,
        12,
        12,
        INK,
        j === Number(i > 3) ? (j ? mint : red) : "#362248",
        4,
      );
      if (j === Number(i > 3)) {
        b(-3, -10 + j * 14, 3, 2, WHITE);
        for (const dir of [-1, 1])
          for (let ray = -1; ray <= 1; ray++)
            l(
              dir * 11,
              -7 + j * 14 + ray * 3,
              dir * (12 + (i % 4)),
              -7 + j * 14 + ray * 6,
              2,
              j ? mint : red,
            );
      }
    }
  } else if (name === "ball" || name === "balloon" || name === "bomb") {
    const balloon = name === "balloon",
      bomb = name === "bomb";
    if (bomb) {
      l(2, -8, 5, -15, 3, wood);
      shine(5, -15, 3 + (i % 2));
      b(6 + s * 2, -21 + z, 2, 2, GOLD);
      b(10 + z, -15 + s, 2, 2, mango);
    }
    if (balloon) {
      l(0, 8, s, 18, 1, INK);
      b(-3, 10, 6, 4, shade);
    }
    panel(
      -11,
      -11 + s * +balloon,
      22,
      balloon ? 24 : 22,
      bomb ? "#251947" : shade,
      bomb ? "#524384" : main,
      5,
    );
    b(-7, -7 + s * +balloon, 5, 2, WHITE);
    b(-8, -5 + s * +balloon, 2, 2, WHITE);
    if (name === "ball")
      for (let j = 0; j < 3; j++)
        q(
          2 + Math.cos(t + j * 2.09) * 3,
          -1 + Math.sin(t + j * 2.09) * 3,
          3,
          3,
          INK,
          1,
        );
  } else if (name === "pin") {
    for (let j = 0; j < pin.length; j++)
      stamp(-4 + Math.round(((14 - j) * s) / 14), j - 7, [pin[j]!], {
        "#": INK,
        w: WHITE,
        r: red,
        c: violet,
        b: ice,
      });
  } else if (name === "glove" || name === "punch") {
    stamp(-6, -6 + s, fist, {
      "#": INK,
      w: WHITE,
      r: red,
      b: "#521c40",
      y: GOLD,
      p: "#ff8173",
      d: dark,
    });
    if (name === "punch")
      for (const d of [-1, 1])
        l(6 * d, -5 + s, d * (10 + (i % 3)), -10 + s, 2, GOLD);
  } else if (name === "shield" || name === "block") {
    at(0, s);
    for (let j = 0; j < 21; j++) {
      const w = j < 3 ? 8 + j : j < 12 ? 10 : 21 - j;
      b(-w, j - 10, w * 2, 1, INK);
      if (j !== 0 && j !== 20) b(1 - w, j - 10, w * 2 - 2, 1, ice);
      b(3 - w, j - 10, w * 2 - 6, 1, blue);
    }
    drawStar(0, -1);
    if (name === "block") {
      shine(11, -8, 3);
      shine(-10, 6, 2);
    }
  } else if (name === "lily") {
    at(0, s);
    panel(-17, -5, 34, 13, green, "#51d04a", 5);
    b(-11, -4, 20, 1, "#baff54");
    l(1, 0, 15, 3, 2, green);
    for (const d of [-1, 1]) {
      l(-5, -4, -5 + 6 * d, -7, 4, ROSE);
      l(-5, -5, -5 + 3 * d, -10, 3, IVORY);
    }
    b(-7, -6, 4, 3, GOLD);
  } else if (name === "coin") {
    const w = 3 + Math.round(7 * Math.abs(Math.cos(t)));
    panel(-w, -11, w * 2, 22, mango, GOLD, 4);
    if (w > 6) {
      q(3 - w, -8, 2 * w - 6, 15, mango, 4);
      b(-2, -5, 4, 9, LEMON);
      shine(-4 + s, -7 + z);
    }
  } else if (name === "gem") {
    for (let j = 0; j < 18; j++) {
      let w = j < 5 ? 7 + j : 18 - j;
      b(-w, j - 9, w * 2, 1, INK);
      if (j) b(-w + 2, j - 9, w * 2 - 4, 1, shade);
      if (j) b(-w + 2, j - 9, Math.max(0, w - 1), 1, main);
    }
    b(-8, -5, 15, 2, light);
    shine(s - 4, -6);
  } else if (name === "chest" || name === "crate" || name === "gift") {
    const gift = name === "gift",
      lid = name === "chest";
    panel(-12, -8, 24, 20, gift ? shade : wood, gift ? main : tan);
    if (gift) {
      for (const d of [-1, 1]) panel(d * 4 - 4, -13 + z, 8, 6, mango, GOLD);
      b(-11, -4, 22, 4, GOLD);
      b(-2, -8, 4, 19, GOLD);
    } else if (lid) {
      const h = [0, 1, 3, 6, 7, 6, 4, 1][i]!;
      panel(-12, -10 - h, 24, 11, wood, tan);
      if (h) {
        b(-11, 1 - h, 22, h, INK);
        b(-10, -3, 20, 3, GOLD);
        shine(s, -6);
      }
      panel(-4, -2, 8, 9, mango, GOLD);
      b(-1, 1, 2, 3, INK);
    } else {
      l(-8, -5, 8, 8, 3, wood);
      l(8, -5, -8, 8, 3, wood);
      b(-9, -6, 18, 1, "#ffd377");
      shine(-8 + i * 2, -6, 1 + Math.abs(s));
    }
  } else if (name === "trophy") {
    at(0, s);
    for (const d of [-1, 1]) {
      panel(d * 9 - 5, -10, 10, 11, mango, GOLD);
      q(d * 10 - 2, -7, 4, 5, INK, 1);
    }
    panel(-10, -13, 20, 18, mango, GOLD, 4);
    b(-7, -10, 3, 7, LEMON);
    panel(-3, 3, 6, 7, mango, GOLD);
    panel(-9, 8, 18, 6, wood, tan, 1);
    b(-4, 10, 8, 2, LEMON);
    shine(6 + z, -10);
  } else if (name === "heart") {
    for (const d of [-1, 1]) panel(-6 + d * 5, -9 + s, 12, 13, dark, red, 4);
    for (let j = 0; j < 9; j++) {
      b(-10 + j, j + s, 20 - 2 * j, 1, INK);
      b(-8 + j, j + s, 16 - 2 * j, 1, red);
    }
    b(-8, -6 + s, 4, 2, WHITE);
  } else if (name === "key") {
    at(0, s);
    panel(-6, -11, 12, 12, mango, GOLD, 4);
    q(-3, -8, 6, 6, INK);
    b(-2, 0, 4, 11, GOLD);
    b(0, 5, 6, 2, GOLD);
    b(0, 9, 7, 2, GOLD);
    shine(-3, -8);
  } else if (name === "bell") {
    at(s, 0);
    panel(-3, -12, 6, 7, mango, GOLD);
    panel(-9, -8, 18, 14, mango, GOLD, 5);
    panel(-11, 3, 22, 5, mango, GOLD);
    b(-2 - s, 8, 5, 3, mango);
    shine(-4, -4);
  } else if (name === "spring") {
    for (let j = 0; j < 4; j++) panel(-7, 6 - j * (4 + s), 14, 6, blue, ice);
    panel(-12, 7, 24, 6, dark, red);
    panel(-12, 4 - 3 * (4 + s), 24, 6, dark, red);
  } else if (name.startsWith("swipe")) {
    const [x, y] =
      name === "swipeUp"
        ? [0, -1]
        : name === "swipeDown"
          ? [0, 1]
          : name === "swipeLeft"
            ? [-1, 0]
            : [1, 0];
    for (const r of [-1, 1]) {
      l((9 + s) * x, (9 + s) * y, x * s + y * r * 9, y * s + x * r * 9, 5, INK);
      l(
        (9 + s) * x,
        (9 + s) * y,
        x * s + y * r * 9,
        y * s + x * r * 9,
        3,
        GOLD,
      );
    }
    l((8 + s) * x, (8 + s) * y, -9 * x, -9 * y, 3, GOLD);
  } else if (name === "blow") {
    at(0, s);
    panel(-5, -13, 10, 18, violet, ice, 4);
    l(-8, -5, -8, 5, 2, WHITE);
    l(8, -5, 8, 5, 2, WHITE);
    b(-8, 5, 17, 2, WHITE);
    b(-1, 6, 3, 6, GOLD);
    b(-6, 11, 12, 2, GOLD);
    for (const d of [-1, 1]) b(12 * d, -6 - s, 2, 8 + 2 * s, ice);
  } else if (name === "tiltY") {
    // Tipped back and forward: it looks shorter, and the end that goes away narrower.
    const h = 13 - 2 * Math.abs(s);
    for (const [grow, c] of [[0, INK], [1, WHITE], [2, violet]] as const)
      for (let j = grow * 2 - h; j <= h - grow * 2; j++) {
        const w = 8 + Math.round((j * s) / h) - (Math.abs(j) > h - 2 ? 2 : 0) - grow;
        b(-w, j, 2 * w, 1, c);
      }
    for (const d of [-1, 1])
      for (const x of [-4, 4]) l(0, d * 21, x, d * 18, 2, GOLD);
  } else {
    const offset = name === "shake" ? s * 2 : 0;
    at(offset, 0);
    for (let j = -13; j <= 13; j++) {
      let w = Math.abs(j) > 11 ? 6 : 8,
        x = name === "tilt" ? Math.round((j * s) / 5) : 0;
      b(x - w, j, 2 * w, 1, INK);
      if (Math.abs(j) <= 11) b(x - w + 1, j, 2 * w - 2, 1, WHITE);
      if (Math.abs(j) <= 9) b(x - w + 2, j, 2 * w - 4, 1, violet);
    }
    if (name === "tap" || name === "hold" || name === "doubleTap") {
      const hold = name === "hold",
        twice = name === "doubleTap",
        u = i % (twice ? 4 : 8);
      const r = hold ? 4 : [5, 4, 3, 2, 2, 2, 2, 3][u]!;
      q(-r, -r, 2 * r, 2 * r, LEMON, 3);
      if (hold) {
        b(-5, -8, 10, 2, INK);
        b(-5, -8, Math.ceil((10 * (i + 1)) / 8), 2, mint);
      } else {
        if (u < 3)
          for (const d of [-1, 1])
            l(d * (7 + u), -3 - u, d * (9 + u), -6 - u, 2, GOLD);
        if (twice) {
          b(-5, -9, 4, 2, LEMON);
          b(1, -9, 4, 2, i < 4 ? INK : LEMON);
        }
      }
      const lift = hold ? 0 : Math.min(6, u * 2);
      l(1 + lift, 1 + lift, 7 + lift, 11 + lift, 4, IVORY);
      q(3 + lift, 6 + lift, 9, 8, IVORY);
    } else
      for (const d of [-1, 1]) {
        l(d * 12, -3, d * 15, 0, 2, GOLD);
        l(d * 12, 3, d * 15, 0, 2, GOLD);
      }
  }
  art.outline();
  return art;
}
