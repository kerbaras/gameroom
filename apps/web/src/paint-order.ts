import { STROKE_OVER_FILL } from '../outlined-text';

const SIZE = 40;
/** A red letter with a blue stroke wider than the letter, asked to be painted under the fill. */
const SAMPLE =
  `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><foreignObject width="${SIZE}" height="${SIZE}">` +
  `<div xmlns="http://www.w3.org/1999/xhtml" style="font: 900 ${SIZE}px/1 sans-serif; color: #f00; -webkit-text-stroke: ${SIZE * 2}px #00f; paint-order: stroke fill">M</div>` +
  '</foreignObject></svg>';

/** Whether the pixels (RGBA) of the painted sample show none of its fill: the stroke went over it. */
export function strokeCoversFill(pixels: Uint8ClampedArray): boolean {
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i]! > 200 && pixels[i + 2]! < 50 && pixels[i + 3]! > 200) return false;
  return true;
}

/**
 * Marks the page when the engine paints a text stroke over the fill whatever `paint-order` says, as Chromium did
 * before 123: the styles then draw outlined text another way (`outlined-text.ts`). `CSS.supports` cannot tell, since
 * those engines accept the property and ignore it on HTML text, so a sample is painted and looked at. An engine
 * that will not paint or show the sample is taken to be a current one.
 */
export function markStrokeOverFill(): void {
  const sample = new Image();
  sample.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const context = canvas.getContext('2d');
    if (!context) return;
    try {
      context.drawImage(sample, 0, 0);
      const covered = strokeCoversFill(context.getImageData(0, 0, SIZE, SIZE).data);
      document.documentElement.classList.toggle(STROKE_OVER_FILL, covered);
    } catch {
      // Reading the canvas back is refused where an SVG image with HTML in it taints it (Safari).
    }
  };
  sample.src = `data:image/svg+xml,${encodeURIComponent(SAMPLE)}`;
}
