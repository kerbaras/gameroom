import type { GameDef, GameLevel } from './game-sdk';

/** One way to play a game: another map, or the same one with harder obstacles. `is` is whatever the game makes of it. */
export interface LevelDef<Is> extends GameLevel {
  is: Is;
}

/** A part of a game that is the same on every level, or made from the picked one. */
export type PerLevel<Is, T> = T | ((level: Is) => T);

export const forLevel = <Is, T>(part: PerLevel<Is, T>, level: Is): T => (typeof part === 'function' ? (part as (level: Is) => T)(level) : part);

/**
 * One game out of a game per level: it starts as the level it is given, the first one without it, and plays as that
 * one to the end. What the console reads of a game before it starts is the same on every level.
 */
export function leveled<Is, S extends object, In, TvV, PadV, D extends GameDef<S, In, TvV, PadV>>(
  gameId: string,
  levels: LevelDef<Is>[] | undefined,
  make: (level: Is) => D,
): D {
  if (!levels) return make(undefined as Is);
  if (!levels.length) throw new Error(`${gameId}: a game with levels needs one`);
  const defs = new Map<string, D>();
  for (const { id, is } of levels) {
    if (defs.has(id)) throw new Error(`${gameId}: two levels are named "${id}"`);
    defs.set(id, make(is));
  }
  type Leveled = S & { level: string };
  const first = levels[0]!.id;
  // A game saved before it had levels is on none: it was the first.
  const of = (s: S) => defs.get((s as Leveled).level) ?? defs.get(first)!;
  return {
    ...defs.get(first)!,
    levels: levels.map(({ id, name }) => ({ id, name })),
    init(ctx, players, level = first) {
      const id = defs.has(level) ? level : first;
      return Object.assign(defs.get(id)!.init(ctx, players), { level: id });
    },
    onInput: (s, ctx, playerId, input) => of(s).onInput(s, ctx, playerId, input),
    onTimer: (s, ctx, name) => of(s).onTimer?.(s, ctx, name),
    onConnection: (s, ctx, playerId, connected) => of(s).onConnection?.(s, ctx, playerId, connected),
    onLeave: (s, ctx, playerId) => of(s).onLeave?.(s, ctx, playerId),
    scores: (s, ctx) => of(s).scores?.(s, ctx) ?? {},
    tvView: (s) => of(s).tvView(s),
    padView: (s, playerId) => of(s).padView(s, playerId),
  };
}
