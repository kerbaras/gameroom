/** The game's art, by file name without extension. See `CREDITS` for where each file came from. */
const urls = import.meta.glob<string>('./art/*.{png,jpg}', { eager: true, query: '?url', import: 'default' });

const images = new Map<string, HTMLImageElement>();
for (const [path, url] of Object.entries(urls)) {
  const image = new Image();
  image.src = url;
  images.set(path.slice('./art/'.length, path.lastIndexOf('.')), image);
}

/** The sprite called `name`, once it has loaded. */
export function sprite(name: string): HTMLImageElement | undefined {
  const image = images.get(name);
  return image?.complete && image.naturalWidth > 0 ? image : undefined;
}

const dyed = new Map<string, HTMLCanvasElement>();

/** The sprite called `name` with its red parts (a bird's scarf) dyed `colour`, a `#rrggbb` player colour. */
export function dyedSprite(name: string, colour: string): HTMLCanvasElement | undefined {
  const key = `${name} ${colour}`;
  const done = dyed.get(key);
  if (done) return done;
  const image = sprite(name);
  if (!image) return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const g = canvas.getContext('2d')!;
  g.drawImage(image, 0, 0);
  const dye = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  const pixels = g.getImageData(0, 0, canvas.width, canvas.height);
  const d = pixels.data;
  for (let i = 0; i < d.length; i += 4) {
    const red = d[i]!;
    // Red enough to be scarf, not beak or outline; its brightness carries the shading over.
    if (red < 90 || d[i + 1]! > red * 0.45 || d[i + 2]! > red * 0.45) continue;
    for (let c = 0; c < 3; c++) d[i + c] = (dye[c]! * red) / 255;
  }
  g.putImageData(pixels, 0, 0);
  dyed.set(key, canvas);
  return canvas;
}
