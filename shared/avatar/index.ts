import { z } from 'zod';
import { animals, colors, extras, outfits } from './palette';

export { awayArt } from './away';
export { character, type Costume } from './character';
export { clips, actions, duration, frameAt, type Action } from './motion';
export { CELL, X, Y } from './pixel';
export { sockets, eventsBetween, type Socket, type Sockets } from './events';
export { animals, colors, extras, outfits };

const index = (options: readonly unknown[]) => z.number().int().min(0).max(options.length - 1);

/**
 * A player's persona: the character they built on their phone when they joined. Four indices into the lists in
 * `palette.ts`. The console draws it in the lobby and on the phone, and every game draws the same one for that player.
 */
export const Avatar = z.object({
  animal: index(animals),
  color: index(colors),
  outfit: index(outfits),
  accessory: index(extras),
});
export type Avatar = z.infer<typeof Avatar>;

/** The avatar's main colour as a hex string: the colour a game uses for everything else that belongs to its player. */
export const avatarColor = (avatar: Avatar): string => colors[avatar.color]![1];

/** A look for a player who did not choose one, different for each `n`. */
export const avatarFor = (n: number): Avatar => ({
  animal: n % animals.length,
  color: n % colors.length,
  outfit: (n + 1) % outfits.length,
  accessory: n % extras.length,
});
