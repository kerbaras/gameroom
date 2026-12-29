# Updraft art

`sprites.ts` loads every PNG and JPG in this folder by its file name. `../CREDITS` says where each came from.

| File | Used for |
| --- | --- |
| `background.jpg` | The sky, scaled to cover the screen |
| `star.png` | Stars |
| `puff.png` | Dust behind a climbing flyer |

The flyers are not here: each one is its player's avatar, drawn by the framework (`avatarCanvas`) with its `flap`, `glide`, `dive` and `hit` clips.
