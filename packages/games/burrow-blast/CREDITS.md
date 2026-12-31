# Burrow Blast credits

Everything on the TV is from the project's own Sunset Club sprite kit ("GameRoom Sprite Kit", supplied by the project owner).
The players are their console avatars and the blast, smoke, splash and hit effects are the kit's effects from the shared framework.
The sheets in `assets/` are cut from the kit's Worlds set, unchanged apart from the crop:

| Files | Kit source | Cut |
| --- | --- | --- |
| `background.png` | `scenery('sunset', 171)` in `Worlds/src/scene.js` | The whole 640 x 352 backdrop |
| `ground.png`, `turf.png` | `Worlds/Terrain/side.png`, meadow | The inner tile; the top 16 rows of the tile open to the sky |
| `water.png`, `surf.png` | `Worlds/Terrain/side.png`, lagoon | The inner tile; the tile open to the sky |
| `gear-<name>.png` | `Worlds/Gear/<name>/hand.png` | The whole sheet, 8 frames of 64 x 64 |
| `shot-<name>.png` | `Worlds/Gear/<name>/projectile.png` | The whole sheet, 8 frames of 40 x 40 |
| `fixture-<name>.png` | `Worlds/Terrain/props.png` | That fixture's 8 frames of 80 x 96 |

The islands and the canyon are drawn by `assets/build.ts` from the kit's own code: its lagoon sky, the `dunes` and `copper` tiles and
the palm, coral, reed, cactus and ore fixtures. The canyon's sky and rocks are drawn there for this game.

The HUD and the phone's aim dial are drawn in code for this game.
