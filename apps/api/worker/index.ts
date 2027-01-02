import { codeAllowed, randomCode } from '../src/rooms';
import { RoomCode, type ServerMsg } from '@tapup/shared/protocol';

import { servedBuild } from './room';

export { RoomObject } from './room';

export interface Env {
  ROOMS: DurableObjectNamespace;
  ASSETS: Fetcher;
  /** The version of the Worker this is; a room in play through a deploy stays on the one before. */
  CF_VERSION_METADATA?: WorkerVersionMetadata;
  ROOM_TTL_MIN?: string;
  SEAT_GRACE_SEC?: string;
}

/** How many codes a new TV is offered before it is told to come back later. */
const OPEN_TRIES = 8;
/** Longer than any script's path: a socket carries its build for as long as it is open. */
const MAX_BUILD = 200;

/** The build this version of the site serves, read once for as long as this instance runs. */
let serving: Promise<string | undefined> | undefined;

const notFound = () => Response.json({ error: 'not found' }, { status: 404 });

/** A socket for a code no room can have: every message is answered with "no such room". */
function noRoom(): Response {
  const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
  server.accept();
  const msg: ServerMsg = { t: 'error', d: { code: 'room_not_found' } };
  server.addEventListener('message', () => server.send(JSON.stringify(msg)));
  return new Response(null, { status: 101, webSocket: client });
}

/**
 * Hands a WebSocket to its room. Each room is one Durable Object named by its code, so `?room=CODE`
 * says where to go; a TV that names none is opening a new room and gets the first free code.
 */
async function socket(req: Request, url: URL, env: Env): Promise<Response> {
  if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected a WebSocket', { status: 426 });
  const room = (code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));

  // The build the page is on, for a room that will not start a game on a page behind its own.
  const build = url.searchParams.get('build')?.slice(0, MAX_BUILD);
  // The build the site serves now and when its version was made, for a room a deploy left on the version before.
  const site = await (serving ??= servedBuild(env.ASSETS));
  if (!site) serving = undefined;
  const made = env.CF_VERSION_METADATA?.timestamp;
  const to = (code: string, open = false) => {
    const at = new URL(`${url.origin}/ws?room=${code}`);
    if (open) at.searchParams.set('open', '1');
    if (build) at.searchParams.set('build', build);
    if (site && made) {
      at.searchParams.set('site', site);
      at.searchParams.set('at', made);
    }
    return new Request(at, req);
  };
  const asked = url.searchParams.get('room');
  if (asked !== null) {
    const code = RoomCode.safeParse(asked);
    if (!code.success || !codeAllowed(code.data)) return noRoom();
    return room(code.data).fetch(to(code.data));
  }
  for (let i = 0; i < OPEN_TRIES; i++) {
    const code = randomCode();
    if (!codeAllowed(code)) continue;
    const res = await room(code).fetch(to(code, true));
    if (res.status !== 409) return res;
  }
  return new Response('no free room code', { status: 503 });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // A doubled slash (/j//CODE) is a slip of the thumb, not a file: send it to the path it meant.
    if (req.method === 'GET' && url.pathname.includes('//')) {
      return new Response(null, { status: 308, headers: { location: url.pathname.replace(/\/{2,}/g, '/') + url.search } });
    }
    if (url.pathname === '/ws') return socket(req, url, env);
    if (url.pathname === '/healthz') return Response.json({ ok: true });
    // Files are served before this Worker runs, so what is left is a client-side route (/j, /j/CODE) or nothing.
    if (req.method !== 'GET' || /^\/(assets\/|sse$|in$)/.test(url.pathname)) return notFound();
    return env.ASSETS.fetch(new Request(new URL('/', url), req));
  },
} satisfies ExportedHandler<Env>;
