import { RoomCode } from './protocol';

/** What a URL path opens: the TV, the room code form, or a room's join form. */
export type Route = { page: 'tv' } | { page: 'code'; invalid: boolean } | { page: 'join'; code: string };

/** Routes a path, forgiving the ways a join link gets mistyped: `/J/CODE`, `/join/CODE`, `/CODE`, `/j//CODE`. */
export function routeFor(pathname: string): Route {
  const [first, second] = pathname.split('/').filter(Boolean);
  if (first === undefined) return { page: 'tv' };
  const prefixed = /^j(oin)?$/i.test(first);
  const code = RoomCode.safeParse(prefixed ? (second ?? '') : first);
  if (code.success) return { page: 'join', code: code.data };
  return prefixed ? { page: 'code', invalid: second !== undefined } : { page: 'tv' };
}

/** The room code a pasted join link points at, with or without its scheme, host or the punctuation of the sentence around it; null when it has none. */
export function codeFromLink(text: string): string | null {
  for (const word of text.split(/\s+/)) {
    const path = word.replace(/^([a-z][a-z\d+.-]*:\/\/)?[^/]*/i, '').replace(/[?#].*$/, '').replace(/[^a-z\d/]+$/i, '');
    // The code sits at the end of the path, so a host that serves the app under a sub-path still reads.
    const parts = path.split('/').filter(Boolean);
    for (const tail of [parts.slice(-2), parts.slice(-1)]) {
      const route = routeFor(tail.join('/'));
      if (route.page === 'join') return route.code;
    }
  }
  return null;
}
