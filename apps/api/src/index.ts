import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { Hub } from './hub';
import { RoomStore } from './rooms';
import { attachSse } from './transport/sse';
import { attachWebSocket } from './transport/ws';

const PORT = Number(process.env.PORT ?? 3000);
const ROOM_TTL_MIN = Number(process.env.ROOM_TTL_MIN ?? 180);
const SEAT_GRACE_SEC = Number(process.env.SEAT_GRACE_SEC ?? 60);
const HOST_GRACE_SEC = Number(process.env.HOST_GRACE_SEC ?? 5);

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, disableRequestLogging: true });
const store = new RoomStore({
  roomTtlMs: ROOM_TTL_MIN * 60_000,
  seatGraceMs: SEAT_GRACE_SEC * 1000,
  hostGraceMs: HOST_GRACE_SEC * 1000,
});
const hub = new Hub(store, (msg, extra) => app.log.info(extra === undefined ? {} : { extra }, msg));

attachSse(app, hub);
attachWebSocket(app.server, hub);

app.get('/healthz', () => ({ ok: true, rooms: store.size }));

// A doubled slash (/j//CODE) is a slip of the thumb, not a file: send it to the path it meant.
app.addHook('onRequest', async (req, reply) => {
  const at = req.url.indexOf('?');
  const path = at === -1 ? req.url : req.url.slice(0, at);
  if (req.method === 'GET' && path.includes('//')) {
    return reply.redirect(path.replace(/\/{2,}/g, '/') + req.url.slice(path.length), 308);
  }
});

const clientDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client');
if (existsSync(clientDir)) {
  await app.register(fastifyStatic, {
    root: clientDir,
    // Built files, games' art included, carry a fingerprint in their name, so a TV or phone may keep them for good.
    setHeaders: (res, file) => {
      if (file.startsWith(path.join(clientDir, 'assets'))) res.header('cache-control', 'public, max-age=31536000, immutable');
    },
  });
  // Client-side routes (/j, /j/CODE) all load the same bundle.
  app.setNotFoundHandler((req, reply) =>
    req.method === 'GET' && !req.url.startsWith('/assets/')
      ? reply.sendFile('index.html')
      : reply.code(404).send({ error: 'not found' }),
  );
}

setInterval(() => hub.sweep(), 5_000).unref();

await app.listen({ port: PORT, host: '0.0.0.0' });
