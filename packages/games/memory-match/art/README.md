# Memory Match TV art

Both files are cut from the Sunset Club sprite kit, built with `npm run assets -- Life Terrain` into `dist/kit`.

| File | What it is |
| --- | --- |
| `faces.png` | The card faces. One row a creature, in the order of `FACES` in `logic.ts`: `pet/corgi`, `pet/tabby`, `pet/chick`, `pet/turtle`, `bird/bluebird`, `bug/bee`, `fish/koi`, `fish/reefShark`, `monster/bat`, `monster/jelly`, `monster/imp`, `monster/mimic` from `dist/kit/Life`. Each row is the frames of the `idle` (10), `cheer` (8) and `refuse` (6) clips, as 60 px cells cut from the kit's 72 px cells at (6, 7). `face.tsx` holds the frame timings. |
| `table.png` | The table behind the board: the fully surrounded `moss` tile of `dist/kit/Terrain/top.png` and its three variants (`top-1` to `top-3`), 32 px each, in a 2 by 2 block that `memory-match.css` repeats. |
