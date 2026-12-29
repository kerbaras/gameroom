const THUMBNAILS = import.meta.glob<string>('../../../packages/games/*/thumbnail.webp', { eager: true, import: 'default' });

/** The cover a game ships as `packages/games/<id>/thumbnail.webp`. */
export const thumbnailOf = (gameId: string): string | undefined => THUMBNAILS[`../../../packages/games/${gameId}/thumbnail.webp`];
