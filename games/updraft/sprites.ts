/** Optional sprites, by file name without extension. See `art/README.md` for the names the scene looks for. */
const urls = import.meta.glob<string>('./art/*.png', { eager: true, query: '?url', import: 'default' });

const images = new Map<string, HTMLImageElement>();
for (const [path, url] of Object.entries(urls)) {
  const image = new Image();
  image.src = url;
  images.set(path.slice('./art/'.length, -'.png'.length), image);
}

/** The sprite called `name`, once it has loaded; undefined means draw that part by hand. */
export function sprite(name: string): HTMLImageElement | undefined {
  const image = images.get(name);
  return image?.complete && image.naturalWidth > 0 ? image : undefined;
}
