// Standalone tile generator and brush. No preset entities or camera scripts.
import { Pic, cap, rng, hi, lo, white } from "./pixel.js";
import {
  directions,
  road,
  roads,
  tile,
  maskAt,
  diamond,
  materials,
} from "./terrain.js";
import { project, cellFromPoint } from "./maps.js";
import { scenery } from "./scene.js";
export function updateRamps(map) {
  map.grid.forEach((row, y) =>
    row.forEach((v, x) => {
      if (!v) return;
      v.ramps = maskAt(map.grid, x, y, (a, b) => !b.solid && b.z === a.z + 1);
    }),
  );
  return map;
}
export function createField(
  view = "roads",
  seed = 171,
  mat = "meadow",
  surface = "asphalt",
  lanes = 2,
  variant = 0,
) {
  if (
    !["top", "side", "face", "isometric", "roads"].includes(view) ||
    !materials.includes(mat) ||
    !roads.includes(surface)
  )
    throw RangeError("Unknown field style");
  if (!Number.isInteger(lanes) || lanes < 1 || lanes > 4)
    throw RangeError("Expected one to four lanes");
  const iso = view === "isometric",
    width = iso ? 9 : 20,
    height = iso ? 9 : 11;
  const rnd = rng(seed),
    int = (n) => Math.floor(rnd(n)),
    range = (n) => Array.from({ length: n }, (_, i) => i);
  const make = (w, h, fn) => range(h).map((y) => range(w).map((x) => fn(x, y)));
  const z = make(width, height, () => 0);
  for (let i = 0; i < 3; i++) {
    const cx = 2 + int(width - 4),
      cy = 2 + int(height - 4),
      r = 2 + int(3);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        z[y][x] = hi(z[y][x], r - Math.floor(Math.hypot(x - cx, y - cy)));
  }
  const line = [6 + int(3)];
  for (let x = 1; x < width; x++) line[x] = cap(line[x - 1] + int(3) - 1, 4, 9);
  const grid = make(width, height, (x, y) => {
    if ((view === "side" || view === "face") && y < line[x]) return null;
    const style =
      view === "top" && z[y][x] === 0
        ? mat === "lagoon"
          ? "dunes"
          : "lagoon"
        : view === "roads"
          ? "meadow"
          : mat;
    return {
      mat: style,
      z: iso ? z[y][x] : 0,
      variant: (int(4) + variant) % 4,
      solid:
        view === "side" ||
        view === "face" ||
        ((style === "lagoon" || style === "magma") && !iso && view !== "roads"),
    };
  });
  const streets = make(10, 5, () => 0);
  if (view === "roads") {
    const a = 1 + int(3),
      b = 6 + int(3),
      c = 2;
    for (let x = 0; x < 10; x++) streets[c][x] = 1;
    for (let y = 0; y < 5; y++) streets[y][a] = streets[y][b] = 1;
    for (let i = 0; i < 3; i++) {
      const y = i === 1 ? 0 : 4,
        x0 = i === 0 ? 0 : a,
        x1 = i === 2 ? 9 : b;
      if (int(3)) for (let x = x0; x <= x1; x++) streets[y][x] = 1;
    }
  }
  return updateRamps({
    version: 4,
    kind: "field",
    view,
    seed: Number(seed) >>> 0,
    width,
    height,
    grid,
    roads: streets,
    lanes,
    surface,
    material: mat,
    cell: 32,
    projection: iso
      ? "isometric"
      : view === "side" || view === "face"
        ? "side"
        : "overhead",
    entities: [],
    links: [],
    spawns: [],
    route: [],
    craters: [],
  });
}
export function fieldFromPoint(map, u, v) {
  if (map.view === "roads") {
    const x = Math.floor(u / 64),
      y = Math.floor((v - 16) / 64);
    return map.roads[y]?.[x] === undefined ? null : [x, y];
  }
  return cellFromPoint(map, u, v);
}
export function paintCell(
  map,
  x,
  y,
  mode = "toggle",
  mat = map.material,
  variant = 0,
) {
  if (map.view === "roads") {
    if (map.roads[y]?.[x] === undefined) return false;
    map.roads[y][x] =
      mode === "erase" ? 0 : mode === "paint" ? 1 : 1 - map.roads[y][x];
    return true;
  }
  if (typeof map.grid[y]?.[x] === "undefined" || !materials.includes(mat))
    return false;
  const c = map.grid[y][x],
    iso = map.view === "isometric";
  if (iso && ["raise", "lower"].includes(mode)) {
    const max = lo(4, Math.floor((25 + 16 * (x + y)) / 12));
    c.z = cap(c.z + (mode === "raise" ? 1 : -1), 0, max);
  } else if ((mode === "erase" || (mode === "toggle" && c)) && !iso)
    map.grid[y][x] = null;
  else
    map.grid[y][x] = {
      z: c?.z || 0,
      mat,
      variant: variant & 3,
      solid: map.projection === "side" || mat === "lagoon" || mat === "magma",
    };
  updateRamps(map);
  return true;
}
export function fieldView(map, ms = 0) {
  const iso = map.projection === "isometric",
    side = map.projection === "side";
  const p = side ? scenery("morning", map.seed).clone() : new Pic(640, 352);
  if (!side)
    for (let y = 0; y < 11; y++)
      for (let x = 0; x < 20; x++) {
        if (iso)
          p.blit(
            tile("lagoon", 15, "top", (x + Math.floor(ms / 265)) % 4),
            x * 32,
            y * 32,
          );
        else p.b(x * 32, y * 32, 32, 32, (x + y) % 2 ? "#241b41" : "#312751");
      }
  for (let y = 0; y < map.height; y++)
    for (let x = 0; x < map.width; x++) {
      const c = map.grid[y][x];
      if (!c) continue;
      const m = maskAt(map.grid, x, y, (a, b) =>
        iso ? b.z >= a.z : a.mat === b.mat,
      );
      const ground = tile(c.mat, m, side ? map.view : "top", c.variant);
      if (!iso) {
        p.blit(ground, x * 32, y * 32);
        continue;
      }
      const [u, v] = project(map, x, y);
      p.blit(diamond(ground, c.mat, c.z * 12 + 12), u - 32, v - 16);
      for (const [dx, dy, bit] of directions)
        if (c.ramps & bit) {
          const a = (dx - dy) * 17,
            b = (dx + dy) * 8;
          for (let i = -1; i < 2; i++)
            p.l(
              u + a - 5 + 2 * i,
              v + b + Math.sign(a * b) * (2 + i),
              u + a + 5 + 2 * i,
              v + b + Math.sign(a * b) * (-2 + i),
              1,
              white,
            );
        }
    }
  if (map.view === "roads")
    map.roads.forEach((line, y) =>
      line.forEach((r, x) => {
        if (r)
          p.blit(
            road(
              map.surface,
              maskAt(map.roads, x, y, (a, b) => !!b),
              map.lanes,
            ),
            64 * x,
            16 + 64 * y,
          );
      }),
    );
  return p;
}
// Restore editable fields only. Rebuild dimensions, orientation and masks locally.
export function loadField(raw) {
  const o = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (
    o?.version !== 4 ||
    o.kind !== "field" ||
    !Number.isInteger(o.seed) ||
    o.seed < 0 ||
    o.seed > 4294967295
  )
    throw Error("Choose a World Studio field JSON");
  const map = createField(o.view, o.seed, o.material, o.surface, o.lanes);
  const rows = (a, w, h) =>
    Array.isArray(a) &&
    a.length === h &&
    a.every((row) => Array.isArray(row) && row.length === w);
  if (!rows(o.grid, map.width, map.height) || !rows(o.roads, 10, 5))
    throw RangeError("Unexpected grid size");
  map.grid = o.grid.map((row) =>
    row.map((c) => {
      if (c === null && o.view !== "isometric") return null;
      if (
        !materials.includes(c?.mat) ||
        !Number.isInteger(c.z) ||
        c.z < 0 ||
        c.z > 4 ||
        !Number.isInteger(c.variant) ||
        c.variant < 0 ||
        c.variant > 3 ||
        typeof c.solid !== "boolean"
      )
        throw Error("Invalid tile");
      return { mat: c.mat, z: c.z, variant: c.variant, solid: c.solid };
    }),
  );
  map.roads = o.roads.map((row) =>
    row.map((r) => {
      if (r !== 0 && r !== 1) throw Error("Invalid road");
      return r;
    }),
  );
  return updateRamps(map);
}
