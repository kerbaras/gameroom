/** The game's art, by file name without extension. See `CREDITS` for where each file came from. */
const urls = import.meta.glob<string>('./art/*.{png,webp}', { eager: true, query: '?url', import: 'default' });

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
