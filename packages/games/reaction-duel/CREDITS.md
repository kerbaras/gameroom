# Reaction Duel art credits

The players are the console's avatars, drawn by the framework (`packages/engine/client/avatar`). The stoplights, the cup, the bell, the tap cue and the effects (alert, dust, stun, sleep, confetti) are the sprite kit's, drawn by `packages/engine/client/sprites`.

Every image in `assets/` is cut from TapUp's own Sunset Club sprite kit (`assets/kit`, built with `npm run assets`), original art with no third-party licence to carry:

- `backdrop.png`: the top 200 rows of the kit's sunset scenery (`scenery('sunset', 171)` in `assets/kit/worlds/scene.js`).
- `oak.png`, `checkpoint.png`: the eight frames of those fixtures from the `Terrain` bank's `props` sheet, side by side.
- `bush.png`: the first frame of the `bush` fixture from the same sheet.

The clay lanes, the kerbs and the checkered line are drawn in `reaction-duel.css` in the colours of the kit's race scene.
