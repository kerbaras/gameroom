import { expect, test } from 'vitest';
import { avatarColor, avatarFor } from '@tapup/engine/avatar';
import type { Player } from '@tapup/engine/game-sdk';
import { GameRuntime, type SavedGame } from '@tapup/engine/runtime';
import { GAMES } from './index';

/** A game on a clock of its own that can be stopped, stored and run again, as a server restart does to it. */
function run(gameId: string, from: Player[] | SavedGame, startAt: number) {
  let now = startAt;
  let nextId = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const views = new Map<string, unknown>();
  let scores: Record<string, number> | null = null;
  const runtime = new GameRuntime(
    GAMES.find((g) => g.id === gameId)!,
    from,
    {
      now: () => now,
      setTimeout: (fn, ms) => {
        timers.set(++nextId, { at: now + ms, fn });
        return nextId;
      },
      clearTimeout: (handle) => void timers.delete(handle as number),
      sendTv: (view) => void views.set('tv', view),
      sendPad: (id, view) => void views.set(id, view),
      fx: () => {},
      ended: (s) => void (scores = s),
    },
    7n,
  );
  return {
    runtime,
    advance(ms: number) {
      const until = now + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = until;
    },
    /** What every screen is sent when it asks now, and the scores once the game is over. */
    screens(ids: string[]) {
      views.clear();
      runtime.resendTv();
      for (const id of ids) runtime.resendPad(id);
      return { views: Object.fromEntries(views), scores };
    },
  };
}

const roster = (n: number): Player[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    name: `P${i + 1}`,
    avatar: avatarFor(i),
    color: avatarColor(avatarFor(i)),
    glyph: '●',
    connected: true,
  }));

test.each(GAMES.map((g) => [g.id, g] as const))('%s goes on after a restart as if there had been none', (id, def) => {
  const players = roster(Math.min(def.maxPlayers, Math.max(def.minPlayers, 4)));
  const ids = players.map((p) => p.id);
  // Stopped at several points, so a restart is tried in more than the game's first phase.
  for (const stopAt of [0, 2_500, 20_000, 75_000]) {
    const whole = run(id, players, 1_000_000);
    whole.advance(stopAt + 60_000);

    const cut = run(id, players, 1_000_000);
    cut.advance(stopAt);
    const saved = cut.runtime.save();
    if (!saved) continue; // Over before the restart: nothing to go on with.
    // Storage keeps a structured clone.
    const resumed = run(id, structuredClone(saved), 1_000_000 + stopAt);
    resumed.advance(60_000);

    expect(resumed.screens(ids), `stopped at ${stopAt} ms`).toEqual(whole.screens(ids));

    // A real restart takes a few seconds: the game runs late by them, and still runs.
    const late = run(id, structuredClone(saved), 1_000_000 + stopAt + 3_000);
    expect(() => late.advance(60_000), `stopped at ${stopAt} ms`).not.toThrow();
  }
});
