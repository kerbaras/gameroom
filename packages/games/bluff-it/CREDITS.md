# Bluff It credits

Everything in `art/` is cut from the Sunset Club sprite kit the project owner supplied (`assets/kit`, built with `npm run assets`):

| File | From the kit |
|---|---|
| `art/dusk.png` | The sunset backdrop: `scenery('sunset')` in `worlds/scene.js` |
| `art/boards.png` | `Terrain/side` timber tiles laid as a boardwalk: a row of top edges over two rows of fill, in the four variants |
| `art/fixtures.png` | `Terrain/props` fixtures, eight frames a row: lamp, lantern, bush, flower |

The contestants are the players' own avatars; the reactions above them (star, alert, heart, sleep, confetti), the bell, the trophy and the phone's swipe cue are drawn by the shared sprite framework (`packages/engine/client/sprites`). The cards and name plates are drawn in CSS, in the console's display font.
