import { z } from 'zod';
import { Avatar } from './avatar';

export const Player = z.object({
  id: z.string(),
  name: z.string(),
  /** The player's persona, the same in the console and in every game. */
  avatar: Avatar,
  /** The avatar's main colour as hex; no two players in a room share one. */
  color: z.string(),
  glyph: z.string(),
  connected: z.boolean(),
});
export type Player = z.infer<typeof Player>;
