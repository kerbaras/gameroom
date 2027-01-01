const ART = import.meta.glob<string>('./art/*.png', { eager: true, import: 'default' });
export type Sheet = 'terrain' | 'fixtures' | 'life' | `backdrop_${'morning' | 'sunset' | 'night' | 'winter'}`;

const loading = new Set<Sheet>();
const loaded = new Map<Sheet, HTMLImageElement>();

/** One of the kit's sheets once it has arrived: until then it is sent for, and whatever is painted from it is left out. */
export function sheet(name: Sheet): HTMLImageElement | undefined {
  if (!loading.has(name)) {
    loading.add(name);
    const image = new Image();
    image.onload = () => loaded.set(name, image);
    image.src = ART[`./art/${name}.png`]!;
  }
  return loaded.get(name);
}
