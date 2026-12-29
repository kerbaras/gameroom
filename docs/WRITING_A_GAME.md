# Writing a GameRoom game

A game is two halves that share nothing but JSON views:

- **Logic** (`games/<id>/logic.ts`): pure TypeScript run by the server. It owns the state.
- **Screens** (`games/<id>/ui.tsx`): two React components, one for the TV and one for each phone. They only render the view they are given and send input.

Count Up (`games/count-up/`) is the reference: everyone taps for 15 seconds, most taps wins.

What a game may draw, and what belongs to the console, is in [CONSOLE_AND_GAMES.md](CONSOLE_AND_GAMES.md).

## Files a game touches

```
games/<id>/logic.ts        the GameDef
games/<id>/logic.test.ts   headless tests
games/<id>/ui.tsx          Tv and Pad components
games/<id>/<id>.css        its styles (optional)
games/index.ts             one line: add the GameDef to GAMES
client/games.ts            one line: add the screens to GAME_UI
```

Nothing else. If a game needs the framework to change, raise that separately instead of patching it in the game.

## The logic: `GameDef`

The contract is in `shared/game-sdk.ts`. Wrap the object in `defineGame` so the types of your state, input and views are inferred:

```ts
export const countUp = defineGame({
  id: 'count-up', name: 'Count Up', blurb: 'Tap as fast as you can. Most taps wins.',
  minPlayers: 2, maxPlayers: 8,
  input: z.object({ taps: z.number().int().min(1).max(12) }),

  init(ctx, players): State {            // build the starting state
    const startsAt = ctx.now() + 3_000;
    return { startsAt, endsAt: ctx.setTimer('end', 18_000), taps: Object.fromEntries(players.map((p) => [p.id, 0])) };
  },
  onInput(s, ctx, playerId, input) {     // input already passed the schema
    if (ctx.now() >= s.startsAt) s.taps[playerId]! += input.taps;
  },
  onTimer(s, ctx, name) { if (name === 'end') ctx.end(s.taps); },
  onLeave(s, _ctx, playerId) { delete s.taps[playerId]; },

  tvView: (s) => ({ startsAt: s.startsAt, endsAt: s.endsAt, taps: s.taps }),
  padView: (s, playerId) => ({ startsAt: s.startsAt, endsAt: s.endsAt, taps: s.taps[playerId] ?? 0 }),
});
```

Rules:

- **No I/O, no `Date.now()`, no `Math.random()`.** Time and randomness come from `ctx` (`now`, `rng`, `setTimer`, `clearTimer`). That is what makes the headless tests deterministic.
- **Mutate the state in place** in `onInput`, `onTimer` and `onLeave`. After each of them the runtime calls `tvView` and every `padView` and sends only the views that changed, in full. There are no diffs to write and a reconnecting phone gets its view again for free.
- **Secrets stay out of `tvView`.** Dice, the true answer, who the liar is: only in the state and in the owning player's `padView`.
- **Deadlines are server epoch ms.** `ctx.setTimer(name, ms)` returns the deadline; put it in the views and let the screens count down.
- **Survive a player leaving.** `onLeave` runs when a seat is lost for good (60 s after the phone drops). Skip their turn or submit for them; never wait on them.
- **End with `ctx.end(scores)`**, scores by player id. The framework shows the results and the host returns the room to the lobby. Timers are cleared for you.
- `ctx.fx(to, name, d)` sends a one-shot event to `'tv'`, `'all'` or one player id. The server delivers it; the screens do not consume `fx` yet.
- Keep views small (a few KB). They are sent whole.

Players who join while a game runs are seated in the room but are not in the game; they see a waiting message and join the next one.

## The screens: `GameUi`

```ts
export const countUpUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) { ... },
  Pad({ view, me, send, now }) { ... },
};
```

- `view` is the latest value of `tvView` / `padView`. Treat it as the truth; keep local state only for what has not reached the server yet (Count Up keeps unsent taps).
- `now()` is the **server** clock, corrected for this device. Compare it with deadlines from the view; call `useTicker()` from `client/clock` to re-render while counting down.
- `send(input)` goes to `onInput`. Anything that fails the `input` schema is dropped, so send exactly that shape. On a slow link, batch (Count Up sends taps every 150 ms).
- TV text is sized in `vw` and never smaller than 2.2vw. Phone controls are at least 56 px tall. Use the player's color through the `--player` CSS variable.

## Tests

`playGame` from `shared/testing` runs the logic with a fake clock and no server:

```ts
const game = playGame(countUp, ['Ann', 'Bob'], (g) => {
  g.advance(3_000);              // fire timers up to here
  g.input(0, { taps: 3 });       // input as player 0
  expect(g.tv().taps).toEqual({ p1: 3, p2: 0 });
  expect(g.pad(0).taps).toBe(3);
  g.advance(15_000);
});
expect(game.scores).toEqual({ p1: 3, p2: 0 });
```

Also on `g`: `rawInput` (input that may fail the schema), `leave(i)`, `fx`, `now()`, `players`. Pass `{ seed }` as the fourth argument to fix `ctx.rng()`.

Before handing a game over: `npm run typecheck`, `npm test` and `npm run build` pass, and you have played it once with two phone-sized windows (`npm run build && PORT=3000 npm start`, TV at `/`, phones at `/j/CODE`).
