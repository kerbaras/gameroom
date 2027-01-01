# Paper Planes render bench: Canvas vs low-res Canvas vs PixiJS

Throwaway prototype for the "should the TV move to PixiJS" question. Not wired into the app.

- `?r=canvas` the shipped `packages/games/paper-planes/scene.ts`
- `?r=lite` the same scene at half backing resolution with the backdrop cached (`scene-lite.ts`)
- `?r=pixi` a PixiJS 8 / WebGL port (`scene-pixi.ts`); `&scale=0.5` renders it at half resolution

Run: `npx vite build -c bench/pixi/vite.config.ts && node bench/pixi/run.mjs`

Env: `VARIANTS`, `RATES` (CPU throttle), `SKIES`, `N` (players), `SHOTS=dir`, `GL=1`, `CHROME_ARGS`, `CHROME` (binary path).

The VM has no GPU: WebGL runs on SwiftShader, so the Pixi frame rates here are a floor, not a TV prediction.
