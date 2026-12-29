# Bluff It sprite slots

Drop PNGs with these names into this folder and the TV scene picks them up at build time
(`art.ts`). Any slot left empty falls back to the CSS-drawn stand-in. Record the pack and
its licence in `../CREDITS.md`.

| File | Used for | Notes |
|---|---|---|
| `character-0.png` … `character-7.png` | The contestant standing on each player's podium | One per seat, in join order; fewer than 8 are reused in a cycle. Transparent background, roughly square. |
| `emote-thinking.png` | Bubble over a contestant who has not answered yet | |
| `emote-done.png` | Bubble over a contestant who has answered | |
| `stamp-lie.png` | Stamped on an answer card revealed as a lie | Replaces the "Lie!" tag. |
| `stamp-true.png` | Stamped on the true answer | Replaces the "True!" tag. |
| `backdrop.png` | Full-screen stage behind everything | Drawn `cover`, replaces the sunburst. |
