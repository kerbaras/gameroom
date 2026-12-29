import type { Sockets } from "./events";
import {
  Art,
  X,
  Y,
  INK as ink,
  IVORY as cream,
  WHITE as white,
  ROSE as pink,
  GOLD as gold,
  LEMON as lemon,
  type Point,
} from "./pixel";
import { colors } from "./palette";
import { clips, type Action, type Pose } from "./motion";
export type Costume = {
  animal: number;
  color: number;
  outfit: number;
  accessory: number;
};
const coral = "#ff395e",
  peach = "#ffb3ae",
  rose = "#c32a59",
  grape = "#744778",
  berry = "#8e3663";
const crown = [
  ".......##.......",
  ".##...#ww#...##.",
  "#wy#.#wyy#..#wy#",
  "#yy##wyyyy##yyy#",
  "#wyyyyyrryyyyyy#",
  ".#ymommrrmmomy#.",
  ".#yyyyyyyyyyyy#.",
  "..#mmmmmmmmmm#..",
  "..############..",
];
const ribbon = [
  ".####....####.",
  "#wwpp#..#pppp#",
  "#wpppp##ppwwp#",
  "#pprrpppprrpp#",
  "#ppprpwwprppp#",
  "#rrrprpprprrr#",
  ".###rr##rr###.",
  "..#pp#..#pp#..",
  "..###....###..",
];
const star = ["...y...", "..yyy..", "yyyyyyy", ".yyyyy.", "..yyy..", ".yy.yy."];
// Attachable sockets are local to the padded cell and follow the same pose
// used for painting. Flipping also swaps near/far paw geometry.
export function character(look: Costume, action: Action = "idle", frame = 0) {
  return paint(look, clips[action].frames[frame]!.pose);
}
function paint(
  { animal: a, color, outfit: o, accessory: hat }: Costume,
  p: Pose,
) {
  const art = new Art(),
    { rect: b, box: q, stamp, line } = art;
  const [, main, shade, light] = colors[color]!,
    d = p.flip ? -1 : 1;
  const frog = a === 1,
    bunny = a === 2,
    bird = a === 3,
    bear = a === 4,
    pup = a === 5,
    coon = a === 6,
    ax = a === 7;
  const { rise, dip, turn, face, ear, lean, back } = p;
  const baseX = X + p.x * d,
    baseY = Y - rise - 1;
  const origin = (x = 0, y = 0, dir = 1) =>
    art.origin(baseX + x * d, baseY + y, d * dir);
  origin();
  const sockets = {} as Sockets;
  const hand = (i: number) =>
    art.point(
      p.hands[i * 2]!,
      p.hands[i * 2 + 1]! + Math.min(1, dip) - (p.seated ? 0 : 2),
    );
  sockets.pawA = hand(0);
  sockets.pawB = hand(1);
  sockets.grip = [
    Math.round((sockets.pawA[0] + sockets.pawB[0]) / 2),
    Math.round((sockets.pawA[1] + sockets.pawB[1]) / 2),
  ];
  sockets.footA = art.point(p.feet[0], p.feet[1] + 1);
  sockets.footB = art.point(p.feet[2], p.feet[3] + 1);
  sockets.chest = art.point(
    turn * 2,
    (p.seated ? -9 : -11) + Math.round(dip * 0.4),
  );
  const cloth = o === 1 ? coral : "#24e8bf",
    fold = o === 1 ? "#b7294b" : "#00879c";
  function tail() {
    const v = Math.round(p.tail);
    if (a === 0 || pup || coon) {
      const y = -9 - v,
        x = back ? -7 : -13;
      line(-5, -5, x, y + 3, 7, ink);
      line(-5, -5, x, y + 3, 5, shade);
      origin(x, y);
      const pattern = coon
        ? [
            "..####....",
            ".##ww##...",
            "##wwww##..",
            "#wwwwww#..",
            "#ddddddd#.",
            "#ddddddd#.",
            "#aaaaaaa##",
            "#aaaaaass#",
            "#dddddddd#",
            ".dddddddd#",
            ".##aassss#",
            "..##sssss#",
            "...######.",
          ]
        : pup
          ? [
              "...####...",
              "..#llww#..",
              ".#laaww#..",
              ".#aaa##...",
              ".#aaa#....",
              ".#aaas#...",
              "..#aas##..",
              "..#aaass#.",
              "...##asss#",
              ".....####.",
            ]
          : [
              ".###......",
              "#ww##.....",
              "#www###...",
              "#wwwwww#..",
              "#wwwawaa#.",
              "#awaaaaa#.",
              "#aaalaaas#",
              "#aaaaaass#",
              ".aaasssss#",
              ".##sssss##",
              "...#####..",
            ];
      stamp(-9, -7, pattern, {
        "#": ink,
        a: main,
        s: shade,
        w: cream,
        l: light,
        d: grape,
      });
      origin();
    } else if (back && !frog) {
      q(-5, -9 - v / 2, 10, 8, ink, 3);
      q(-4, -8 - v / 2, 8, 6, bunny ? cream : shade);
      b(-2, -8 - v / 2, 4, 2, bunny ? white : main);
    }
  }
  if (!back) tail();
  if (o === 4 || o === 1) {
    const ty = -10 + Math.round(dip * 0.5);
    line(-7, ty, -17, ty - 1 - p.tail, 5, ink);
    line(-8, ty, -17, ty - 1 - p.tail, 3, fold);
    b(-18, ty - 2 - p.tail, 3, 2, cloth);
  }
  function foot(i: number) {
    const x = p.feet[2 * i]!,
      y = p.feet[2 * i + 1]!,
      side = i === 0 ? -1 : 1;
    const lifted = y < -1;
    line(side * 5, -5, x, y - 3, 6, ink);
    line(side * 5, -5, x, y - 3, 4, shade);
    const sole = !back && (p.seated || (lifted && !turn));
    const top = y - (sole ? 7 : 5),
      h = y - top;
    q(x - 5, top, 10, h, ink, 2);
    q(x - 4, top + 1, 8, h - 2, bird ? "#ff8a22" : shade, 1);
    q(x - 4 + turn, top + 1, 7, h - 3, bird ? gold : main, 1);
    b(x - 2 + turn, top + 1, 4, 1, bird ? lemon : light);
    if (sole && !bird) {
      b(x - 2, top + 3, 4, 2, pink);
      b(x - 3, top + 2, 1, 1, peach);
      b(x + 2, top + 2, 1, 1, peach);
    }
  }
  if (!p.seated) {
    foot(0);
    foot(1);
  }
  const offset = p.seated ? 0 : 2,
    sy = -13 + Math.round(dip * 0.65) - offset,
    h = -1 - offset - sy;
  q(-11, sy - 2, 22, h + 2, ink, 4);
  q(-10, sy - 1, 20, h, shade, 3);
  q(-9, sy - 1, 18, h - 1, main, 3);
  if (!back) q(-6 + turn * 2, sy, 12, h - 2, cream, 3);
  if (o === 2 || o === 3 || o === 5) {
    const low = ["", "", "#2743ac", "#7232b9", "", "#e63357"][o]!,
      hi = ["", "", "#4ba2ff", "#ae6fff", "", cream][o]!;
    q(-10, sy - 1, 20, h, low, 3);
    q(-9, sy - 1, 18, h - 2, hi, 2);
    if (o === 2) {
      b(-5 + turn * 2, sy, 10, 4, back ? main : cream);
      b(-8 + turn * 2, sy + 2, 4, 4, low);
      b(4 + turn * 2, sy + 2, 4, 4, low);
      b(-7 + turn * 2, sy + 3, 2, 2, gold);
      b(5 + turn * 2, sy + 3, 2, 2, gold);
      b(-3 + turn * 2, sy + 6, 6, 3, low);
      b(-3 + turn * 2, sy + 6, 6, 1, "#9ff8ff");
    } else if (o === 3 && !back)
      stamp(-3 + turn * 2, sy + 2, star, { y: lemon });
    else if (o === 5) {
      b(-9, sy + 2, 18, 2, coral);
      b(-8, sy + 6, 16, 2, coral);
    }
  } else if (o === 1 || o === 4) {
    q(-12, sy - 2, 24, 7, ink);
    q(-11, sy - 1, 22, 5, fold, 1);
    b(-10, sy, 20, 3, cloth);
    b(-7, sy + 1, 6, 1, o === 1 ? "#ffa17f" : "#a4ffec");
    if (o === 1) {
      b(-5 + turn, sy + 3, 10, 2, cloth);
      b(-3 + turn, sy + 5, 6, 1, fold);
      b(-1 + turn, sy + 6, 2, 1, fold);
    } else if (!back) {
      q(2 + turn, sy + 2, 7, 8, ink, 1);
      b(3 + turn, sy + 2, 5, 7, cloth);
      b(3 + turn, sy + 6, 5, 1, lemon);
    }
  }
  if (p.seated) {
    foot(0);
    foot(1);
  }
  if (back) tail();
  const high = -12 + Math.min(2, dip) - offset;
  function paw(i: number) {
    const x = p.hands[i * 2]!,
      y = p.hands[i * 2 + 1]! + Math.min(1, dip) - offset,
      x0 = i ? 8 : -8;
    line(x0, high + 2, x, y, 6, ink);
    line(x0, high + 2, x, y, 4, shade);
    line(x0, high + 1, x, y, 2, main);
    q(x - 4, y - 4, 8, 8, ink, 2);
    q(x - 3, y - 3, 6, 6, shade, 1);
    q(x - 3, y - 3, 6, 5, main, 1);
    b(x - 2, y - 3, 3, 1, light);
    b(x - 2, y - 2, 1, 1, light);
    if (y <= -18 && !back && !bird) {
      b(x - 2, y, 4, 2, peach);
      b(x - 2, y - 1, 1, 1, cream);
      b(x + 1, y - 1, 1, 1, cream);
    }
  }
  if (back) {
    paw(0);
    paw(1);
  }
  // Head is on a separate peg. Ears, cheek markings and hat follow it together.
  const headY = -12 + dip - offset;
  const top = frog ? -16 : bunny ? -18 : -19;
  const side = turn * 3,
    eye = frog ? -18 : bunny ? -11 : -12;
  const head = (dir = 1) => origin(lean, headY, dir);
  head();
  sockets.head = art.point(0, top);
  sockets.mouth = art.point(side, -5);
  for (const dir of [-1, 1]) {
    head(dir);
    const lift = ear + (dir < 0 && ear !== 0 ? 1 : 0),
      ev = Math.round(lift * 0.65);
    if (a === 0 || coon) {
      const tx = 12 + turn * dir - ev;
      stamp(
        tx - 6,
        -24 - ev,
        coon
          ? [
              "...#####.",
              "..#wwaaa#",
              ".#wwaass#",
              "#wwaddss#",
              "#aadddas#",
              "#adddaas#",
              "#aaaaaas#",
              "#aaaaaas#",
              "##aaaaa##",
            ]
          : [
              ".....###.",
              "....#wl#.",
              "...#wll##",
              "..#laaaa#",
              ".#laappas#",
              "#aaapppas#",
              "#aaapppas#",
              "#aaaaaaas#",
              "#aaaaaaas#",
              "##aaaaas##",
            ],
        {
          "#": ink,
          a: main,
          s: shade,
          d: grape,
          p: back ? main : pink,
          l: light,
          w: cream,
        },
      );
    } else if (bunny) {
      const ey = -29 - lift,
        ex = 8 + dir * turn - Math.min(0, ev),
        dx = turn ? -dir * 3 : 0;
      line(8, -15, ex + dx, ey + 4, 9, ink);
      q(ex + dx - 4, ey, 9, 9, ink, 3);
      line(8, -15, ex + dx, ey + 4, 7, main);
      q(ex + dx - 3, ey + 1, 7, 6, light, 2);
      if (!back) {
        line(8, -17, ex + dx, ey + 5, 3, "#df4784");
        line(8, -17, ex + dx, ey + 4, 2, "#ffbdc3");
      }
    } else if (bear || pup) {
      const x = 12 + dir * turn,
        y = -22 - ev;
      q(x - 6, y, 12, 11, ink, 4);
      q(x - 5, y + 1, 10, 9, main, 3);
      q(x - 3, y + 3, 6, 6, back ? shade : berry, 2);
      b(x - 2, y + 1, 4, 1, light);
    } else if (ax) {
      for (let j = 0; j < 3; j++) {
        const vx = 19 + (j === 1 ? 2 : 0),
          vy = -9 + (j - 1) * (7 + ev);
        line(13, -9, vx, vy, 5, ink);
        line(13, -9, vx, vy, 3, "#ea3570");
        b(vx - 1, vy - 1, 3, 2, pink);
        b(vx, vy - 1, 1, 1, peach);
      }
    } else if (frog) {
      q(2, -23, 13, 14, ink, 5);
      q(3, -22, 11, 13, main, 4);
      b(6, -22, 5, 1, light);
    }
  }
  head();
  q(-16, top, 32, -top, ink, 5);
  q(-15, top + 1, 30, -top - 2, shade, 5);
  q(-15, top + 1, 29, -top - 4, main, 5);
  if (!frog) {
    b(13, -8, 2, 4, shade);
    b(-13, -4, 26, 1, shade);
  }
  b(-7, top + 1, 12, 1, light);
  b(-10, top + 2, 5, 1, light);
  b(-12, top + 3, 3, 1, light);
  if (back && !frog) {
    b(-8, top + 3, 3, 2, light);
    b(-5, top + 3, 1, 1, light);
    b(5, -5, 5, 1, shade);
    b(8, -6, 4, 1, shade);
  }
  if (frog) {
    for (const i of [-1, 1]) {
      head(i);
      b(4, -19, 9, 6, main);
      if (!back) q(4, -20, 9, 10, cream, 3);
    }
    head();
  }
  if (bird && !back) {
    q(-12 + turn, -14, 24, 12, cream, 4);
    q(-10 + turn, -15, 9, 6, cream);
    q(1 + turn, -15, 9, 6, cream);
  }
  if (!back) {
    if (a === 0 || coon || pup) {
      b(-14, -7, 28, 3, cream);
      b(-12, -4, 24, 1, cream);
      b(-10, -3, 20, 1, cream);
      b(-7, -2, 14, 1, cream);
      b(-13, -8, 6, 2, cream);
      b(8, -8, 6, 2, cream);
      if (a === 0) {
        b(-6 + side, -15, 2, 2, shade);
        b(4 + side, -15, 2, 2, shade);
      }
    }
    if (coon) {
      for (const i of [-1, 1]) {
        head(i);
        q(1 + i * side, -14, 11, 8, grape, 3);
        b(10 + i * side, -12, 3, 4, grape);
      }
      head();
    }
    if (bear || pup || bunny) q(-6 + side, -8, 12, 6, cream, 2);
    if (pup) q(-11 + side, -15, 10, 10, shade, 3);
    if (frog) q(-11 + turn, -9, 22, 7, "#efffae", 3);
    if (ax) {
      b(-4 + side, -14, 2, 2, light);
      b(-1 + side, -15, 2, 2, light);
      b(2 + side, -14, 2, 2, light);
    }
    for (const dir of [-1, 1]) {
      head(dir);
      const ex = (frog ? 8 : 6) + dir * (frog ? 0 : side),
        y = eye;
      const cx = (frog ? 10 : 10) + dir * turn,
        cy = frog ? -10 : -7;
      if (face === "puff") {
        q(cx - 4, cy - 2, 8, 5, peach);
        b(cx - 2, cy - 1, 4, 2, pink);
      } else {
        b(cx - 2, cy, 4, 2, pink);
        b(cx - 2, cy, 2, 1, peach);
      }
      if (hat === 3) continue;
      if (face === "happy" || (face === "wink" && dir > 0)) {
        b(ex - 2, y + 2, 5, 2, ink);
        b(ex - 1, y + 1, 3, 1, ink);
        b(ex - 1, y + 3, 3, 1, main);
      } else if (face === "blink" || face === "sleep") {
        b(ex - 2, y + 3, 5, 1, ink);
        b(ex - 1, y + 4, 3, 1, ink);
      } else if (face === "ouch" || face === "dizzy") {
        for (let i = 0; i < 5; i++) {
          b(ex - 1 + Math.abs(i - 2), y + i, 2, 1, ink);
          if (face === "dizzy") b(ex + 1 - Math.abs(i - 2), y + i, 2, 1, ink);
        }
      } else {
        const u = ex - 2 + (frog ? dir * p.look : 0),
          squint = face === "focus";
        q(u, y + (squint ? 1 : 0), 4, squint ? 4 : 5, ink, 1);
        b(u + (dir > 0 ? 1 : 2), y + (squint ? 2 : 1), 1, 1, white);
        if (squint) {
          b(ex - 3, y + 1, 3, 1, ink);
          b(ex - 1, y, 3, 1, ink);
        }
        if (face === "sad") {
          b(ex - 3, y - 2, 3, 1, ink);
          b(ex, y - 1, 2, 1, ink);
          b(ex, y + 5, 2, 2, "#73eaff");
        }
      }
    }
    head();
    const m = frog ? turn * 2 : side;
    if (face === "gasp" || face === "puff" || face === "sleep") {
      const r = face === "gasp" ? 3 : 2;
      q(m - r, -5 - r, r * 2, r * 2, ink, 1);
      b(m - 1, -5 + r - 2, 2, 1, face === "puff" ? cream : pink);
    } else if (face === "ouch" || face === "sad" || face === "dizzy") {
      b(m - 2, -6, 4, 2, ink);
      b(m - 3, -5, 1, 2, ink);
      b(m + 2, -5, 1, 2, ink);
    } else if (bird) {
      q(m - 5, -8, 10, 5, ink, 2);
      b(m - 3, -7, 6, 2, gold);
      b(m - 2, -5, 4, 1, "#ff8d26");
      if (face === "grin" || face === "happy") b(m - 2, -4, 4, 1, pink);
    } else if (frog || face === "grin" || face === "happy") {
      const w = frog ? 6 : 4;
      b(m - w, -7, w * 2, 2, ink);
      b(m - w + 1, -5, 2 * w - 2, 1, ink);
      b(m - 3, -5, 6, 3, ink);
      b(m - 2, -4, 4, 1, pink);
      if (frog) {
        b(m - 2, -11, 1, 1, shade);
        b(m + 1, -11, 1, 1, shade);
      }
    } else {
      b(m - 2, -8, 4, 2, ink);
      b(m - 1, -6, 2, 2, ink);
      if (bunny) b(m - 1, -8, 2, 1, pink);
      b(m - 4, -6, 1, 1, ink);
      b(m + 3, -6, 1, 1, ink);
      b(m - 3, -5, 6, 1, ink);
      if (a === 0 || ax || pup) {
        b(m - 2, -4, 4, 2, ink);
        b(m - 1, -4, 2, 1, pink);
      }
    }
  }
  if (pup) {
    for (const dir of [-1, 1]) {
      head(dir);
      const x = 13 + dir * turn,
        y = -20,
        fall = 12 + Math.round(ear * 0.65);
      q(x - 3, y, 8, fall + 1, ink, 3);
      q(x - 2, y + 1, 6, fall - 1, shade, 2);
      b(x - 1, y + 1, 4, 3, main);
      b(x, y + 1, 2, 1, light);
    }
    head();
  }
  const hy = (frog ? -22 : top) + Math.min(0, Math.round(ear * 0.4)),
    hx = frog ? 0 : turn;
  sockets.crown = art.point(hx, hy);
  if (hat === 1)
    stamp(hx - 8, hy - 6, crown, {
      "#": ink,
      y: gold,
      w: lemon,
      m: "#ff951a",
      r: coral,
      o: "#ffbc2e",
    });
  if (hat === 2)
    stamp(hx + (frog ? 7 : 3), hy - 4, ribbon, {
      "#": ink,
      p: coral,
      r: rose,
      w: "#ffb6da",
    });
  if (hat === 3) {
    const eye = frog ? -18 : -13;
    if (back) b(-15, eye, 30, 2, ink);
    else {
      const u = frog ? 0 : turn * 2;
      b(-14 + u, eye, 28, 2, ink);
      for (const i of [-1, 1]) {
        head(i);
        const x = 1 + i * u;
        q(x, eye, 12, 6, ink, 2);
        b(x + 2, eye + 4, 7, 1, "#714587");
        b(x + 4, eye + 1, 4, 1, "#85f4ff");
        b(x + 3, eye + 2, 3, 1, white);
        b(x + 2, eye + 3, 2, 1, white);
      }
      head();
    }
  }
  if (hat === 4) {
    const x = hx + Math.round(ear * 0.65);
    line(hx, hy + 1, x, hy - 4, 3, ink);
    line(hx, hy, x, hy - 4, 1, "#17b961");
    stamp(
      x - 8,
      hy - 8,
      [
        "..........####..",
        ".####....#lllg#.",
        "#llgg#..#llggg#.",
        "#lgggg##ggggg#..",
        ".##ggggggg###...",
        "...####gg#......",
        "......####......",
      ],
      { "#": ink, l: "#ceff54", g: "#21d366" },
    );
  }
  if (hat === 5) {
    q(hx - 10, hy - 6, 20, 9, ink, 4);
    q(hx - 9, hy - 5, 18, 7, rose, 3);
    q(hx - 8, hy - 5, 15, 5, coral, 2);
    b(hx - 5, hy - 4, 4, 1, peach);
    b(hx - 2, hy - 7, 4, 2, ink);
    if (!back) {
      q(hx - 6, hy - 1, 20, 5, ink, 2);
      b(hx - 4, hy, 16, 2, "#ff5239");
      b(hx - 3, hy, 9, 1, peach);
    } else q(hx - 4, hy - 2, 8, 5, ink, 2);
  }
  origin();
  if (!back) {
    paw(0);
    paw(1);
  }
  art.outline();
  return {
    art,
    sockets,
    body: [baseX - 10, baseY + headY + top + 3, 20, -headY - top - 4] as [
      number,
      number,
      number,
      number,
    ],
  };
}
