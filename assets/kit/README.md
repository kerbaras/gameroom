# Sunset Club sprite kit

The source of the console's pixel art. Everything is drawn by code, so the sheets are built, not stored:

```sh
npm run assets                    # every sheet, to dist/kit (about 20 s, 65 MB)
npm run assets -- Gear Terrain    # only these folders
```

| Folder in `dist/kit` | What it holds | Drawn by |
| --- | --- | --- |
| `Cast`, `Wardrobe` | The eight avatars with all 51 actions; every outfit and accessory | `packages/engine/avatar/` |
| `Effects`, `Props`, `Controls` | 24 effects, 24 props, 12 phone gesture cues | `packages/engine/sprites/` |
| `Life` | Creatures, pets, obstacles and traps | `worlds/life.js` |
| `Gear` | Tools and weapons: in hand, in flight, worn | `worlds/gear.js` |
| `Garage` | Vehicles, in layers that seat avatars, in four team paints | `worlds/vehicles.js` |
| `Terrain` | Tiles in 12 materials, roads, fixtures | `worlds/terrain.js` |
| `Examples` | One seeded map per scene type, as a picture and as data | `worlds/maps.js`, `field.js`, `scene.js` |

Each PNG has a JSON file beside it with the frame rectangles, timings and anchor points; avatars also list where a hand, foot or head is in every frame.

`sheets.ts` lists the sheets and `build.ts` writes them. To change a sprite, edit the code that draws it, build its folder, look at the result, then update the snapshot in `kit.test.ts`.

A game that ships a sheet copies the file it needs into its own folder. `dist/kit` is not committed and the app does not read it.

The art is original to TapUp's Sunset Club sprite kit (v4). `worlds/` is the kit's own source without its offline viewer and demo games.
