# TapUp

Party games for the couch: the TV browser shows a room, phones scan its QR code and become the controllers.

This is the walking skeleton: room creation, QR join and the lobby. Games arrive through the game SDK in later work.

## Run it

```sh
npm install
npm run build && npm start     # http://localhost:3000  (TV)   /j  (phone)
```

`npm run dev` runs the server with reload plus Vite on http://localhost:5173.

| Script | What it does |
|---|---|
| `npm run build` | Client bundle to `dist/client`, server bundle to `dist/server` |
| `npm start` | Production server (one process, one port) |
| `npm run typecheck` | `tsc --noEmit` over everything |
| `npm test` | Vitest unit tests (room logic) |
| `npm run dev:worker` | The Cloudflare Worker, run locally by `wrangler dev` on http://localhost:8787 |
| `npm run e2e:worker` | The same Playwright suite against the local Worker |
| `npm run e2e` | Playwright: 1 TV + phones against the production build (`npx playwright install chromium` once) |

Config: `PORT` (default 3000), `ROOM_TTL_MIN` (idle room lifetime, default 180), `LOG_LEVEL`.

## Cloudflare Workers

`apps/api/worker/` runs the same room server on Cloudflare, so a room lives near the people playing in it instead of on one machine. `apps/api/wrangler.jsonc` configures it for `tapup.tv` and `www.tapup.tv`.

- `apps/api/worker/index.ts` is the Worker. Cloudflare serves the built client (`dist/client`) itself, without running the Worker; the Worker answers `/ws`, `/healthz` and the client-side routes (`/j/<CODE>`).
- `apps/api/worker/room.ts` is a Durable Object, one per room, named by the room code. It is created in the Cloudflare location nearest the TV that opens the room and stays there; every phone connects through its own nearest location. It wraps the same `Hub` and `RoomStore` the Node server uses, so rooms, seats and games behave the same.
- The client names its room on the socket (`/ws?room=CODE`), which is how the Worker finds the object. A TV with no room yet sends none and is given a free code.
- The lobby is saved to the object's storage whenever it changes, and an alarm replaces the 5 s sweep, so a room nobody is touching is dropped from memory with its sockets left open (hibernation) and comes back as it was. A running game stays in memory, so the room stays awake while it plays, and is saved to the same storage once a second while it changes: when Cloudflare restarts the object mid-game (a deploy does) the game goes on from there once the TV and the phones have reconnected, a few seconds later. What a restart can cost is the last second of play. A game that was still being named on the TV, or whose new version cannot show what the old one saved, ends instead: the room is back in the lobby with its seats, and the host starts again. A game's state is stored as a structured clone, so it may hold a `Set` or a `Map` but no function.
- WebSocket only: there is no SSE fallback on the Worker.

Deploying: `.github/workflows/worker.yml` checks, builds and runs `wrangler deploy` on every push to `main`, once the repository has the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; without them it stops after the build. The token is Cloudflare's **Edit Cloudflare Workers** template, limited to the one account and the `tapup.tv` zone. The deploy attaches both hostnames as custom domains of the Worker, which creates their DNS records. A hostname that already has a CNAME must have it deleted first: Cloudflare refused to attach `www.tapup.tv` over one. `npm run deploy:worker` does the same by hand with those two in the environment. Before either deploys, `scripts/keep-old-assets.mjs` copies the files of the earlier builds from the live site into the new one (a deploy replaces every file, and a page that is already open asks for its own build's game scripts by name); `builds.json` lists them, and a file no build has made for two days is dropped. Cloudflare answers from the old version and the new one for some seconds after a deploy, and a new page whose script is asked of the old version would stay blank, so `scripts/deploy-worker.mjs` deploys twice when the page changed: first the new build with the page the site has now, then, once the site has answered for the new page's files for 30 s on end, with its own page. A deploy leaves the open connections as they are, so an open TV or phone asks the site for its build on every connection and every ten seconds while its room rests, and loads itself again outside a game when that is not its own (`apps/web/src/build.ts`), keeping its room and seat. Each page also tells its room which build it is on, and a room that is asked to start a game while a screen is behind the build it serves closes that screen's connection, which sends it for the new page, and starts the game once the screens are back, or after five seconds (fifteen when the host or a player the game needs is still loading) (`apps/api/worker/room.ts`). The files of a build from before pages did that are not kept, so the 404 for a game script reloads them.

Free plan: the Worker bundle (about 620 KB gzipped of 3 MB) and the static files fit, and static files are not counted. What is counted per day: 100,000 Worker requests (one per socket opened or page route), 100,000 Durable Object requests (one per socket, per alarm, and per 20 messages from a TV or phone), and 13,000 GB-s of Durable Object time, which is about 28 hours a day of rooms held in memory, summed over all rooms. A room is in memory while a game runs and, in practice, while anyone is connected: every TV and phone pings each 15 s for clock sync, and an object needs about 10 s of quiet to hibernate, so only a room with nobody connected costs nothing. Past a limit, rooms fail until midnight UTC.

## How it works

- `/` is the TV. It opens a room with a 4-letter code and shows a QR code for `<origin>/j/<CODE>`. The TV keeps a token in `localStorage`, so reloading it returns to the same room.
- `/j/<CODE>` is the phone. Enter a name (12 characters max) to take a seat; `/j` asks for the code for people who cannot scan. The phone keeps a per-room token, so a reload or a screen lock returns to the same seat.
- Up to 8 players; the first one in is the host. A phone that disconnects keeps its seat for 60 s; when it is the host's, the next player who is connected becomes host after 5 s, and the first host gets the room back on return. A room closes 10 minutes after its TV leaves.
- On the Node server state is in memory only: restarting it closes every room.

```
apps/web/          the TV and phone pages: src/{tv,pad}/, src/net.ts (transport, reconnect), src/games.ts (loads a game's screens when a room needs them)
apps/api/          the room server: src/ on Node (index.ts, hub.ts, rooms.ts, transport/), worker/ on Cloudflare
packages/engine/   what games run on: the builder, runtime.ts, game-sdk.ts, avatars, sprites, phone gestures
packages/games/    one folder per game, and index.ts with the list of them
packages/shared/   what both apps use: protocol.ts (zod schemas for every message), results, join links
assets/kit/        the source of the sprite kit (`npm run assets`)
e2e/               harness.ts (TV + phone contexts)  lobby.spec.ts
```

The apps and packages are npm workspaces, installed together by the `npm install` at the root. They import each other by name (`@tapup/engine/runtime`, `@tapup/shared/protocol`), and each `package.json` lists what the package uses. `packages/engine/package.json` lists the paths the engine offers. The engine imports no other package, `shared` imports the engine, and games import both.

## Protocol

One JSON envelope both ways, `{ t, d }`, validated with zod on receipt; invalid messages are dropped.

| Direction | Messages |
|---|---|
| client -> server | `tv.hello {tvToken?}`, `pad.hello {code, name?, avatar?, playerToken?}`, `pad.look {avatar}`, `ping {c}` |
| server -> client | `welcome {role, code, playerId?, token}`, `room {code, phase, players, hostId, gameId, maxPlayers}`, `pong {c, s}`, `error {code}` |

## Transport

The client opens a WebSocket at `/ws`. If a WebSocket fails to open twice in a row it falls back to `GET /sse?sid=` (server to client) plus `POST /in?sid=` (client to server). Both sit behind one interface in `apps/web/src/net.ts`; the TV shows which one is in use in its top-right corner. Add `?transport=sse` or `?transport=ws` to a URL to force one.

**Through the Devin App proxy:** not confirmed yet. The App URL is behind Devin sign-in, which the build machine's browser does not have, so this could only be checked locally, where both transports pass the same e2e suite. The server logs the transport of every TV and phone that attaches (`tv attached to room ABCD over ws`), so the first signed-in visit to the App settles it; record the result here.
