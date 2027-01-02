import { z } from 'zod';
import { Avatar } from '@tapup/engine/avatar';
import { Player } from '@tapup/engine/player';

export { Avatar, Player };

export const MAX_PLAYERS = 8;
export const NAME_MAX = 12;
export const CODE_LENGTH = 4;
/** How long the console names a game on the TV before the game begins. */
export const LAUNCH_MS = 1200;
/** How long a launch waits for a screen that has not loaded the game, so one dead phone cannot hold the room. */
export const LOAD_CAP_MS = 5000;
/** No I or O, so a code read off a TV is never confused with 1 or 0. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export const RoomCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-HJ-NP-Z]{4}$/);

export const ClientMsg = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('tv.hello'),
    /** `levels` is set by a TV page that shows and draws levels; one loaded before games had them leaves it out. */
    d: z.object({ tvToken: z.string().max(64).optional(), levels: z.boolean().optional() }),
  }),
  z.object({
    t: z.literal('pad.hello'),
    d: z.object({
      code: z.string().max(16),
      name: z.string().max(64).optional(),
      /** The look chosen on the join screen; the room gives one to a phone that sends none. */
      avatar: Avatar.optional(),
      playerToken: z.string().max(64).optional(),
    }),
  }),
  /** A seated player changes their look; ignored while a game runs, so a persona never changes mid-game. */
  z.object({ t: z.literal('pad.look'), d: z.object({ avatar: Avatar }) }),
  /** Host only: start a game, stop the one running, or leave the results for the lobby. */
  z.object({
    t: z.literal('menu'),
    d: z.discriminatedUnion('action', [
      /** Moves the home screen's selection; the host's phone sends the game it landed on. */
      /** With `level`, it also picks that level of the game; without it the game keeps the level the room last picked for it. */
      z.object({ action: z.literal('focus'), gameId: z.string().max(32), level: z.string().max(32).optional() }),
      z.object({ action: z.literal('start'), gameId: z.string().max(32), level: z.string().max(32).optional() }),
      z.object({ action: z.literal('end') }),
      z.object({ action: z.literal('lobby') }),
    ]),
  }),
  /** Forwarded to the running game, which validates `d` with its own schema. */
  /** `n` numbers the input, so one that a phone sends again after a reconnect is counted once. */
  z.object({ t: z.literal('input'), d: z.unknown(), n: z.number().optional() }),
  /** This screen has the code of the game being launched, so the game need not wait for it. */
  z.object({ t: z.literal('loaded'), d: z.object({ gameId: z.string().max(32) }) }),
  z.object({ t: z.literal('ping'), d: z.object({ c: z.number() }) }),
]);
export type ClientMsg = z.infer<typeof ClientMsg>;

export const RoomPhase = z.enum(['lobby', 'picking', 'playing', 'results']);
export type RoomPhase = z.infer<typeof RoomPhase>;

export const RoomState = z.object({
  code: z.string(),
  phase: RoomPhase,
  players: z.array(Player),
  hostId: z.string().nullable(),
  /** False while the TV is away, so phones can say why nothing is happening. */
  tvConnected: z.boolean(),
  gameId: z.string().nullable(),
  /** Ids of the players who joined after the running game began, so they watch it and play the next one. */
  sittingOut: z.array(z.string()),
  /** The game selected on the home screen; null means the first one. */
  focus: z.string().nullable(),
  /** By game id: the level the host last picked for it. A game not in here is on its first, or has none. */
  levels: z.record(z.string(), z.string()),
  /** Scores by player id of the game that just ended; set in the `results` phase. */
  results: z.record(z.string(), z.number()).nullable(),
  /** The players in `results` whose seat is gone, as they were when they left, so the results can still name them. */
  leavers: z.array(Player),
  /** Ids of the players in `results` who left a game won by staying to the end: they place after those who stayed on the same score. */
  quit: z.array(z.string()),
  /** The team of each player in `results`, for a game played in teams: the results then place teams, not players. A room from before this leaves it out. */
  teams: z.record(z.string(), z.number()).nullable().optional(),
  maxPlayers: z.number(),
  /** The game the host started that the room has yet to begin, while it waits for screens to load a new build. A room from before this leaves it out. */
  starting: z.string().nullable().optional(),
});
export type RoomState = z.infer<typeof RoomState>;

export const ErrorCode = z.enum([
  'room_not_found',
  'room_full',
  'room_closed',
  'need_name',
  'bad_name',
  'bad_message',
  'cannot_start',
  'server_busy',
  /** A newer connection took this one's seat or room; the server closes this one. */
  'replaced',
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
  /** The running game's full view for this recipient, and the server's time `s` as it left. */
  z.object({ t: z.literal('view'), d: z.object({ v: z.unknown(), rev: z.number(), s: z.number().optional() }) }),
  z.object({ t: z.literal('fx'), d: z.object({ name: z.string(), d: z.unknown().optional() }) }),
  z.object({ t: z.literal('pong'), d: z.object({ c: z.number(), s: z.number() }) }),
  z.object({ t: z.literal('error'), d: z.object({ code: ErrorCode }) }),
]);
export type ServerMsg = z.infer<typeof ServerMsg>;

/** Splits text into whole characters; by code point on the few browsers without `Intl.Segmenter`. */
const characters: (text: string) => string[] =
  typeof Intl.Segmenter === 'function'
    ? ((graphemes) => (text: string) => Array.from(graphemes.segment(text), (g) => g.segment))(
        new Intl.Segmenter(undefined, { granularity: 'grapheme' }),
      )
    : (text) => Array.from(text);
/** UTF-16 budget of a name, the size `pad.hello` accepts, so one endless emoji chain cannot pass as a character. */
const NAME_MAX_UNITS = 64;
/** Code points that draw nothing: controls, direction marks, zero-width characters, fillers, separators. */
const INVISIBLE = /[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu;

/** Zero-width joiner and non-joiner: they shape the letters of joining scripts and build emoji, and draw nothing elsewhere. */
const JOINERS = /[\u200c\u200d]/;
const JOINABLE = String.raw`[\p{Extended_Pictographic}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Mongolian}\p{Script=Nko}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}]`;
/** A joiner that is not between two characters it can shape. */
const IDLE_JOINER = new RegExp(String.raw`(?<!${JOINABLE}[\p{M}\p{Emoji_Modifier}\ufe0f]*)[\u200c\u200d]|[\u200c\u200d](?!${JOINABLE})`, 'gu');

/** The emoji selector after a character that is drawn as an emoji without it: "☕" and "☕\ufe0f" look the same. */
const REDUNDANT_SELECTOR = /(?<=\p{Emoji_Presentation})\ufe0f/gu;

/** A character without the invisible code points riding on it; joiners stay, and an emoji keeps the selectors that draw it. */
function visible(character: string): string {
  if (/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(character)) return character;
  return character.replace(INVISIBLE, (mark) => (JOINERS.test(mark) ? mark : ''));
}

/** The leading whole characters (an emoji or a letter with its accents counts once) that fit in a name. */
function fit(characters: string[], max = NAME_MAX): string[] {
  let units = 0;
  const end = characters.findIndex((c, i) => i >= max || (units += c.length) > NAME_MAX_UNITS);
  return end === -1 ? characters : characters.slice(0, end);
}

/** Cuts what is typed in the name field at the name limit, never through a character. */
export function clipName(raw: string): string {
  return fit(characters(raw)).join('');
}

/** The name as it is shown: no invisible or direction-reversing characters, single spaces, 12 characters at most. */
export function cleanName(raw: string): string {
  const shown: string[] = [];
  for (const character of characters(raw.normalize('NFC'))) {
    if (/^\s+$/.test(character)) {
      if (shown.length > 0 && shown.at(-1) !== ' ') shown.push(' ');
    } else if (character.replace(INVISIBLE, '') !== '') {
      shown.push(visible(character).replace(/(\p{M}{3})\p{M}+/gu, '$1'));
    }
  }
  return fit(shown).join('').replace(IDLE_JOINER, '').replace(REDUNDANT_SELECTOR, '').trim();
}

/** Names that read the same: "Ana", "ana" and "ＡＮＡ" share a key. Takes names already through `cleanName`. */
export function nameKey(name: string): string {
  return name.normalize('NFKC').toLowerCase();
}

/** `name` followed by a number, shortened so the result still fits the name limit: "Ana 2". */
export function numberedName(name: string, n: number): string {
  const suffix = ` ${n}`;
  return fit(characters(name), NAME_MAX - suffix.length).join('').trimEnd() + suffix;
}
