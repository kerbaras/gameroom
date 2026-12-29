import { Art, X, IVORY, WHITE, INK, GOLD, LEMON } from "../avatar/pixel";
const blue = "#52dcff",
  ice = "#befffa",
  teal = "#318cdd",
  lilac = "#9c84ff",
  violet = "#6d4acc",
  rose = "#ff4171",
  orange = "#ff923a",
  mint = "#3ffab8",
  sky = "#bfd8ff";
export const fxNames = [
  "dust",
  "landing",
  "splash",
  "foam",
  "ripple",
  "smoke",
  "spark",
  "burst",
  "impact",
  "shock",
  "slash",
  "parry",
  "shield",
  "boost",
  "freeze",
  "heal",
  "stun",
  "confetti",
  "portal",
  "heart",
  "alert",
  "sleep",
  "star",
  "pop",
] as const;
export type FxName = (typeof fxNames)[number];
export const fxClips = Object.fromEntries(
  fxNames.map((n) => [
    n,
    {
      loop: ["stun", "sleep", "shield", "portal", "boost", "star"].includes(n),
      frames: Array.from({ length: 10 }, (_, i) => ({
        ms: ["stun", "star", "sleep", "portal"].includes(n)
          ? 100
          : i === 0
            ? 42
            : 54,
      })),
    },
  ]),
) as Record<FxName, { loop: boolean; frames: { ms: number }[] }>;
const tau = Math.PI * 2;
export function effect(n: FxName, i: number) {
  const a = new Art(),
    { rect: b, box: q, line: l, stamp } = a;
  a.origin(X, X);
  const t = (i + 0.4) / 10,
    fall = 1 - t,
    m = Math.sin(t * Math.PI);
  const glint = (x: number, y: number, size: number, col: string = GOLD) => {
    const r = Math.max(1, Math.round(size));
    b(x - r, y, r * 2 + 1, 1, col);
    b(x, y - r, 1, r * 2 + 1, col);
    if (r > 2) {
      b(x - 1, y - 1, 3, 3, col);
      b(x - 1, y, 3, 1, WHITE);
      b(x, y - 1, 1, 3, WHITE);
    }
  };
  const ring = (
    rx: number,
    ry: number,
    c: string,
    w = 1,
    arc = 1,
    start = 0,
    dx = 0,
    dy = 0,
  ) => {
    let x = dx + rx * Math.cos(start),
      y = dy + ry * Math.sin(start);
    for (let k = 1; k <= 80; k++) {
      const j = start + (arc * tau * k) / 80,
        u = dx + rx * Math.cos(j),
        v = dy + ry * Math.sin(j);
      l(x, y, u, v, w, c);
      x = u;
      y = v;
    }
  };
  const badge = (x: number, y: number, c: string) => {
    stamp(
      Math.round(x) - 5,
      Math.round(y) - 5,
      [
        "....###....",
        "...#wwy#...",
        "...#wyv#...",
        "###wyvy####",
        "#wyyyyyyyv#",
        ".#yyvvvyv#.",
        "..#yyvyv#..",
        "..#yvyyv#..",
        ".#yv###yv#.",
        ".###...###.",
      ],
      { "#": INK, y: c, w: WHITE, v: c === GOLD ? orange : teal },
    );
  };
  if (["dust", "landing", "smoke"].includes(n)) {
    for (let j = 0; j < 6; j++) {
      const u = Math.min(1, t * 1.16),
        r = Math.max(
          1,
          Math.round((j % 2 ? 6 : 9) * Math.sin(Math.PI * Math.pow(t, 0.6))),
        );
      const x =
          (n === "dust" ? -1 : j % 2 ? 1 : -1) *
          ((j % 3) * 3 + u * (n === "smoke" ? 6 : 19)),
        y = -((j % 3) * 3 + (n === "smoke" ? 18 : (j % 3) * 6) * t);
      q(x - r, y - r, r * 2 + 1, r * 2 + 1, n === "smoke" ? lilac : sky, 4);
      q(x - r + 1, y - r, r * 2, r + 1, n === "smoke" ? sky : IVORY, 3);
    }
  } else if (["splash", "foam", "ripple"].includes(n)) {
    ring(6 + t * 24, 2 + t * 7, blue, 1 + Math.round(fall * 2), 0.94, t);
    ring(3 + t * 21, 1 + t * 7, ice, 1, 0.55, -t);
    if (n !== "ripple")
      for (let j = 0; j < 12; j++) {
        const r = Math.max(1, Math.round(fall * 4)),
          x = (j % 2 ? -1 : 1) * (3 + t * (11 + 3 * (j % 6))),
          y = -(9 + ((j * 7) % 20)) * m + t * 4;
        if (n === "splash" && i < 4) l(x, y, x * 0.69, y * 0.47, r * 2, blue);
        q(x - r, y - r, r * 2 + 1, r * 2 + 1, n === "foam" ? IVORY : blue, 3);
        b(x - r + 1, y - r, Math.max(1, r), Math.max(1, r), WHITE);
      }
  } else if (["impact", "spark", "freeze", "pop", "shock"].includes(n)) {
    const c =
      n === "shock"
        ? lilac
        : n === "freeze"
          ? blue
          : n === "pop"
            ? rose
            : n === "spark"
              ? GOLD
              : orange;
    if (i < 6 && n !== "spark")
      ring(4 + 4 * i, 4 + 4 * i, c, Math.max(1, 5 - i));
    for (let j = 0; j < 10; j++) {
      const u = (j * tau) / 10 + 0.28,
        x = Math.cos(u),
        y = Math.sin(u),
        r = (10 + 19 * t) * (j % 2 ? 0.78 : 1);
      if (n === "spark" || n === "freeze")
        glint(x * r, y * r, fall * (j % 2 ? 6 : 4), c);
      else if (n === "shock") {
        l(x * r, y * r, x * (r - 4) + 1, y * (r - 4) + 3, 2, c);
        l(x * (r - 4) + 1, y * (r - 4) + 3, x * (r - 8), y * (r - 8), 1, ice);
      } else {
        l(
          x * r,
          y * r,
          x * r * t,
          y * r * t,
          Math.ceil(fall * (j % 2 ? 5 : 3)),
          c,
        );
        if (i < 7) l(x * (r - 3), y * (r - 3), x * r * t, y * r * t, 2, LEMON);
      }
    }
    if (i < 5) glint(0, 0, 11 - 2 * i, WHITE);
  } else if (n === "burst") {
    for (let j = 0; j < 8; j++) {
      const u = (tau * j) / 8 - 0.35 + t * 0.45,
        r = 6 + Math.round(t * 20),
        x = r * Math.cos(u),
        y = r * Math.sin(u);
      if (j % 2 === 0 && i < 7) badge(x, y, j === 4 ? blue : GOLD);
      else glint(x, y, Math.round(fall * 5), j % 2 ? rose : LEMON);
    }
    if (i < 6) ring(3 + i * 4, 3 + i * 4, WHITE, 2);
  } else if (n === "parry" || n === "slash") {
    for (let j = 0; j < 6; j++) {
      const r = 29 - j,
        v = (j + 1) * 0.05;
      ring(
        r,
        r * 0.84,
        j > 3 ? WHITE : n === "slash" ? GOLD : blue,
        2,
        m * 0.51 + v / 4,
        t * 4 + v - 3,
      );
    }
    glint(
      27 * Math.cos(t * 4 - 3 + m * 3.2),
      22 * Math.sin(t * 4 - 3 + m * 3.2),
      m * 6,
      WHITE,
    );
  } else if (n === "shield" || n === "portal") {
    const col = n === "shield" ? blue : lilac,
      alt = n === "shield" ? ice : violet,
      sy = n === "shield" ? 1 : 0.37;
    ring(25, 25 * sy, alt, 2);
    for (let j = 0; j < 4; j++) {
      const u = (j * tau) / 4 + (t * tau) / 4;
      ring(28, 28 * sy, col, 3, 0.18, u);
      ring(29, 29 * sy, WHITE, 1, 0.1, u);
      glint(Math.cos(u) * 27, Math.sin(u) * 27 * sy, 2 + (j % 2), WHITE);
    }
  } else if (n === "boost") {
    for (let j = 0; j < 5; j++) {
      const x = 19 - 35 * ((t + j * 0.39) % 1),
        y = (j - 2) * 6;
      b(x - 11, y, 13 + j, 2, j % 2 ? ice : GOLD);
      b(x - 14, y, 2, 1, WHITE);
    }
  } else if (n === "heal" || n === "confetti") {
    for (let j = 0; j < 19; j++) {
      const x = ((j * 23) % 53) - 26 + Math.cos(j + t * 7) * 3,
        y =
          n === "heal"
            ? 12 - (t + (j % 4) * 0.11) * 30
            : -m * (11 + (j % 6) * 3) + 25 * t * t;
      const c = n === "heal" ? mint : [rose, GOLD, blue, lilac, mint][j % 5]!;
      if (n === "heal") glint(x, y, m * ((j % 4) + 1), c);
      else b(x, y, ((i + j) % 3) + 1, 4 - ((i + j) % 3), c);
    }
  } else if (n === "star" || n === "stun") {
    if (n === "star") {
      badge(0, 0, GOLD);
      for (let j = 0; j < 4; j++) {
        const u = (j * tau) / 4 + (t * tau) / 4;
        glint(12 * Math.cos(u), 12 * Math.sin(u), 2 + (j % 2), LEMON);
      }
    } else
      for (let j = 0; j < 3; j++) {
        const u = (j * tau) / 3 + (t * tau) / 3;
        badge(17 * Math.cos(u), 5 * Math.sin(u), j === 1 ? blue : GOLD);
      }
  } else if (n === "heart") {
    stamp(
      -7,
      Math.round(5 - t * 22),
      [
        "..###....###..",
        ".#www#..#rrr#.",
        "#wwrrr##rrrrr#",
        "#wrrrrrrrrrro#",
        "#rrrrrrrrrroo#",
        "#rrrrrrrrrroo#",
        ".#rrrrrrrroo#.",
        "..#rrrrrroo#..",
        "...#rrrroo#...",
        "....#rroo#....",
        ".....#oo#.....",
        "......##......",
      ],
      { "#": INK, w: "#ffb2bb", r: rose, o: "#c82b66" },
    );
    glint(10, t * -21, 4 * m);
    glint(-11, 12 - t * 21, 3 * m);
  } else if (n === "sleep") {
    for (let j = 0; j < 3; j++) {
      const v = (t + j / 3) % 1;
      stamp(
        Math.round(Math.sin(v * 3) * 10),
        Math.round(-29 * v),
        ["bbbbbb", "wwwwbb", "...wb.", "..wb..", ".wb...", "wwwwww", "bbbbbb"],
        { w: WHITE, b: blue },
      );
    }
  } else {
    const y = Math.round(-11 * m);
    q(-5, y - 9, 10, 16, INK);
    q(-4, y - 8, 8, 14, rose);
    b(-2, y - 6, 2, 7, WHITE);
    q(-4, y + 7, 8, 8, INK);
    q(-3, y + 8, 6, 6, GOLD);
    glint(-11, y - 5, m * 3);
    glint(10, y, m * 4);
  }
  return a;
}
