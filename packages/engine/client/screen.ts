/**
 * Canvases that fill the TV. What a frame costs there is how many canvas pixels change, and touching a canvas at all
 * counts as all of it. So a scene keeps its kit art on a layer of the art's own few pixels, which the browser scales up,
 * and its lettering on small canvases of its own.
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

const LETTERING = 'Lilita, "Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif';
const INK = '#1b0d3c';

/**
 * Lettering that moves over a layer, at the screen's own sharpness: each label is painted once, on a canvas just big
 * enough for it, and only moved after that. They all go in `host`, which covers the layer.
 */
export function createLabels(host: HTMLElement) {
  const pool: Array<{ canvas: HTMLCanvasElement; shows: string }> = [];
  const ruler = document.createElement('canvas').getContext('2d')!;
  let used = 0;
  const fontOf = (px: number) => `${px}px ${LETTERING}`;
  const width = (text: string, px: number) => {
    ruler.font = fontOf(px);
    return ruler.measureText(text).width;
  };

  return {
    /** How wide `text` is at `px`, without its ink. */
    width,
    /** Shows `text` with its middle at (x, y) until the frame ends. */
    draw(text: string, x: number, y: number, px: number, fill: string, alpha = 1) {
      const label = (pool[used] ??= { canvas: host.appendChild(document.createElement('canvas')), shows: '' });
      used++;
      const { canvas } = label;
      const font = fontOf(px);
      // Painted again once the font is in: until then the browser letters it in another.
      const shows = [text, px, fill, document.fonts.check(font)].join('|');
      if (label.shows !== shows) {
        label.shows = shows;
        // Even sizes, so the middle is on a whole pixel.
        canvas.width = 2 * Math.ceil(width(text, px) / 2 + px * 0.25);
        canvas.height = 2 * Math.ceil(px * 0.85);
        canvas.dataset.label = text;
        const g = canvas.getContext('2d')!;
        g.font = font;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        g.lineWidth = px * 0.36;
        g.strokeStyle = INK;
        g.strokeText(text, canvas.width / 2, canvas.height / 2);
        g.fillStyle = fill;
        g.fillText(text, canvas.width / 2, canvas.height / 2);
      }
      canvas.hidden = false;
      canvas.style.opacity = String(alpha);
      canvas.style.transform = `translate(${Math.round(x) - canvas.width / 2}px, ${Math.round(y) - canvas.height / 2}px)`;
    },
    /** Ends the frame: labels not drawn in it are hidden. */
    end() {
      for (const { canvas } of pool.slice(used)) canvas.hidden = true;
      used = 0;
    },
  };
}
