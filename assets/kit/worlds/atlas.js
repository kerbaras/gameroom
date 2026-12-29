import { Pic, G, looks } from "./pixel.js";
import {
  gear,
  gearLabels,
  gearTimes,
  inventory,
  projectile,
  equipped,
} from "./gear.js";
import { fleet, chassis, ride, views } from "./vehicles.js";
import { species, beast } from "./life.js";
import {
  tile,
  materials,
  road,
  roads,
  fixtures,
  fixture,
  maskAt,
  diamond,
} from "./terrain.js";
export function sheet(frames, cols, w, h, pivot, tags = {}) {
  const art = new Pic(w * cols, h * Math.ceil(frames.length / cols));
  const meta = {
    width: art.w,
    height: art.h,
    columns: cols,
    cell: [w, h],
    pivot,
    ...tags,
    frames: [],
  };
  frames.forEach((k, i) => {
    const { art: a, ...info } = k;
    const x = (i % cols) * w,
      y = Math.floor(i / cols) * h;
    if (a.w > w || a.h > h) throw Error("Overflow in " + k.name);
    art.blit(a, x, y);
    meta.frames.push({ ...info, rect: [x, y, w, h], bounds: a.bounds() });
  });
  return { art, meta };
}
export function creatureSheet(name, only = null) {
  const list = [],
    clips = {};
  for (const n of only ? [only] : G.actions) {
    const clip = G.clips[n];
    clips[n] = {
      start: list.length,
      count: clip.frames.length,
      loop: clip.loop,
      duration: G.duration(clip),
    };
    clip.frames.forEach(({ ms, event }, i) =>
      list.push({ ...beast(name, n, i), ms, ...(event ? { event } : {}) }),
    );
  }
  return sheet(list, only ? list.length : 18, 72, 72, [36, 60], {
    name,
    kind: species[name][0],
    clips,
  });
}
export function kitSheet(name, bank = "hand", look = looks[0], flip = false) {
  const frames = Array.from({ length: 8 }, (_, i) => {
    const art =
      bank === "hand"
        ? gear(name, i)
        : bank === "projectile"
          ? { art: projectile(inventory[name][1], i) }
          : equipped(name, i, look, flip);
    return {
      ...art,
      ms: gearTimes[i],
      phase: gearLabels[i],
      ...(i === 4 ? { event: "contact" } : {}),
    };
  });
  const tags = { name, bank, profile: inventory[name] };
  if (bank === "hand") return sheet(frames, 8, 64, 64, null, tags);
  if (bank === "projectile") return sheet(frames, 8, 40, 40, [20, 20], tags);
  return sheet(frames, 8, 160, 128, [80, 100], { ...tags, look, flip });
}
export function vehicleSheet(
  name,
  layer = "crew",
  team = 0,
  crew = looks.slice(0, fleet[name][1]),
) {
  const frames = [];
  for (const view of views)
    for (let i = 0; i < 8; i++) {
      const { front, rear, ...bindings } = chassis(name, view, i, team);
      frames.push({
        art:
          layer === "front"
            ? front
            : layer === "rear"
              ? rear
              : ride(name, view, i, team, crew),
        view,
        ms: 100,
        ...bindings,
      });
    }
  return sheet(frames, 8, 224, 112, [112, 96], {
    name,
    layer,
    views,
    team,
    max: fleet[name][1],
    crew: layer === "crew" ? crew : undefined,
  });
}
export function landscapeSheet(view, variant = 0) {
  const frames = [];
  if (view === "roads") {
    for (let style of roads)
      for (let lanes = 1; lanes <= 4; lanes++)
        for (let mask = 0; mask < 16; mask++)
          frames.push({ art: road(style, mask, lanes), style, lanes, mask });
    return sheet(frames, 16, 64, 64, [32, 32], { view });
  }
  if (view === "props") {
    for (let name of fixtures)
      for (let i = 0; i < 8; i++)
        frames.push({ art: fixture(name, i), name, ms: 130 });
    return sheet(frames, 16, 80, 96, [40, 80], { view });
  }
  const iso = view === "isometric";
  for (const mat of materials)
    for (let m = 0; m < 16; m++) {
      const p = tile(mat, m, iso ? "top" : view, variant);
      frames.push({ art: iso ? diamond(p, mat, 12) : p, mat, mask: m });
    }
  return sheet(
    frames,
    16,
    iso ? 64 : 32,
    iso ? 44 : 32,
    iso ? [32, 16] : [16, 16],
    { view, variant },
  );
}
// Importable Tiled maps reference adjacent sheets. The authoritative world
// JSON additionally stores runtime geometry, entities and individual cuts.
export function tiled(map) {
  const iso = map.projection === "isometric",
    side = map.projection === "side";
  const view = iso ? "isometric" : side ? map.view || "side" : "top",
    tw = iso ? 64 : 32,
    th = 32;
  const gids = map.grid.flatMap((row, y) =>
    row.map((v, x) =>
      !v
        ? 0
        : 1 +
          materials.indexOf(v.mat) * 16 +
          maskAt(map.grid, x, y, (a, b) =>
            iso ? b.z >= a.z : a.mat === b.mat,
          ),
    ),
  );
  const tileset = (firstgid, n, w, h, num) => ({
    firstgid,
    name: n,
    image: "../Terrain/" + n + ".png",
    tilewidth: w,
    tileheight: h,
    columns: 16,
    tilecount: num,
    imagewidth: w * 16,
    imageheight: (h * num) / 16,
    margin: 0,
    spacing: 0,
  });
  const tilesets = [tileset(1, view, tw, iso ? 44 : 32, materials.length * 16)];
  const common = {
    x: 0,
    y: 0,
    width: map.width,
    height: map.height,
    opacity: 1,
    visible: true,
  };
  const layers = [
    { ...common, id: 1, type: "tilelayer", name: "Ground", data: gids },
  ];
  if (iso) {
    const heights = map.grid.flat().map((c) => c?.z || 0);
    for (let level = 0; level <= Math.max(...heights); level++) {
      const layer = level
        ? {
            ...common,
            id: 3 + level,
            type: "tilelayer",
            name: "Height " + level,
            offsety: -12 * level,
          }
        : layers[0];
      layer.data = gids.map((gid, i) => (heights[i] >= level ? gid : 0));
      if (level) layers.push(layer);
    }
  }
  if (map.kind === "circuit" || map.view === "roads") {
    tilesets.push(tileset(300, "roads", 64, 64, 256));
    const data = new Array(map.width * map.height).fill(0);
    map.roads.forEach((r, y) =>
      r.forEach((v, x) => {
        if (v)
          data[2 * y * map.width + 2 * x] =
            300 +
            roads.indexOf(map.surface || "asphalt") * 64 +
            (map.lanes - 1) * 16 +
            maskAt(map.roads, x, y, (a, b) => !!b);
      }),
    );
    layers.push({
      ...common,
      id: 2,
      name: "Roads",
      type: "tilelayer",
      offsety: 48,
      data,
    });
  }
  const objects = map.entities.map(({ name, x, y, ...e }, i) => ({
    id: i + 1,
    name,
    x: iso ? x * 32 + 16 : x,
    y: iso ? y * 32 + 16 : y,
    point: true,
    visible: true,
    rotation: 0,
    width: 0,
    height: 0,
    properties: Object.entries(e).map(([k, v]) => ({
      name: k,
      type:
        typeof v === "number"
          ? "float"
          : typeof v === "boolean"
            ? "bool"
            : "string",
      value: v,
    })),
  }));
  layers.push({
    id: 3,
    type: "objectgroup",
    draworder: "topdown",
    name: "Entities",
    x: 0,
    y: 0,
    objects,
    opacity: 1,
    visible: true,
  });
  return {
    type: "map",
    version: "1.10",
    orientation: iso ? "isometric" : "orthogonal",
    renderorder: "right-down",
    infinite: false,
    tilewidth: tw,
    tileheight: th,
    width: map.width,
    height: map.height,
    layers,
    tilesets,
    nextlayerid: 1 + Math.max(...layers.map((l) => l.id)),
    nextobjectid: objects.length + 1,
  };
}
