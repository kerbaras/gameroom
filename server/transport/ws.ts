import type { Server } from 'node:http';
import { WebSocketServer } from 'ws';
import type { Conn, Hub } from '../hub';

const HEARTBEAT_MS = 15_000;

export function attachWebSocket(server: Server, hub: Hub, path = '/ws'): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url ?? '/', 'http://x').pathname !== path) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => {
      let alive = true;
      const conn: Conn = {
      transport: 'ws',
        send: (msg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg)),
        close: () => ws.close(),
      };
      const heartbeat = setInterval(() => {
        if (!alive) return ws.terminate();
        alive = false;
        ws.ping();
      }, HEARTBEAT_MS);

      ws.on('pong', () => (alive = true));
      ws.on('message', (data) => {
        alive = true;
        try {
          hub.handle(conn, JSON.parse(data.toString()));
        } catch {
          // not JSON: drop
        }
      });
      ws.on('close', () => {
        clearInterval(heartbeat);
        hub.disconnected(conn);
      });
      ws.on('error', () => ws.terminate());
    });
  });

  return wss;
}
