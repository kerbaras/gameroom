# The console and the games

TapUp is a console: a system that games run inside. The console and its games share one look, called Sunset Club, and one cast: each player builds a character on their phone when they join, and that character is who they are on every screen, in every game.

The framework owns the look and the cast. A game owns its rules, its stage and its controls, and draws its players with what the framework hands it.

| | Framework owns | Game owns |
|---|---|---|
| **Look** | The tokens, fonts and panel shapes in `apps/web/src/styles.css` | Its own stage art, in the same style |
| **Players** | Name, avatar and colour: chosen on the phone, kept by the room, drawn by `AvatarSprite` | Where each avatar stands and which clip it plays |
| **Sprites** | The kit's effects, props and gesture cues: `EffectSprite`, `PropSprite`, `CueSprite` | Which ones it uses, when and where |
| **TV** | Home, lobby, results, the launch card, system overlays (connection lost, room full) | Every pixel of the stage while it runs |
| **Phone** | The join screen and wardrobe, the controller shell, buttons, the gesture surface | Which gestures it listens to, the words on the pad, at most two buttons |

## Avatars

A player's persona is `player.avatar`, on every `Player` a game receives (`spawn` or `deal`, and the `Tv` component's `players`):

```ts
type Avatar = { animal: number; color: number; outfit: number; accessory: number };
```

Each field is an index into a list in `packages/engine/avatar/palette.ts` (8 animals, 8 colours, 6 outfits, 6 extras). The room keeps the avatar with the seat, so it survives a reload, and a player can only change it between games. `player.color` is the avatar's main colour as hex; no two players in a room have the same one, so it is also the colour for anything else that belongs to that player (a lane, a score, a cursor).

Draw a player with the framework's renderer, never with art of your own:

```tsx
import { AvatarSprite } from '../../client/avatar';

<AvatarSprite avatar={player.avatar} action="runRight" play />   // animated, on the clip's own timing
<AvatarSprite avatar={player.avatar} action="jump" frame={2} />   // one pose
```

- It is an SVG of square pixels: give it a width or a height in CSS and it stays crisp. Its feet stand on the bottom edge, centred.
- `action` is one of the clips in `packages/engine/avatar/motion.ts`: `idle`, `wave`, `cheer`, `runLeft`/`runRight`/`runUp`/`runDown`, `walk…`, `jump`, `swim`, `climb`, `push`, `punch`, `hit`, `win`, `lose`, `sleep` and more. `clips[action].frames` gives each frame's length in ms and `frameAt(clip, ms)` the frame showing at a time, for a game that drives animation from its own clock.
- A game that draws on a canvas uses `avatarCanvas(avatar, action, frame)` from the same file: a cached 72 × 72 canvas for `drawImage`.
- On a TV a frame costs as many pixels as the canvases it touches have, however little of them it paints. `packages/engine/client/screen.ts` keeps that low: `layCanvas` for a layer of kit art at the art's own pixels, scaled up by the browser; `createLabels` for lettering that moves over it; and `fitCanvas`, one pixel per CSS pixel on any screen, only where sprites of other scales need a canvas the size of the TV.
- Game logic never needs the art. `packages/engine/avatar` (no DOM) has the type, the lists and `avatarColor(avatar)`; `playGame` gives its test players avatars.

## Effects, props and cues

The rest of the Sunset Club kit is drawn by the framework too, in the avatars' pixels. The names are the lists in `packages/engine/sprites` (no DOM); the components are in `packages/engine/client/sprites.tsx`:

```tsx
import { CueSprite, EffectSprite, PropSprite, useEffects } from '../../client/sprites';

<EffectSprite name="splash" onDone={remove} />        // plays once, then draws nothing
<PropSprite name="coin" play />                       // loops its eight frames
<PropSprite name="balloon" color={player.avatar.color} />
<CueSprite name="swipeUp" />                          // on a pad: the gesture, acted out
```

- **Effects** (24): `dust`, `landing`, `splash`, `foam`, `ripple`, `smoke`, `spark`, `burst`, `impact`, `shock`, `slash`, `parry`, `shield`, `boost`, `freeze`, `heal`, `stun`, `confetti`, `portal`, `heart`, `alert`, `sleep`, `star`, `pop`. `shield`, `boost`, `stun`, `portal`, `sleep` and `star` loop until unmounted; the rest are one-shots.
- **Props** (24): `wings`, `sunStar`, `storm`, `soda`, `flag`, `stoplight`, `ball`, `pin`, `glove`, `shield`, `balloon`, `lily`, `coin`, `gem`, `chest`, `trophy`, `heart`, `bell`, `crate`, `potion`, `bomb`, `key`, `spring`, `gift`.
- **Cues** (12): `tap`, `hold`, `doubleTap`, `swipeUp`/`Down`/`Left`/`Right`, `shake`, `tilt`, `blow`, `punch`, `block`.
- Each is centred on its box and laid out by the same square as an avatar: give it the avatar's size and its pixels are the avatar's size. Effects spread past the box.
- **Holding a prop.** `<AvatarSprite attach={[{ prop: 'flag', socket: 'pawB' }]} />` draws the prop on one of the avatar's sockets and moves it with the pose: `pawB` for one hand, `grip` for both, `chest` with `behind` for wings, `crown` for above the head. Keep the array's identity between renders.
- **Effects from the animation.** Clips mark their moments: `stepL`/`stepR` in a run, `takeoff`/`land` in a jump, `impact` in a punch, `splash` in a swim. `<AvatarSprite onEvent={(event, at) => …} />` hears them with that frame's sockets; `socketPosition(at.footA)` is the socket as a fraction of the avatar's box. `useEffects()` keeps the list of effects playing. Count Up does this for the dust under its runners.
- A game on its own clock asks `eventsBetween(clip, from, to)` (in `packages/engine/avatar`) each tick, and a canvas game draws `effectCanvas(name, frame)` and `itemCanvas(name, frame, color)`, 72 × 72 with the pivot at (36, 36).

## TV: the stage

While a game runs, the console draws nothing of its own: the game's `Tv` component is the only child of `<main class="stage">`, which fills the screen.

- Draw the stage in the Sunset Club style: pixel art, saturated dusk colours, ink (`#1b0d3c`) outlines, the console's display font for big words. The console tokens are there to use. Start every selector with the game's prefix.
- Fill the stage, margins included: the console adds no padding around a game.
- Do not draw console chrome: no TapUp wordmark, room code, QR code or connection state. The console draws those when it needs them.
- The console draws over the stage only for the launch card (about a second and a half when the game starts) and system overlays such as a lost connection. They sit beside the stage, not in it. Do not depend on anything showing through them.

## Phone: the controller is the console's

The phone is one controller for every game. During a game it is filled with its player's colour and the tokens are re-read against it: `--text` is the ink on the fill, `--accent` is a solid ink block with `--accent-fg` (the player's colour) on it, `--surface` is a tint, `--signal` is the bright flash for "act now".

- Use the tokens. No colours of your own on the phone, and never `--player` as a background: the page already is that colour.
- Prefer gestures (swipe, tap, hold, shake, tilt) over buttons. One screen never shows more than two buttons. The wardrobe follows the same rule: tap the character to shuffle, swipe a row to change a part.
- The pad's words are part of the game; its type, sizes and shapes are not.

## Changing the console

The tokens and the console's screens live in `apps/web/src/styles.css`; the fonts (Lilita One, Nunito, both under the SIL Open Font License) and the lobby backdrop are in `apps/web/src/assets/`, bundled, not fetched. The avatar art is code, in `packages/engine/avatar/`, and the effects, props and cues in `packages/engine/sprites/`: adding an animal, outfit or extra there adds it to the wardrobe and to every game at once. Console blocks are a white or violet panel with a thick ink outline and a hard ink shadow below; no soft shadows, no emoji.
