import { R, S, C, A, lo, hi, cap, rng } from "./pixel.js";
import { directions } from "./terrain.js";
export const presets = {
  gardens: ["Cloud gardens", "side", "meadow"],
  artillery: ["Crater cove", "side", "dunes"],
  circuit: ["Clover circuit", "overhead", "meadow"],
  regatta: ["Coral channel", "overhead", "lagoon"],
  slope: ["Alpine slalom", "chase", "frost"],
  race: ["Sunset rally", "lanes", "clay"],
  quarry: ["Prism quarry", "isometric", "copper"],
  vault: ["Moonlit vault", "overhead", "dungeon"],
  orbit: ["Star relay", "overhead", "moon"],
};
export const worlds = Object.keys(presets);
export const W = 640,
  H = 352;
const make = (w, h, fn) =>
  Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => fn(x, y)),
  );
export function createMap(kind = "gardens", seed = 171, lanes = 2, floor = 0) {
  if (!worlds.includes(kind)) throw Error("Unknown preset " + kind);
  if (
    !Number.isInteger(lanes) ||
    lanes < 1 ||
    lanes > 4 ||
    !Number.isInteger(floor) ||
    floor < 0 ||
    floor > 999999
  )
    throw Error("Expected lanes 1–4, floor 0–999999");
  seed = Number(seed) >>> 0;
  const [name, projection, material] = presets[kind];
  const rnd = rng(seed + floor * 2747636419),
    int = (n) => Math.floor(rnd(n));
  const iso = projection === "isometric",
    width = iso ? 9 : 20,
    height = iso ? 9 : 11;
  const grid = make(width, height, () => null),
    entities = [],
    links = [],
    route = [],
    roads = make(10, 5, () => 0);
  const put = (x, y, mat, z = 0, props = {}) => {
    if (grid[y] && x >= 0 && x < width)
      grid[y][x] = { mat, z, variant: int(4), ...props };
  };
  const add = (name, x, y, props = {}) =>
    entities.push({ name, x, y, ...props });
  const map = {
    version: 4,
    name,
    kind,
    seed,
    floor,
    lanes,
    width,
    height,
    projection,
    material,
    cell: 32,
    grid,
    entities,
    links,
    roads,
    route,
    craters: [],
    spawns: [],
  };
  if (projection === "side") {
    let surface = 7;
    for (let x = 0; x < width; x++) {
      if (x > 2 && x < 17 && x % 2 === 1)
        surface = cap(surface + int(3) - 1, 6, 9);
      if (kind === "gardens") surface = 9;
      if (kind === "artillery" && x > 7 && x < 12) surface = hi(5, surface - 1);
      for (let y = surface; y < height; y++)
        put(x, y, material, 0, {
          solid: true,
          breakable: kind === "artillery",
        });
      if ((kind === "gardens" && x % 4 === 0) || x === 0 || x === 19)
        add(kind === "artillery" ? "palm" : "bush", x * 32 + 16, surface * 32);
      if (x % 3 === 0 && x !== 3 && kind === "gardens")
        add("flower", x * 32 + 23, surface * 32);
    }
    if (kind === "gardens") {
      const alt = int(2);
      for (const [x0, y, n] of [
        [0, 5 + alt, 4],
        [5 + int(2), 7, 3],
        [9, 4 + alt, 3],
        [13, 6, 3],
        [16, 4, 4],
      ]) {
        for (let x = x0; x < x0 + n; x++)
          put(x, y, material, 0, { oneWay: true });
        add("bush", x0 * 32 + 12, y * 32);
        for (let x = x0 + 1; x < x0 + n; x++)
          if (x < 16)
            add("coin", x * 32 + 16, y * 32 - 22, { collectible: true });
      }
      for (let y = 4 + alt; y < 9; y++)
        add("ladder", 336, (y + 1) * 32, { climb: true });
      add("gate", 580, 128, { switch: "A" });
      add("plate", 112, 288, { switch: "A" });
      add("plate", 426, 288, { switch: "B" });
      add("lift", 495, 259, { switch: "B" });
      add("portal", 607, 128, { exit: true });
      add("checkpoint", 38, 32 * (5 + alt));
      map.spawns = [
        [53, 288],
        [178, 288],
      ];
    } else {
      map.spawns = [2, 17].map((x) => [
        x * 32 + 16,
        32 * grid.findIndex((row) => row[x]),
      ]);
      for (let x of [5, 8, 12, 15])
        add(
          int(2) ? "barrel" : "boulder",
          32 * x + 16,
          32 * grid.findIndex((row) => row[x]),
          { solid: true },
        );
    }
  } else if (kind === "quarry") {
    const cx = 2 + int(5),
      cy = 2 + int(5);
    for (let y = 0; y < 9; y++)
      for (let x = 0; x < 9; x++) {
        let z = cap(4 - Math.floor(Math.hypot(x - cx, y - cy)), 0, 4);
        if (y === 8 || x === 0) z = 0;
        put(x, y, z > 2 ? "copper" : z === 0 ? "orchard" : "dunes", z, {
          resource: int(5) === 0 ? 1 + int(4) : 0,
        });
      }
    // Relax steep steps so a continuous climb exists from any edge.
    for (let pass = 0; pass < 4; pass++)
      for (let y = 0; y < 9; y++)
        for (let x = 0; x < 9; x++)
          for (let [dx, dy] of directions) {
            const v = grid[y + dy]?.[x + dx];
            if (v) grid[y][x].z = lo(grid[y][x].z, v.z + 1);
          }
    for (let y = 0; y < 9; y++)
      for (let x = 0; x < 9; x++) {
        const c = grid[y][x];
        for (const [dx, dy, bit] of directions)
          if (grid[y + dy]?.[x + dx]?.z === c.z + 1)
            c.ramps = (c.ramps || 0) | bit;
        if (c.resource) add("oreVein", x, y, { quantity: c.resource });
        else if (int(6) === 0) add(int(2) ? "rock" : "spruce", x, y);
      }
    map.spawns = [
      [1, 6],
      [6, 3],
    ];
    if (floor < 999999) add("portal", 8, 0, { exit: true });
    if (floor < 999999)
      links.push({ from: [8, 0], toFloor: floor + 1, to: [1, 6] });
  } else if (kind === "vault") {
    // Six irregular chambers joined by a spanning route with optional shortcuts.
    const rooms = [];
    for (const [gx, gy] of [
      [0, 0],
      [1, 0],
      [2, 0],
      [2, 1],
      [1, 1],
      [0, 1],
    ]) {
      const x = gx * 6 + 1 + int(2),
        y = gy * 5 + 1,
        w = 4 + int(2),
        h = 3 + int(2);
      for (let u = x; u < x + w; u++)
        for (let v = y; v < y + h; v++) put(u, v, "dungeon");
      rooms.push([x + 1 + int(2), y + 1 + int(h - 1)]);
    }
    const join = (a, b) => {
      let [x, y] = a;
      while (x !== b[0]) {
        x += Math.sign(b[0] - x);
        put(x, y, "dungeon");
      }
      while (y !== b[1]) {
        y += Math.sign(b[1] - y);
        put(x, y, "dungeon");
      }
    };
    for (let i = 1; i < 6; i++) join(rooms[i - 1], rooms[i]);
    if (int(2)) join(rooms[1], rooms[4]);
    const pt = ([x, y]) => [32 * x + 16, 32 * y + 22];
    map.spawns = [pt(rooms[0]), pt(rooms[1])];
    rooms.forEach((pos, k) => {
      const [x, y] = pt(pos);
      route.push([x, y]);
      add(["stairs", "chest", "beetle", "spikes", "mimic", "portal"][k], x, y, {
        exit: k === 5,
      });
    });
    if (floor < 999999)
      links.push({ from: pt(rooms[5]), toFloor: floor + 1, entry: "start" });
    if (floor)
      links.push({ from: pt(rooms[0]), toFloor: floor - 1, entry: "end" });
  } else if (kind === "circuit") {
    const left = int(2),
      right = 9 - int(2),
      inset = 3 + left + int(3 - left),
      deep = 1 + int(2);
    const nodes = [
      [left, 0],
      [inset - 1, 0],
      [inset - 1, deep],
      [inset + 1, deep],
      [inset + 1, 0],
      [right, 0],
      [right, 4],
      [left, 4],
      [left, 0],
    ];
    for (let i = 1; i < nodes.length; i++) {
      let [x, y] = nodes[i - 1],
        [u, v] = nodes[i];
      while (x !== u || y !== v) {
        roads[y][x] = 1;
        route.push([x * 64 + 32, y * 64 + 48]);
        x += Math.sign(u - x);
        y += Math.sign(v - y);
      }
    }
    map.spawns = [route[0], route[route.length - 3]];
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        put(x, y, material);
        if (
          !roads[cap(Math.floor((32 * y) / 64), 0, 4)][Math.floor(x / 2)] &&
          int(3) === 0
        )
          add(int(2) ? "flower" : "bush", 32 * x + 16, 32 * y + 30);
      }
    map.finish = [5, 4];
  } else if (kind === "regatta") {
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const island =
          y < 1 + S(x * 0.5 + seed) * 1.24 || y > 9 + C(x * 0.55 + seed);
        put(x, y, island ? "dunes" : "lagoon", 0, { solid: island });
        if (island && int(4) === 0)
          add(int(2) ? "palm" : "rock", x * 32 + 16, y * 32 + 19);
      }
    map.spawns = [
      [100, 130],
      [350, 230],
    ];
    for (let i = 0; i <= 20; i++)
      route.push([32 * i, 177 + S(i * 0.43 + seed) * 26]);
  } else if (kind === "slope" || kind === "race") {
    let curve = 0;
    for (let k = 0; k < 48; k++) {
      curve = cap(curve + int(53) - 26, -82, 82);
      route.push({
        distance: k * 64,
        bend: curve,
        height: R(S(k * 0.44 + seed) * 12),
        hazard: int(5) ? null : int(lanes),
      });
    }
    map.spawns = Array.from({ length: lanes }, (_, i) => [
      48,
      Math.round(187 + ((i + 0.5) * 137) / lanes),
    ]);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        put(x, y, kind === "race" ? "copper" : "frost");
  } else {
    for (let i = 0; i < 14; i++)
      add(i % 3 ? "drone" : "bat", 118 + int(475), 38 + int(246), {
        delay: i * 620,
        health: 1,
      });
    map.spawns = [[104, 176]];
  }
  return map;
}
export function project(map, x, y, z = map.grid[y]?.[x]?.z || 0) {
  return map.projection === "isometric"
    ? [320 + 32 * (x - y), 41 + 16 * (x + y) - z * 12]
    : [x * 32 + 16, y * 32 + 16 - z * 12];
}
export function cellFromPoint(map, x, y) {
  if (map.projection !== "isometric")
    return [Math.floor(x / 32), Math.floor(y / 32)];
  let best = 33,
    point = null;
  for (let j = map.height - 1; j >= 0; j--)
    for (let i = map.width - 1; i >= 0; i--) {
      const [u, v] = project(map, i, j),
        d = A(x - u) + 2 * A(y - v);
      if (map.grid[j]?.[i] && d < best) {
        point = [i, j];
        best = d;
      }
    }
  return point;
}
export function canStep(map, x, y, nx, ny) {
  const cell = map.grid[y]?.[x],
    target = map.grid[ny]?.[nx],
    dir = directions.find(([dx, dy]) => x + dx === nx && y + dy === ny);
  if (!dir || !cell || !target || target.solid || cell.solid) return false;
  if (target.z === cell.z) return true;
  if (target.z === cell.z + 1) return !!(cell.ramps & dir[2]);
  if (target.z === cell.z - 1)
    return !!(target.ramps & (((dir[2] << 2) | (dir[2] >> 2)) & 15));
  return false;
}
export function routeTo(map, start, goal) {
  const queue = [[start]],
    visited = new Set([start.join()]);
  for (let k = 0; k < queue.length; k++) {
    const path = queue[k],
      [x, y] = path.at(-1);
    if (x === goal[0] && y === goal[1]) return path;
    for (const [dx, dy] of directions) {
      const next = [x + dx, y + dy];
      if (!visited.has(next.join()) && canStep(map, x, y, ...next)) {
        visited.add(next.join());
        queue.push(path.concat([next]));
      }
    }
  }
  return [];
}
export function solid(map, x, y) {
  const c = map.grid[Math.floor(y / 32)]?.[Math.floor(x / 32)];
  if (!c) return map.kind === "vault";
  return (
    !!c.solid &&
    (!c.breakable ||
      !map.craters.some(([u, v, r]) => (u - x) ** 2 + (v - y) ** 2 <= r * r))
  );
}
export function carve(map, x, y, r = 25) {
  if (
    !Number.isFinite(x + y + r) ||
    !map.grid.some((row) => row.some((c) => c?.breakable))
  )
    return false;
  map.craters.push([R(x), R(y), R(cap(r, 1, 100))]);
  return true;
}
// Collision is tested on the same 1px grid as the rendered crater masks.
export function arcCast(map, from, velocity, gravity = 220, wind = 0) {
  const path = [];
  for (let j = 0; j < 1500; j++) {
    const t = j / 240,
      x = from[0] + velocity[0] * t + wind * t * t * 0.5,
      y = from[1] + velocity[1] * t + gravity * t * t * 0.5;
    path.push([R(x), R(y)]);
    if (x < 0 || x >= W || y >= H) return { path, hit: null };
    if (solid(map, R(x), R(y))) return { path, hit: path.at(-1) };
  }
  return { path, hit: null };
}
export function gateState(map, players) {
  const held = map.entities
    .filter(
      (e) =>
        e.name === "plate" &&
        players.some((p) => A(p.x - e.x) < 17 && A(p.y - e.y) < 6),
    )
    .map((e) => e.switch);
  return { gateOpen: held.includes("A"), liftRaised: held.includes("B") };
}
export function mine(map, x, y) {
  const c = map.grid[y]?.[x];
  if (!c?.resource) return 0;
  c.resource--;
  const v = map.entities.find(
    (e) => e.x === x && e.y === y && e.name === "oreVein",
  );
  if (v) {
    v.quantity = c.resource;
    if (!c.resource) v.name = "rock";
  }
  return 1;
}
