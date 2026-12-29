import { codeAllowed, randomCode } from '../src/rooms';
import { RoomCode, type ServerMsg } from '../../../packages/shared/protocol';

export { RoomObject } from './room';

export interface Env {
  ROOMS: DurableObjectNamespace;
  ASSETS: Fetcher;
  ROOM_TTL_MIN?: string;
  SEAT_GRACE_SEC?: string;
}

/** How many codes a new TV is offered before it is told to come back later. */
const OPEN_TRIES = 8;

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

  const asked = url.searchParams.get('room');
  if (asked !== null) {
    const code = RoomCode.safeParse(asked);
    if (!code.success || !codeAllowed(code.data)) return noRoom();
    return room(code.data).fetch(new Request(`${url.origin}/ws?room=${code.data}`, req));
  }
  for (let i = 0; i < OPEN_TRIES; i++) {
    const code = randomCode();
    if (!codeAllowed(code)) continue;
    const res = await room(code).fetch(new Request(`${url.origin}/ws?room=${code}&open=1`, req));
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
