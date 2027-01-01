/** The game's art, by file name without extension. */
const urls = import.meta.glob<string>('./art/*.png', { eager: true, query: '?url', import: 'default' });

let images: Map<string, HTMLImageElement> | undefined;

/** Starts every picture loading, the first time the scene asks for one. */
function load(): Map<string, HTMLImageElement> {
  const loading = new Map<string, HTMLImageElement>();
  for (const [path, url] of Object.entries(urls)) {
    const image = new Image();
    image.src = url;
    loading.set(path.slice('./art/'.length, path.lastIndexOf('.')), image);
  }
  return loading;
}

/** The sprite called `name`, once it has loaded. */
export function sprite(name: string): HTMLImageElement | undefined {
  const image = (images ??= load()).get(name);
  return image?.complete && image.naturalWidth > 0 ? image : undefined;
}
