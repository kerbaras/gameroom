# Burrow Blast TV sprites

Drop PNGs here to replace the drawn art on the TV. Each slot is optional: a missing file keeps the drawn fallback.
Every pack and its licence is recorded in `../CREDITS.md`; add a row there for any file you add.

| File | Used for | Drawn at (world is 320 x 180) |
| --- | --- | --- |
| `background.png` | Sky and scenery behind the hills | Covers the stage, cropped to 16:9 from the centre |
| `ground.png` | Seamless dirt tile filling the terrain | Tiled at 16 x 16 |
| `water.png` | Seamless water tile | Tiled at 16 x 16 |
| `critter-1.png` ... `critter-N.png` | One character per seat, round, facing the viewer; seats beyond N wrap around | 14 x 14, feet at the bottom edge |
| `cannon.png` | Launcher barrel, pointing right, pivot at the left edge | 11 x 3.5 |
| `shot.png` | Projectile, pointing right | 9 x 6, turned along its flight |
| `explosion-1.png` ... `explosion-N.png` | Explosion frames, played in order over 0.9 s | 52 x 52, centred on the impact |
