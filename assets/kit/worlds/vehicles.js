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
  sky,
  ice,
  navy,
  wood,
  tan,
  tau,
  R,
  S,
  C,
  A,
  cache,
  frame,
} from "./pixel.js";
export const fleet = {
  kart: ["road", 1],
  rallyCar: ["road", 2],
  shuttleBus: ["road", 4],
  rover: ["road", 2],
  minecart: ["rail", 2],
  skiff: ["water", 2],
  speedboat: ["water", 4],
  jetski: ["water", 1],
  snowboard: ["snow", 1],
  skis: ["snow", 1],
  sled: ["snow", 2],
  starfighter: ["air", 1],
  dropship: ["air", 4],
  biplane: ["air", 2],
};
export const vehicles = Object.keys(fleet),
  views = ["right", "left", "front", "back"];
export const teamPaint = [
  ["#ff4857", "#af204c", "#ff9981"],
  ["#348bfa", "#373d9d", "#70efff"],
  ["#17db94", "#086c77", "#afff5e"],
  ["#ffb830", "#f06327", "#fff764"],
];
export const seats = ["pilot", "gunner", "engineer", "navigator"];
const silver = "#9ba3d1",
  steel = "#52629d";
function mirror(a) {
  const b = new Pic(a.w, a.h);
  b.blit(a, 0, 0, 1, true);
  return b;
}
export const chassis = cache(function chassis(
  name,
  view = "right",
  frame = 0,
  team = 0,
) {
  const [type, max] = fleet[name],
    side = view === "right" || view === "left",
    back = view === "back";
  let front = new Pic(224, 112),
    rear = new Pic(224, 112);
  const [m, d, h] = teamPaint[team % 4],
    r = rear,
    f = front,
    water = type === "water",
    air = type === "air",
    snow = type === "snow",
    train = type === "rail";
  const angle = (tau * frame) / 8,
    bob = R(S(angle) * (air || water ? 2 : 1));
  const y = 72 + bob,
    cx = 112,
    w =
      (max - 1) * (side ? 20 : 18) +
      (side ? (name === "dropship" ? 30 : 40) : 28),
    x = cx - w,
    end = cx + w;
  const chair = Array.from({ length: max }, (_, k) => ({
    role: seats[k],
    x: cx + ((max - 1) / 2 - k) * (side ? 40 : 36),
    y: y + 1 - (side ? 0 : (k % 2) * 3),
    scale: side ? 0.93 : 0.84,
  }));
  if (name === "skis" || name === "snowboard") {
    chair[0].y = 90;
    chair[0].scale = 1;
  }
  const wheel = (u, v, t) => {
    f.dot(u, v, t + 1, ink);
    f.dot(u, v, t, line);
    f.dot(u, v, t - 3, steel);
    f.dot(u, v, t - 5, silver);
    for (let k = 0; k < 4; k++) {
      const a = (k * tau) / 4 + angle * 0.5;
      f.l(u, v, u + (t - 3) * C(a), v + (t - 3) * S(a), 2, ice);
    }
    f.dot(u, v, 3, ink);
    f.dot(u, v, 1, gold);
  };
  const lamp = (u, v, col) => {
    f.q(u - 4, v - 3, 9, 7, ink);
    f.q(u - 3, v - 2, 7, 5, col, 1);
    f.b(u - 2, v - 2, 4, 1, white);
  };
  const jet = (u, v, dir) => {
    for (let k = 0; k < 3; k++) {
      const n = R((13 + S(angle + 2 * k) * 4) / (1 + k * 0.6)),
        rad = 5 - k * 2;
      r.poly(
        [
          [u, v - rad],
          [u + dir * n, v],
          [u, v + rad + 1],
        ],
        [red, gold, white][k],
      );
    }
  };
  if (name === "snowboard" || name === "skis") {
    const ski = name === "skis";
    for (let k = 0; k < (ski ? 2 : 1); k++) {
      const u = side ? cx + (k ? 4 : -3) : cx + (ski ? (k ? 10 : -10) : 0),
        v = 90 + k * 5;
      const span = side ? 33 : ski ? 4 : 24;
      if (!side && ski) r.panel(u - 4, 65, 9, 36, m, d, h);
      else {
        f.l(u - span, v, u + span, v, 6, ink);
        f.l(u - span, v, u + span, v, 4, m);
        f.l(u - span, v - 1, u + span, v - 1, 1, h);
        for (const s of [-1, 1]) {
          f.l(u + s * span, v, u + s * (span + 6), v - 4, 5, ink);
          f.l(u + s * span, v, u + s * (span + 6), v - 4, 3, gold);
          f.b(u + s * 15, v - 2, 4, 4, d);
        }
      }
    }
    if (ski)
      for (let dir of [-1, 1]) {
        const u = 112 + dir * 12,
          k = u + dir * 11 + R(5 * S(angle)) * dir;
        f.l(u, 80, k, 93, 2, ink);
        f.l(u, 80, k, 93, 1, ice);
        f.b(k - 3, 92, 7, 2, ink);
        f.q(u - 2, 78, 5, 6, gold);
      }
  } else {
    for (const seat of chair) {
      r.panel(seat.x - 14, y - 17, 28, 25, line, ink, steel, 5);
      r.q(seat.x - 10, y - 14, 20, 13, d, 3);
    }
    if (air) {
      for (const s of [-1, 1]) {
        const u = cx + s * (w + 15);
        if (!side) {
          r.poly(
            [
              [cx + s * 8, y - 15],
              [u, y - 6],
              [u + s * 6, y + 10],
              [cx + s * 7, y + 7],
            ],
            ink,
          );
          r.poly(
            [
              [cx + s * 10, y - 12],
              [u - 2 * s, y - 6],
              [u + s * 4, y + 7],
              [cx + s * 12, y + 5],
            ],
            m,
          );
          r.b(u - 3, y - 6, 6, 11, h);
          f.panel(u - s * 7 - 5, y - 3, 10, 19, steel, line, ice);
          if (back) lamp(u - s * 7, y + 12, frame % 2 ? sky : white);
        }
      }
      if (side) {
        r.poly(
          [
            [x + 4, y + 3],
            [x - 6, y - 24],
            [x + 4, y - 24],
            [x + 19, y + 1],
          ],
          ink,
        );
        r.poly(
          [
            [x + 6, y + 1],
            [x - 3, y - 22],
            [x + 4, y - 22],
            [x + 16, y + 1],
          ],
          m,
        );
        r.b(x + 2, y - 19, 6, 4, white);
        r.panel(x - 3, y - 7, 16, 19, steel, line, ice);
        if (name !== "biplane") jet(x + 1, y + 2, -1);
        if (name === "biplane") {
          r.panel(x + 4, y - 21, w * 2 - 11, 7, gold, amber, white);
          for (const u of [x + 10, end - 13]) r.b(u, y - 16, 3, 22, ink);
          f.l(
            end + 2,
            y + 3 - R(19 * C(angle)),
            end + 2,
            y + 3 + R(19 * C(angle)),
            4,
            line,
          );
          f.dot(end + 2, y + 2, 4, gold);
        }
      }
      f.panel(x + 4, y - 6, 2 * w - 4, 20, m, d, h, 6);
      f.panel(cx - 16, y + 3, 32, 14, steel, line, silver, 4);
      f.b(cx - 10, y + 6, 20, 4, back ? amber : sky);
      f.b(cx - 9, y + 6, 10, 1, white);
      if (side) {
        f.poly(
          [
            [cx - 12, y],
            [cx + 19, y],
            [cx, y + 16],
            [cx - 25, y + 16],
          ],
          ink,
        );
        f.poly(
          [
            [cx - 12, y + 2],
            [cx + 14, y + 2],
            [cx - 1, y + 13],
            [cx - 19, y + 13],
          ],
          h,
        );
        f.b(cx - 8, y + 6, 13, 4, m);
      }
      for (let j = 0; j < 4; j++) f.b(x + 10 + 4 * j, y + 1, 2, 5, d);
      for (let k = 0; k < max; k++) lamp(chair[k].x, y, ice);
    } else if (water) {
      const u = side ? 13 : 6;
      if (side) {
        r.panel(x - 1, y - 4, 12, 23, steel, line, silver);
        r.l(end - 21, y + 1, end - 12, y - 17, 3, ink);
        r.b(end - 15, y - 18, 6, 3, ice);
        r.poly(
          [
            [end - 14, y - 16],
            [end - 6, y + 1],
            [end - 18, y + 1],
          ],
          sky,
        );
      }
      f.poly(
        [
          [x + 1, y - 6],
          [end + 1, y - 6],
          [end, y + 3],
          [end - u, y + 19],
          [x + u, y + 19],
          [x, y + 4],
        ],
        ink,
      );
      f.poly(
        [
          [x + 2, y - 4],
          [end - 1, y - 4],
          [end - 2, y + 3],
          [end - u - 1, y + 16],
          [x + u + 1, y + 16],
          [x + 2, y + 3],
        ],
        d,
      );
      f.poly(
        [
          [x + 3, y - 2],
          [end - 1, y - 2],
          [end - u, y + 10],
          [x + u - 1, y + 10],
        ],
        name === "skiff" ? tan : m,
      );
      for (let j = x + 15; j < end - 8; j += 11) f.b(j, y + 11, 4, 2, h);
      f.b(x + 5, y + 3, w * 2 - 10, 3, white);
      f.panel(x - 1, y - 6, w * 2 + 3, 7, white, silver, ice, 2);
      for (let j = 0; j < max; j++) {
        const u = chair[j].x;
        f.dot(u, y + 6, 6, ink);
        f.dot(u, y + 6, 5, red);
        f.b(u - 1, y + 1, 3, 11, white);
        f.dot(u, y + 6, 3, d);
      }
      if (!side) f.q(cx - 4, y - 2, 9, 11, m, 2);
    } else if (snow || train) {
      r.panel(x + 3, y + 7, 2 * w - 6, 9, wood, ink, tan);
      if (snow)
        for (const step of [0, 1]) {
          f.panel(x + 2, y + 10 + step * 6, w * 2 - 4, 5, gold, amber, white);
          f.l(end - 3, y + 12 + step * 6, end + 3, y + 6 + step * 6, 4, amber);
        }
      f.panel(
        x + 6,
        y - 6,
        w * 2 - 12,
        19,
        train ? steel : m,
        train ? navy : d,
        train ? ice : h,
      );
      f.panel(
        x + 2,
        y - 8,
        w * 2 - 4,
        7,
        train ? silver : tan,
        train ? steel : wood,
        white,
      );
      for (const s of [-1, 1]) {
        f.b(cx + s * (w - 12), y, 3, 10, ink);
        if (train) wheel(cx + s * (w - 15), y + 15, 7);
      }
      for (let j = -1; j <= 1; j++) {
        f.l(cx + j * 8 - 5, y + 9, cx + j * 8, y + 1, 3, train ? gold : white);
      }
    } else {
      const offroad = name === "rover";
      if (side) {
        r.panel(x + 2, y - 18, 6, 22, steel, line, silver);
        r.panel(x - 2, y - 20, 18, 6, m, d, h);
        r.l(end - 20, y + 1, end - 11, y - 11, 4, ink);
        r.l(end - 20, y + 1, end - 11, y - 11, 2, ice);
        if (name === "shuttleBus") {
          r.panel(x + 4, y - 52, w * 2 - 8, 7, m, d, h);
          for (const i of [x + 8, end - 10]) r.b(i, y - 47, 4, 46, steel);
        }
      }
      f.panel(x, y - 6, w * 2 + 1, 21, m, d, h, 6);
      f.panel(x - 2, y + 8, w * 2 + 5, 8, silver, steel, ice, 2);
      if (side) {
        f.b(x + 7, y, w * 2 - 14, 4, h);
        for (let j = -1; j <= 1; j++) {
          f.l(
            cx + j * 6 - 6,
            y + 7,
            cx + j * 6 + 1,
            y - 4,
            3,
            j === 0 ? white : d,
          );
        }
        f.b(cx - 3, y - 6, 6, 15, d);
        f.star(cx, y + 1, 4, white);
        lamp(x + 5, y + 3, red);
        lamp(end - 5, y + 2, lemon);
        for (const s of [-1, 1])
          wheel(cx + s * (w - 15), offroad ? 86 : 87, offroad ? 13 : 10);
      } else {
        for (const s of [-1, 1]) {
          r.panel(cx + s * (w - 5) - 6, y + 4, 13, 21, line, ink, steel);
          lamp(cx + s * (w - 10), y + 3, back ? red : lemon);
        }
        f.panel(cx - 12, y + 2, 24, 10, line, ink, steel);
        if (back) f.b(cx - 7, y + 5, 14, 4, gold);
        else
          for (let k = -1; k <= 1; k++)
            f.b(cx + k * 6 - 1, y + 5, 2, 4, silver);
      }
    }
  }
  front.outline();
  rear.outline();
  if (view === "left") {
    front = mirror(front);
    rear = mirror(rear);
    for (const seat of chair) seat.x = 224 - seat.x;
  }
  return {
    front,
    rear,
    seats: chair,
    pivot: [112, 96],
    muzzle: [view === "left" ? 112 - w : 112 + w, y - 8],
    wake: [view === "left" ? 112 + w : 112 - w, 89],
    body: [x, y - 5, 2 * w, 22],
  };
}, 150);
export function ride(name, view, i, team, players, emote = "idle") {
  const model = chassis(name, view, i, team),
    a = model.rear.clone();
  if (players.length > model.seats.length)
    throw RangeError("Too many riders for " + name);
  players.forEach((p, k) => {
    const { x, y, scale } = model.seats[k],
      clip = view === "back" ? "walkBack" : emote;
    const f = view === "back" ? i % 2 : frame(clip, i * 106 + k * 287);
    a.place(G.character(p, clip, f).art, x, y, 36, 60, scale, view === "left");
  });
  a.blit(model.front, 0, 0);
  return a;
}
// Use stable player IDs and team labels from the room. Split overflow into
// another vehicle for the same team rather than silently dropping a rider.
export function assign(players, name) {
  if (
    !fleet[name] ||
    !players.length ||
    players.length > 8 ||
    players.some((p) => p.id == null) ||
    new Set(players.map((p) => p.id)).size !== players.length
  )
    throw RangeError("Expected a vehicle and one to eight unique players");
  const list = [],
    size = fleet[name][1];
  for (const p of players) {
    let team = p.team ?? 0;
    if (!Number.isInteger(team) || team < 0 || team > 3)
      throw RangeError("Team must be 0 to 3");
    let car = list.find((v) => v.team === team && v.riders.length < size);
    if (!car) {
      car = { id: list.length, name, team, riders: [], score: 0 };
      list.push(car);
    }
    car.riders.push({ id: p.id, role: seats[car.riders.length], look: p.look });
  }
  return list;
}
// A vacant station defaults to pilot input. Hold left/right or use either
// action on each phone. Call this reducer per fixed tick in a game host.
export function controls(vehicle, byID) {
  const read = (i) => byID[vehicle.riders[i]?.id ?? vehicle.riders[0].id] || {};
  return {
    turn: Number(!!read(0).right) - Number(!!read(0).left),
    fire: !!read(1).a,
    aim: Number(!!read(1).right) - Number(!!read(1).left),
    boost: !!read(2).b,
    shield: !!(vehicle.riders[3] ? read(3).a : read(0).shield),
  };
}
export function totalByTeam(cars) {
  const scores = {};
  for (const car of cars)
    scores[car.team] = (scores[car.team] || 0) + car.score;
  return scores;
}
