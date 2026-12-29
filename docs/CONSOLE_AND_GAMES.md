# The console and the games

GameRoom is a console: a system that games run inside. The console has one look, called Ink. A game has its own.

| | Console owns | Game owns |
|---|---|---|
| **TV** | Home, lobby, results, the launch card, system overlays (connection lost, room full) | Every pixel of the stage while it runs: palette, type, art, motion |
| **Phone** | The whole controller: the player's colour, type, buttons, the gesture surface | Which gestures it listens to, the words on the pad, at most two buttons |

## TV: the stage is yours

While a game runs, the console hides its bar and renders the game's `Tv` component inside `.stage`, full screen. Ink does not reach in: `.stage` resets the shared tokens (`--bg`, `--surface`, `--text`, `--accent`, `--font`, ...) to plain game defaults, so a game that sets nothing still looks like a game and not like a console menu.

- Set your own look on your root element (`.td`, `.mm`, ...): colours, fonts, illustrations, as loud as the game wants. Prefix every class with the game's id.
- Fill the stage. Its padding is the TV-safe margin; draw your own background on your root if you want it edge to edge.
- Do not draw console chrome: no GameRoom wordmark, room code, QR code or connection state. The console draws those when it needs them.
- `--player` on an element gives a player's colour. Players keep their colour across every game, so use it wherever a player is shown.
- The console draws over the stage only for the launch card (about a second and a half when the game starts) and system overlays. Do not depend on anything showing through them.

## Phone: the controller is the console's

The phone is one controller for every game, so it keeps the console's look in every game. A seated phone is filled with its player's colour and the tokens are re-read against it: `--text` is the ink on the fill, `--accent` is a solid ink block with `--accent-fg` (the player's colour) on it, `--surface` is a tint, `--signal` is the bright flash for "act now".

- Use the tokens. No colours of your own on the phone, and never `--player` as a background: the page already is that colour.
- Prefer gestures (swipe, tap, hold, shake, tilt) over buttons. One screen never shows more than two buttons.
- The pad's words are part of the game; its type, sizes and shapes are not.

## Changing the console

The tokens and the console's screens live in `client/styles.css`. Fonts (Geist, Geist Mono) are bundled, not fetched. Keep it flat: no shadows, gradients or emoji in console screens.
