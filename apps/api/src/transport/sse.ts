import type { FastifyInstance } from 'fastify';
import type { Conn, Hub } from '../hub';

const HEARTBEAT_MS = 15_000;
const SID = /^[\w-]{16,64}$/;

/** Fallback transport: server -> client over SSE, client -> server over POST /in. */
export function attachSse(app: FastifyInstance, hub: Hub): void {
  const conns = new Map<string, Conn>();

  app.get<{ Querystring: { sid?: string } }>('/sse', (req, reply) => {
    const sid = req.query.sid ?? '';
    if (!SID.test(sid) || conns.has(sid)) return reply.code(400).send({ error: 'bad sid' });

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': open\n\n');

    const conn: Conn = {
      transport: 'sse',
      send: (msg) => void (res.writableEnded || res.write(`data: ${JSON.stringify(msg)}\n\n`)),
      close: () => res.end(),
    };
    conns.set(sid, conn);
    const heartbeat = setInterval(() => res.write(': hb\n\n'), HEARTBEAT_MS);
    res.on('close', () => {
      clearInterval(heartbeat);
      conns.delete(sid);
      hub.disconnected(conn);
    });
  });

  app.post<{ Querystring: { sid?: string } }>('/in', { bodyLimit: 16 * 1024 }, (req, reply) => {
    const conn = conns.get(req.query.sid ?? '');
    if (!conn) return reply.code(410).send({ error: 'no stream' });
    hub.handle(conn, req.body);
    return reply.code(204).send();
  });
}
