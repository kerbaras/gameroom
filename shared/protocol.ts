import { z } from 'zod';

export const MAX_PLAYERS = 8;
export const NAME_MAX = 12;
export const CODE_LENGTH = 4;
/** No I or O, so a code read off a TV is never confused with 1 or 0. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export const RoomCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-HJ-NP-Z]{4}$/);

export const ClientMsg = z.discriminatedUnion('t', [
  z.object({ t: z.literal('tv.hello'), d: z.object({ tvToken: z.string().max(64).optional() }) }),
  z.object({
    t: z.literal('pad.hello'),
    d: z.object({
      code: z.string().max(16),
      name: z.string().max(64).optional(),
      playerToken: z.string().max(64).optional(),
    }),
  }),
  z.object({ t: z.literal('ping'), d: z.object({ c: z.number() }) }),
]);
export type ClientMsg = z.infer<typeof ClientMsg>;

export const Player = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  glyph: z.string(),
  connected: z.boolean(),
});
export type Player = z.infer<typeof Player>;

export const RoomPhase = z.enum(['lobby', 'picking', 'playing', 'results']);
export type RoomPhase = z.infer<typeof RoomPhase>;

export const RoomState = z.object({
  code: z.string(),
  phase: RoomPhase,
  players: z.array(Player),
  hostId: z.string().nullable(),
  gameId: z.string().nullable(),
  maxPlayers: z.number(),
});
export type RoomState = z.infer<typeof RoomState>;

export const ErrorCode = z.enum([
  'room_not_found',
  'room_full',
  'room_closed',
  'need_name',
  'bad_name',
  'bad_message',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ServerMsg = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('welcome'),
    d: z.object({
      role: z.enum(['tv', 'pad']),
      code: z.string(),
      playerId: z.string().optional(),
      token: z.string(),
    }),
  }),
  z.object({ t: z.literal('room'), d: RoomState }),
  z.object({ t: z.literal('pong'), d: z.object({ c: z.number(), s: z.number() }) }),
  z.object({ t: z.literal('error'), d: z.object({ code: ErrorCode }) }),
]);
export type ServerMsg = z.infer<typeof ServerMsg>;

export function cleanName(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX)
    .trim();
}
