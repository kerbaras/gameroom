import { createStage, type StageRenderer } from "@tapup/engine/client/stage";

/** More pictures than a renderer takes textures in one batch (16 on canvas, 32 on the WebGL the tests run on). */
const PICTURES = 40;
const CELL = 16;

const colour = (i: number) => [i * 6, 255 - i * 6, (i * 37) % 256].join(",");

function swatch(i: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 4;
  const g = canvas.getContext("2d")!;
  g.fillStyle = `rgb(${colour(i)})`;
  g.fillRect(0, 0, 4, 4);
  return canvas;
}

/**
 * Draws a row of pictures, each its own texture and its own colour, on a stage of the asked kind, and says which of
 * them came out in another colour. The stage is gone again when it answers.
 */
async function drawRow(
  asked: StageRenderer,
): Promise<{ renderer: StageRenderer; wrong: string[] }> {
  const host = document.createElement("div");
  host.style.cssText = `position:relative;width:${PICTURES * CELL}px;height:${CELL}px`;
  document.body.append(host);
  const { stage, frame, destroy } = await createStage(host, {
    renderer: asked,
  });
  const pictures = Array.from({ length: PICTURES }, (_, i) => swatch(i));
  frame(() =>
    pictures.forEach((picture, i) =>
      stage.put(stage.image(picture), i * CELL, 0, CELL, CELL),
    ),
  );

  // A WebGL canvas keeps its picture only until the browser has shown it: copy it out in the same task.
  const shown = host.querySelector("canvas")!;
  const copy = document.createElement("canvas");
  copy.width = shown.width;
  copy.height = shown.height;
  const g = copy.getContext("2d")!;
  g.drawImage(shown, 0, 0);
  const scale = shown.width / (PICTURES * CELL);
  const wrong = pictures.flatMap((_, i) => {
    const [r, g0, b] = g.getImageData(
      (i + 0.5) * CELL * scale,
      0.5 * CELL * scale,
      1,
      1,
    ).data;
    const got = [r, g0, b].join(",");
    return got === colour(i)
      ? []
      : [`picture ${i} is ${got}, not ${colour(i)}`];
  });
  destroy();
  host.remove();
  return { renderer: stage.renderer, wrong };
}

declare global {
  interface Window {
    drawRow: typeof drawRow;
  }
}
window.drawRow = drawRow;
