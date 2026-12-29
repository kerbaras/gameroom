const THUMBNAILS = import.meta.glob<string>('../games/*/thumbnail.webp', { eager: true, import: 'default' });

/** The cover a game ships as `games/<id>/thumbnail.webp`. */
export const thumbnailOf = (gameId: string): string | undefined => THUMBNAILS[`../games/${gameId}/thumbnail.webp`];
