/** The contestant sprites in `./art/`, one per seat in join order (see CREDITS.md). */
const files = import.meta.glob<string>('./art/character-*.png', { eager: true, query: '?url', import: 'default' });

export const CHARACTERS: readonly string[] = Object.keys(files)
  .sort()
  .map((path) => files[path]!);
