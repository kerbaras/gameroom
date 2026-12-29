/** Sprites dropped into `./art/` (see its README), keyed by file name without the extension. */
const files = import.meta.glob<string>('./art/*.png', { eager: true, query: '?url', import: 'default' });

const sprites = new Map(Object.entries(files).map(([path, url]) => [path.replace(/^.*\/|\.png$/g, ''), url]));

const characters = Array.from({ length: 8 }, (_, i) => sprites.get(`character-${i}`)).filter((url) => url !== undefined);

export const sprite = (name: string): string | undefined => sprites.get(name);

/** The contestant sprite for a seat, cycling when fewer sprites than seats were supplied. */
export const character = (seat: number): string | undefined => characters[seat % characters.length];

/** `url(...)` for a CSS custom property, or undefined so the stylesheet's stand-in applies. */
export const cssUrl = (url: string | undefined): string | undefined => (url ? `url("${url}")` : undefined);
