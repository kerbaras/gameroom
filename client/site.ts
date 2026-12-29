/** Where this build is served from and which room server it talks to. */

/** The path the client is served under, with a trailing slash: `/`, or `/gameroom/` on GitHub Pages. */
export const BASE: string = import.meta.env.BASE_URL;

/** The room server's origin when the client is hosted somewhere else (a static host); unset means same origin. */
const REMOTE: string | undefined = import.meta.env.VITE_SERVER_URL || undefined;

/** True when the room server is on another origin, where only the WebSocket transport is available. */
export const remoteServer = REMOTE !== undefined && new URL(REMOTE).origin !== location.origin;

/** The path segments after the base: `/gameroom/j/ABCD` -> `['j', 'ABCD']`. */
export function routeSegments(pathname: string, base = BASE): string[] {
  const rest = `${pathname}/`.startsWith(base) ? pathname.slice(base.length) : pathname;
  return rest.split('/').filter(Boolean);
}

/** The phone's join path, with a room code or without (`/j`, the type-the-code page). */
export function joinPath(code?: string, base = BASE): string {
  return `${base}j${code ? `/${code}` : ''}`;
}

/** A room server endpoint (`/ws`, `/sse`, `/in`) as an absolute URL. */
export function serverUrl(path: string, protocol: 'http' | 'ws' = 'http'): string {
  const url = new URL(path, REMOTE ?? location.origin);
  if (protocol === 'ws') url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.href;
}
