# Boardwalk Bowl credits

No third-party assets are included. Everything is either drawn for this game in code or comes from the Sunset Club
sprite kit the repository owner supplied (its source is `assets/kit`).

- The pins, the balls, the trophy, the dust, impact, burst, spark and confetti effects and the phone's gesture cues are
  the kit's sprites, drawn by `packages/engine/sprites`. The bowlers are the players' own avatars.
- `art/deck.png`, `art/palm.png` and `art/lamp.png` are cut from the kit's `Terrain` sheets as `npm run assets` builds
  them: the `deck` tile of the top view (`top.png`, mask 15), and the eight frames of the `palm` and `lamp` fixtures
  (`props.png`) side by side.
- `art/sand.png` and `art/stone.png`, the ground of Trick Racks and Bumper Lane, are drawn by `art/build.ts` from the kit's
  `dunes` and `dungeon` tiles. `art/bumper.png` is drawn there for this game.
- `art.ts` paints the lanes, the three skies, the big wheel and the string of lights onto canvases.

`thumbnail.webp` is a screenshot of the game.
