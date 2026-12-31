# Burrow Blast TV sprites

Sheets cut from the Sunset Club sprite kit; `../CREDITS.md` records where each comes from and `../sprites.ts` how each is used.
A sheet is one row of 8 frames. A kit pixel is drawn half a world unit wide (the world is 320 x 180), the size of an avatar's pixel.

| File | Used for |
| --- | --- |
| `background.png` | The sunset behind the hills, cropped to 16:9 from the centre |
| `ground.png`, `turf.png` | The dirt that fills the terrain and the grass that caps it, column by column |
| `water.png`, `surf.png` | The sea and its top row |
| `gear-<name>.png` | A seat's weapon in the hand: ready, windup, aim, commit, contact, follow, recover, rest |
| `shot-<name>.png` | What that weapon fires, pointing right |
| `fixture-<name>.png` | Scenery standing on the ground, clouds, and the buoy left where somebody drowned |
| `<name>-islands.png`, `<name>-canyon.png` | The same for the other two levels, drawn by `build.ts` with their fixtures |
