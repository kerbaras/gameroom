# Bumper Buddies credits

All art is TapUp's own Sunset Club sprite kit (v4) or the players' shared avatars. No third-party assets are included.

| What | From |
| --- | --- |
| `art/top-0.png` to `art/top-3.png`: the lagoon, the sand banks and the float's timber deck | `dist/kit/Terrain/top.png`, `top-1.png`, `top-2.png`, `top-3.png` |
| `art/props.png`: palms, rocks, coral, reeds and buoys | `dist/kit/Terrain/props.png` |
| `art/koi.png`, `art/puffer.png`, `art/reefShark.png`: the fish | `dist/kit/Life/fish/` |
| Impact, shock, stun, splash, ripple and star effects; the phone's hold cue | `packages/engine/sprites`, drawn at run time |

The sheets are copied as built by `npm run assets -- Terrain Life`; `sprites.ts` says where each sprite sits on them. Only
the float's striped rim and side, the swim rings and the aiming arrows are painted in code by `scene.ts`, in the
players' colours. `thumbnail.webp` is a TV screenshot of the game being played.
