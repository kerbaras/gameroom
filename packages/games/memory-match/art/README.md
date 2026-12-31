# Memory Match TV art

Both files are cut from the Sunset Club sprite kit, built with `npm run assets -- Life Terrain` into `dist/kit`.

| File | What it is |
| --- | --- |
| `faces.png` | The card faces. One row a creature, in the order of `FACES` in `logic.ts`: `pet/corgi`, `pet/tabby`, `pet/chick`, `pet/turtle`, `bird/bluebird`, `bug/bee`, `fish/koi`, `fish/reefShark`, `monster/bat`, `monster/jelly`, `monster/imp`, `monster/mimic`, `bird/gull`, `bug/beetle`, `bug/spider`, `fish/puffer`, `monster/drone`, `monster/wisp` from `dist/kit/Life`. Each row is the frames of the `idle` (10), `cheer` (8) and `refuse` (6) clips, as 60 px cells cut from the kit's 72 px cells at (6, 7). `face.tsx` holds the frame timings. |
| `twins.png` | The twins of the Look-alikes level: the first twelve rows of `faces.png` in the opposite colours. Every pixel that is neither grey nor ink (saturation over 50 and value over 95, of 255) has its hue turned half way round; the outline and the whites are the kit's. |
| `table.png` | The table behind the board: the fully surrounded `moss` tile of `dist/kit/Terrain/top.png` and its three variants (`top-1` to `top-3`), 32 px each, in a 2 by 2 block that `memory-match.css` repeats. |
