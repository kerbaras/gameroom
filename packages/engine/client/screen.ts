/**
 * Canvases that fill the TV. A TV paints them on its CPU, so what a frame costs is how many pixels it fills: a scene keeps
 * its kit art on a layer of the art's own few pixels, which the browser scales up, and only what needs the screen's
 * own sharpness (lettering, art at another scale) on the canvas over it.
 */

const resize = (canvas: HTMLCanvasElement, w: number, h: number) => {
  // Setting either one clears the canvas, even to what it was.
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
};

/** Gives a canvas its CSS size in pixels, however dense the screen is, and returns that size: 0 by 0 while it is not shown. */
export function fitCanvas(canvas: HTMLCanvasElement): { w: number; h: number } {
  const { clientWidth: w, clientHeight: h } = canvas;
  if (w && h) resize(canvas, w, h);
  return { w, h };
}

/** Gives a layer `w` by `h` pixels, each shown `zoom` CSS pixels wide, with its top left corner at (x, y). Its stylesheet pins it to the top left. */
export function layCanvas(layer: HTMLCanvasElement, w: number, h: number, zoom: number, x = 0, y = 0): void {
  resize(layer, w, h);
  layer.style.width = `${w * zoom}px`;
  layer.style.height = `${h * zoom}px`;
  layer.style.transform = `translate(${x}px, ${y}px)`;
}
