# Star Scoop art

Everything the game draws comes from TapUp's own Sunset Club sprite kit, built by `npm run assets` from `assets/kit`.
It is original to this repository and covered by its licence. No third-party art is used.

| File in `art/` | Sheet in `dist/kit` | Used for |
| --- | --- | --- |
| `starfighter-rear.png`, `starfighter-front.png` | `Garage/starfighter/rear`, `front` | The ships: the front view, repainted in each pilot's colour |
| `boulder.png` | `Life/obstacle/boulder` | The rocks that fall |
| `crystal.png` | `Life/obstacle/crystal` | Scenery on the moon |
| `terrain-side.png` | `Terrain/side` | The moon tiles under the ships |
| `terrain-props.png` | `Terrain/props` | Scenery on the moon: rock, lantern, ore vein |
| `sky.png` | none | The backdrop of the kit's orbit scene (`Examples/orbit`) without its ship and creatures |

The sheets are copied unchanged. `sky.png` is what `spaceBG(new Pic(640, 352), 171, 0)` from `assets/kit/worlds`
draws, 171 being the seed of `Examples/orbit`. `sprites.ts` holds the part of the kit's notes the sheets are read by.

The pilots are the players' own avatars. The stars and gems are the console's props (`sunStar`, `gem`), the sparks,
bursts, impacts and dizzy stars its effects, and the tap hints on the phone its gesture cues
(`packages/engine/client/sprites`).

`thumbnail.webp` is a screenshot of the game running.
