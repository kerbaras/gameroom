import type { ControlInput, Controls } from './controls';
import type { PhoneView } from './game';
import type { FC } from 'react';
import type { z } from 'zod';
import type { Player } from './player';

export type { Player };

/** Everything a game may ask of the outside world. Time and randomness only come from here. */
export interface Ctx {
  /** Server epoch ms. */
  now(): number;
  /** Seeded, in [0, 1). */
  rng(): number;
  /** Starts (or restarts) a named timer; returns its deadline in server epoch ms. */
  setTimer(name: string, ms: number): number;
  clearTimer(name: string): void;
  /** False while a player's phone is away, and once their seat is lost. */
  connected(playerId: string): boolean;
  /** One-shot event (sound, buzz) to the TV, everyone, or one player id. */
  fx(to: 'tv' | 'all' | string, name: string, d?: unknown): void;
  /** Ends the game; the framework shows the results. */
  end(scores: Record<string, number>): void;
}

/** What the console shows of a level: the host picks one on the TV before the game starts. */
export interface GameLevel {
  id: string;
  name: string;
}

/** The server half of a game: pure logic over a state `S` it may mutate in place. */
export interface GameDef<S = unknown, In = unknown, TvV = unknown, PadV = unknown> {
  id: string;
  name: string;
  blurb: string;
  minPlayers: number;
  maxPlayers: number;
  /** Validated before `onInput` is called. */
  input: z.ZodType<In>;
  /** The phone draws itself from these. */
  controls?: Controls;
  /** Its phone also shows a picture that the game's own `Scene` or `Option` draws. */
  scene?: boolean;
  /** Its phone also works out its own next screen, with `ahead` in the game's `GameUi`. */
  ahead?: boolean;
  /** For a game that can be played more than one way, the first being the one a room gets without picking. */
  levels?: GameLevel[];
  /** `level` is the id of the one the host picked, for a game with `levels`. */
  init(ctx: Ctx, players: Player[], level?: string): S;
  onInput(s: S, ctx: Ctx, playerId: string, input: In): void;
  onTimer?(s: S, ctx: Ctx, name: string): void;
  /**
   * A player's phone dropped (`connected` false) or came back. They keep their seat and stay in the game: let go of
   * anything they were holding and stop waiting on them. A page that takes over from one still connected counts as
   * coming back, so `connected` can be true twice in a row.
   */
  onConnection?(s: S, ctx: Ctx, playerId: string, connected: boolean): void;
  /** A player's seat was lost after the grace period. */
  onLeave?(s: S, ctx: Ctx, playerId: string): void;
  /** What each player in the game would have in the results if they left now. With it, a player who leaves is ranked in the results with that score. */
  scores?(s: S, ctx: Ctx): Record<string, number>;
  /** Staying to the end is what the game is won by: on the same score, a player who left places after those who stayed. */
  outlast?: boolean;
  /** The team of each player in the game, for one played in teams: the results then place teams, not players, and a game of one team names no winner. */
  teams?(s: S): Record<string, number>;
  /** Sharing first place is a draw: the results then say so, where another game's would tell each of them they won. */
  draws?: boolean;
  /** Public: shown on the TV. Never put secrets here. */
  tvView(s: S): TvV;
  /** Private to one player. */
  padView(s: S, playerId: string): PadV;
}

/** What the console shows of a game before it is loaded: its place in the menu and, for an engine game, its phone. */
export type GameCard = Pick<GameDef, 'id' | 'name' | 'blurb' | 'minPlayers' | 'maxPlayers' | 'controls' | 'scene' | 'ahead' | 'levels' | 'draws'>;

/** Keeps a game's types intact while storing it in the registry. */
export function defineGame<S, In, TvV, PadV>(def: GameDef<S, In, TvV, PadV>): GameDef<S, In, TvV, PadV> {
  return def;
}

export interface SceneProps<Scene = any> {
  scene: Scene;
  now: () => number;
  /** `at` is the server's clock, as sent with the tap; no two are the same. */
  press?: { control: string; at: number };
}

/** The client half of a game: its TV screen, and the pictures on its phones. `now()` is the server clock, for countdowns. */
export interface GameUi<TvV = unknown> {
  Tv: FC<{ view: TvV; players: Player[]; now: () => number }>;
  /**
   * Draws what the `scene` view of an engine game gives this phone, between the words and the touch areas. It takes no
   * touches, but `press` is the last tap made on this phone, for a picture that answers it before the server can.
   */
  Scene?: FC<SceneProps>;
  /** Draws one option of a `pick` with `pictures`. */
  Option?: FC<{ id: string }>;
  /**
   * The phone's view after an input the server has yet to answer, for a dial its player reads on the phone: it turns
   * at once, however slow the link. It works from the view's own `ahead`.
   */
  ahead?(view: PhoneView, control: string, value: ControlInput['value']): PhoneView;
}
