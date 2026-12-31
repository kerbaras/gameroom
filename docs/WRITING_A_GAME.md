# Writing a TapUp game

A game is two halves that share nothing but JSON views:

- **Logic** (`packages/games/<id>/logic.ts`): pure TypeScript run by the server. It owns the state, and says which controls the game listens to.
- **The TV screen** (`packages/games/<id>/ui.tsx`): a React component that draws the view it is given.

The engine draws the phone from the controls. Count Up (`packages/games/count-up/`) is a small one to start from: everyone taps for 15 seconds, most taps wins.

What a game may draw, and what belongs to the console, is in [CONSOLE_AND_GAMES.md](CONSOLE_AND_GAMES.md).

## Files a game touches

```
packages/games/<id>/logic.ts        the rules, built with `game(…)`
packages/games/<id>/logic.test.ts   headless tests
packages/games/<id>/ui.tsx          the TV screen
packages/games/<id>/<id>.css        its styles (optional)
packages/games/<id>/thumbnail.webp  its picture on the home screen
packages/games/index.ts             one line: add the game to GAMES
apps/web/src/games.ts               one line: how to load the screens, in LOADERS
```

Nothing else. If a game needs the framework to change, raise that separately instead of patching it in the game.

## The logic

Every game is built with `packages/engine`. One that runs on a clock in a shared space says what its world is and which controls it listens to:

```ts
export const updraft = game({ id: 'updraft', name: 'Updraft', blurb: '…', players: [2, 8] })
  .world({
    map: (rng) => buildCourse(rng),              // this round's map: generated, or fixed
    spawn: (index, count) => ({ y: 0.5, … }),    // a player's body
    physics: { stepMs: 20, step({ map, bodies }, t) { … } },
  })
  .round({ readyMs: 4_000, playMs: 46_000, outroMs: 2_500, score: (body) => body.score })
  .control('climb', hold('Hold to climb', 'Let go to sink'), (body, held) => { body.hold = held; })
  .build({ tv: ({ map, bodies }, clock) => ({ … }), phone: (body) => ({ big: String(body.score) }) });
```

- **Controls** are `hold(label, heldLabel)`, `tap(label)`, `swipe(label, ways)`, `mash(label)`, `shake(label, …)`, `blow(label, …)`, `steer(axis, label, touchLabel)` and `walk(axis, label)`, one or two per game. The phone draws one touch area for each, except that a `swipe` and a `tap` share one, as in Thin Ice, so a phone can have both and a second `tap` beside them, as in Liar's Dice. Give that shared `tap` `{ careful: true }` when it cannot be taken back, so a swipe that falls short does nothing.
- **`mash`, `shake` and `blow` count effort.** The handler gets how much is new. The engine sends it in batches, ignores what comes before the start, takes what a slow link delivers in the outro, and drops anything past `perSecond`. Tap Derby, Fizz Shake and Puff Pop are the references.
- **`fling(label, flick)` throws something once.** Hold a thumb down, swing the phone and let go, or flick up: the handler gets `power`, 0 to 1, and `aim`, -1 (left) to 1 (right). `flick` names the control for a screen reader on a phone that cannot feel a swing, which shows only the arrow. Boardwalk Bowl is the reference.
- **`steer` gives -1 to 1**, by leaning the phone (`'x'` for left and right, `'y'` like a stick) or by holding one half of it. The phone repeats it twice a second, so a game can centre one it has not heard from: keep `ctx.t` with it. Jetski Dash and Paper Planes are the references. `walk` is the same by thumb only, for -1, 0 and 1, as in Peak Pals.
- **`map` and `physics` are optional**, for a game where only the players' controls change anything. `map(rng, players, round, before)` can size itself to the room and go on from the world of the last round, `spawn` gets the player as its fifth argument, and `step(world, t, rng)` can draw random numbers.
- **A race can end early:** `ctx.finishIn(ms)` in a handler moves the end of play, a round's `over(world)` ends it at once, and a phone view with `done: true` switches off one player's controls. `buzz: true` is something to feel as well as read, like a stall: say it in `note` too, since iPhones cannot buzz. A world's `leave` decides what happens to the body of a player who left; without it the body is removed. Its `away` is for a phone that lost its connection: it stops what goes on without a hold, like the walk a swipe starts in Sardines, or hands on what the others wait for, like the potato in Hot Potato Quiz; `back` is for its return.
- **A slow link is forgiven by date:** `ctx.madeAt` is when the phone made the input, on the same clock as `ctx.t` and at most `LATE_MS` (600 ms) before it. Judge a release or a press by it when a moment decides, as Go Go Freeze does at red. A game that loses nothing by waiting longer sets `lateMs` in `.round(…)`, as Tug of War does.
- **Levels:** `game(info).levels([{ id, name, is }, …])` before `.world(…)` or `.table(…)` gives the game levels: another map, or the same one with harder obstacles. `is` is the game's own settings, and `.world`, `.round`, `.table` and `.phases` may each be a function of it. The host picks one on the TV by swiping up or down, every level is open from the start, and the first is what a room gets without picking, so it is the game as it plays today. Controls are declared once and are the same on every level. In a test, `playGame(def, players, script, { level: 'id' })`. Updraft is the reference.
- **Several rounds:** `count` in `.round(…)` plays that many, each with a new map and new bodies, and adds up the scores. `tv` gets the totals as its third argument. A hold can charge: `hold(label, heldLabel, { fullMs, mostMs })` fills a bar on the phone, and empties it after `mostMs`, when the game must let go by itself. Bumper Buddies is the reference for both. `spawn` gets the player's last body as its fourth argument, for what they keep, like a team, and `decided` skips the rounds that cannot change who wins; Tug of War uses both.
- **Seats:** when players have different jobs, declare every control and then `.seats({ wheel: ['steer'], pedals: ['brake', 'gas'] })`, one or two controls for each seat, and return the player's `seat` from `phone`. The phone draws only that seat's controls. A player who changes seats lets go of what they held, and an input that was still on its way counts in the seat it was made in. License to Crash and Star Crew are the references.
- **A dial the player reads on the phone** has to turn at once, however slow the link. In a game with a table, return what the next step depends on as `ahead` from `phone`, set `ahead: true` in `.build(…)`, and give the game's `GameUi` an `ahead(view, control, value)` that returns the view after that input. Use the same function there and in the control's handler, so both agree. The engine applies it to what the phone has sent until the server has dealt with it. Liar's Dice is the reference.
- **A picture for one phone:** return data from `scene(body, world, clock)` in `.build(…)`, or `scene(table, playerId, clock)` in a turn-based game, and draw it with `Scene` in the game's `GameUi`. The phone shows it under the words, with the touch areas over it, and a player for whom `scene` returns nothing keeps the plain phone. Nothing in it reaches another phone or the TV. The Heist lookout's map and the Sardines hider's vault are the references. `press` is the last tap made on the phone, for a picture that has to answer before the server can: Conductor plays the note and shows the grade from it.
- **A beat:** return `beatMs` from `phone` and the phone counts the beats in, closes a ring on the cue with each one and ticks in the hand. Judge the tap by `ctx.madeAt`. Tug of War is the reference.
- **The engine takes care of** the countdown, stepping the physics by the server clock, input that arrives out of order, letting go for a phone that dropped or reloaded, players who leave, and ending the round.
- **The game keeps** its map, physics, scoring and TV screen. When the TV runs the same step between views, the step must only use `world` and `t`: the TV cannot draw the same random numbers.
- `build` returns the `GameDef` that the server runs and the tests play. Updraft (`packages/games/updraft/`) is the reference.

### Turns, answers and votes

A game that is not played in one moving world has a table and phases instead: `game(info).table(…).phases(…).control(…).build(…)`. Hot Seat Polls (`packages/games/hot-seat-polls/`) is the reference.

- **`table`** has `deal(players, rng)` for everything the game keeps, `score(table, playerId)`, and `leave(table, playerId, phase)` to take out a player who left. The game ends with fewer than two players left, or fewer than `fewest`.
- **`phases`** names each step and opens on the first. `ms` is the longest it lasts, a number or a function of the table, `start` and `end` change the table, and `next(table)` names the phase after it or `'results'`.
- **`acts(table, players)`** returns who still has something to do. Only their controls work, and the phase ends once nobody is left: everyone who has not voted, or the one player whose turn it is. Leave it out for a phase to watch on the TV.
- **`pick(label)`** chooses one of the `options` that `phone` returns: swipe sideways to go round them, up to choose. The engine takes no answer it did not offer to that player. Return what they chose as `chosen`, so a phone that reloads still shows it.
- **Dice:** return `hand` for the dice only that player sees, with `lit` on those to pick out, and `die` to draw a face after `big`. The TV draws the same dice with `Die` from `@tapup/engine/client/die`. Liar's Dice is the reference.
- **A secret to look at:** `peek` shows the `secret` that `phone` returns while a finger is down, also to a player with nothing to do. Spy Among Us is the reference.
- **Something to type:** `write(label, { max })` is a line of text and a Send button. With `share` the handler also hears of the text as it is typed, with `done` false, so the TV can show it. Give a phase the control even when a player only waits in it, so their keyboard stays up. To turn a text down, say why in `note` and return it as `back` for its player to change. Word Bomb is the reference.
- **Pictures to choose from:** `pick(label, { pictures: true })` draws each option with the `Option` of the game's `GameUi`, over its label. Options given to a player with nothing to do can be looked through and not chosen. Daydream is the reference.
- **Something to draw:** `draw(label)` is a sheet of paper with pens and an undo. Keep the strokes on the table with `applyInk`, return them as `drawing` for the player who draws, and put `Drawing` from `@tapup/engine/client/drawing` on the TV. Sketch and Guess is the reference.
- **Something that happens halfway:** give the phase `cues`, each with the ms after its start and what to `run`. The phase goes on.
- **Different controls for different players:** return `use` from `phone` to name the ones this player has of the phase's controls.
- **Something to aim:** with `aim` a drag from anywhere sets an `angle` and a `power`, and letting go fires. The handler also gets the aim as it moves, with `fire` false, so the TV can show it. Return `aim` from `phone` to say where the arrow keys go on from. Burrow Blast is the reference.
- **A moment to react to:** return a `signal` from `phone` and every phone turns from red to green by itself at its `at`, so a slow link makes nobody see it late. A control's `ctx.madeAt` is when the phone made the input, less any delay of that phone in turning green; `lateMs` on the phase says how old it may be. Reaction Duel is the reference.
- **Secrets:** `tv(table, clock)` is public and `phone(table, playerId, clock)` goes to one player. Never return the whole table from either.
- **Eyes on the phone:** return a `timer` from `phone` to draw a bar that runs out, for a player who draws. Everywhere else the TV shows the time.
- **The engine takes care of** the timers, answers that arrive after their phase or twice, and ending the game when too few players are left.

### Rules for both kinds

- **No I/O, no `Date.now()`, no `Math.random()`.** The time and the random numbers are the ones your functions are given. That is what makes the headless tests deterministic.
- **Change the world or the table in place.** After each input and timer the engine sends the views that changed, in full. There are no diffs to write, and a phone that reconnects gets its view again.
- **Everything the game knows is in the world or the table, as plain data.** The server stores it while the game runs and goes on from it after a restart (every deploy is one): objects, arrays, `Set` and `Map` survive, a function or a value kept in a module variable does not. `packages/games/restart.test.ts` checks every game.
- **Secrets stay out of `tv`.** Dice, the true answer, who the liar is: only in the state and in what `phone` or `scene` returns for the player who may see them.
- **Survive a player leaving.** A phone that is away keeps its seat for 60 s, and the console marks its avatar on the TV. After that `leave` runs: skip their turn, and never wait on them. The results still rank them with the score they had.
- Keep views small (a few KB). They are sent whole.

Players who join while a game runs are seated in the room but are not in the game; they see a waiting message and join the next one.

## The screens: `GameUi`

```ts
export const countUpUi: GameUi<TvView> = {
  Tv({ view, players, now }) { ... },
};
```

- `view` is the latest value of `tv`. Treat it as the truth.
- `now()` is the **server** clock, corrected for this device. Compare it with deadlines from the view; call `useTicker()` from `@tapup/engine/client/clock` to re-render while counting down.
- `Scene`, `Option` and `ahead` add a picture, or a dial that turns at once, to the phone. They are described above.
- TV text is sized in `vw` and never smaller than 2.2vw. Show each player as their avatar (`<AvatarSprite avatar={player.avatar} />`, see [CONSOLE_AND_GAMES.md](CONSOLE_AND_GAMES.md#avatars)) and use their color, `player.color`, for whatever else is theirs.
- The TV screen and the phone each have rules of their own: see the next two sections.

## The console and your game

TapUp is a console: it runs many games, and they share its look and its cast. Each player builds a character on their phone when they join, and every game shows them as that character.

**What the console owns.** The TV home screen, the lobby, the results screen, connection notices and everything on the phone around your controls. It alone starts a game (the host swipes to it on the home screen and taps) and ends one (your logic is over, or the host holds End game). A game never navigates, never draws a "back" control and never reads or writes the room.

**What your game owns on the TV.** The whole screen. While your game runs, the console draws nothing: your `Tv` component is the only child of `<main class="stage" data-game="<id>">`, which fills the viewport. Fill it however you like (`position: fixed; inset: 0` on your root is fine), with your own palette, fonts, backgrounds and motion.

**What your game owns on the phone.** Its controls, a few words when it cannot be played without them, and the picture its `Scene` draws. The engine draws all the rest.

**Keeping styles apart.** Put your CSS in `packages/games/<id>/<id>.css` and import it from `ui.tsx`. Pick a short prefix that no other game uses (`td` for Tap Derby) and start every selector with a class of that prefix: `.td`, `.td__lane`, `.td__lane .td__count`. Do not style `html`, `body`, `main`, `:root`, bare elements or console classes, and define your own custom properties on your root class, not on `:root`. `packages/games/styles.test.ts` fails the build when a game's rule does not start at one of its own classes or two games share a prefix.

**Game art.** A game's TV screen is drawn with real, colourful pixel art in the console's Sunset Club style (sprites, tiles, backgrounds), not flat panels and text, and its players are the framework's avatars, never characters of the game's own. List every pack or file you ship, with its author, licence and source link, in `packages/games/<id>/CREDITS`. Look in the supplied kit first: `npm run assets` builds every sheet of it into `dist/kit` (see [assets/kit](../assets/kit/README.md)).

**Thumbnail.** The home screen shows `packages/games/<id>/thumbnail.webp` on the game's tile, about a fifth of the TV wide: 640 x 360, under 40 KB, cropped from a TV screenshot of the game being played. Crop to a few big things that say what the game is, and replace it when the game's art changes.

**Assets.** Keep images, fonts and sounds inside `packages/games/<id>/` and nowhere else. Import them from `ui.tsx` (`import horse from './art/horse.png'`, then `<img src={horse} />`) or point at them from your CSS (`url('./art/track.png')`). The build copies each one to `/assets/<name>-<fingerprint>.<ext>` and the server sends it with a one-year cache, so a changed file gets a new address and nothing stale is shown. Do not put files in `apps/web/src/public` or build URLs by hand: only imported files are served. Keep each file small (aim under 200 KB, sprite sheets over many single images), since phones and TVs fetch everything at page load. Name `@font-face` families and `@keyframes` with your prefix too, since those names are global.

## The phone: gestures first

A phone in someone's hand on a couch is looked at rarely: the TV shows the game. Controls are gestures on one big surface, or on two. The engine shows a picture of the gesture and hides the words of a control wherever the picture is enough.

- **Give every control a label that says what the gesture does.** Screen readers read it. Arrow keys act as swipes, and Enter or Space as a tap.
- **Leave scores, results and countdowns to the TV.** The exception is a player who draws, who has to look at the phone.
- **Shake, blow and tilt are never the only way to play.** The console asks for motion access once, on the Join tap. When the player refuses, or the phone has no sensor, the engine takes the control by touch instead. Volume buttons cannot be read by a phone browser.
- **A new kind of control goes in the engine**, in `packages/engine/controls.ts` and `Controller.tsx`, on top of the gesture kit in `packages/engine/client/gestures.tsx`. Raise it separately.

## Tests

`playGame` from `@tapup/engine/testing` runs the logic with a fake clock and no server:

```ts
const game = playGame(countUp, ['Ann', 'Bob'], (g) => {
  g.advance(3_000);                                  // fire timers up to here
  g.input(0, { control: 'tap', value: 3, at: 0 });   // input as player 0
  expect(g.tv().taps).toEqual({ p1: 3, p2: 0 });
  g.advance(16_000);
});
expect(game.scores).toEqual({ p1: 3, p2: 0 });
```

Also on `g`: `rawInput` (input that may fail the schema), `leave(i)`, `pad(i)` for what a phone is sent, `now()`, `players`, and `left` for the scores of those who left. Pass `{ seed }` as the fourth argument to fix the random numbers.

Before handing a game over: `npm run typecheck`, `npm test` and `npm run build` pass, and you have played it once with two phone-sized windows (`npm run build && PORT=3000 npm start`, TV at `/`, phones at `/j/CODE`).
