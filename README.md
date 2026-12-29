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
| `npm run e2e` | Playwright: 1 TV + phones against the production build (`npx playwright install chromium` once) |

Config: `PORT` (default 3000), `ROOM_TTL_MIN` (idle room lifetime, default 180), `LOG_LEVEL`.

## GitHub Pages

The client is also published at https://kerbaras.github.io/gameroom/ by `.github/workflows/pages.yml` on every push to `main`. Pages serves static files only, so that copy connects to the room server named in `.env.pages` (`VITE_SERVER_URL`) over WebSocket; there is no SSE fallback across origins. `npm run build:pages` builds it into `dist/pages` (apart from `dist/client`, which the server serves) under `/gameroom/` and copies `index.html` to `404.html`, which is how Pages serves `/gameroom/j/<CODE>`.

When the room server's address changes (a restarted Cloudflare quick tunnel gets a new one), the Pages copy stays on "Connecting…" until `VITE_SERVER_URL` is updated on `main` and the workflow has redeployed.

## How it works

- `/` is the TV. It opens a room with a 4-letter code and shows a QR code for `<origin>/j/<CODE>`. The TV keeps a token in `localStorage`, so reloading it returns to the same room.
- `/j/<CODE>` is the phone. Enter a name (12 characters max) to take a seat; `/j` asks for the code for people who cannot scan. The phone keeps a per-room token, so a reload or a screen lock returns to the same seat.
- Up to 8 players; the first one in is the host. A phone that disconnects keeps its seat for 60 s; when it is the host's, the next player who is connected becomes host after 5 s, and the first host gets the room back on return. A room closes 10 minutes after its TV leaves.
- State is in memory only: restarting the server closes every room.

```
server/   index.ts (Fastify)  rooms.ts (pure room logic)  hub.ts (connections <-> rooms)  transport/{ws,sse}.ts
shared/   protocol.ts (zod schemas for every message, used by both sides)
client/   tv/  pad/  net.ts (transport, reconnect)  useRoom.ts
e2e/      harness.ts (TV + phone contexts)  lobby.spec.ts
```

## Protocol

One JSON envelope both ways, `{ t, d }`, validated with zod on receipt; invalid messages are dropped.

| Direction | Messages |
|---|---|
| client -> server | `tv.hello {tvToken?}`, `pad.hello {code, name?, avatar?, playerToken?}`, `pad.look {avatar}`, `ping {c}` |
| server -> client | `welcome {role, code, playerId?, token}`, `room {code, phase, players, hostId, gameId, maxPlayers}`, `pong {c, s}`, `error {code}` |

## Transport

The client opens a WebSocket at `/ws`. If a WebSocket fails to open twice in a row it falls back to `GET /sse?sid=` (server to client) plus `POST /in?sid=` (client to server). Both sit behind one interface in `client/net.ts`; the TV shows which one is in use in its top-right corner. Add `?transport=sse` or `?transport=ws` to a URL to force one.

**Through the Devin App proxy:** not confirmed yet. The App URL is behind Devin sign-in, which the build machine's browser does not have, so this could only be checked locally, where both transports pass the same e2e suite. The server logs the transport of every TV and phone that attaches (`tv attached to room ABCD over ws`), so the first signed-in visit to the App settles it; record the result here.
