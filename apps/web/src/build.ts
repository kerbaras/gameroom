import { useEffect, useState } from 'react';
import type { RoomPhase } from '@tapup/shared/protocol';
import type { Status } from './net';
import { BASE } from './site';

const MOVED_TO = 'gameroom.build';
const RETRY_MS = 5_000;

/** The build a page belongs to: the script its HTML starts, which every build names by its content. */
export function buildOf(doc: Document): string | undefined {
  return doc.querySelector('script[type="module"][src]')?.getAttribute('src') ?? undefined;
}

/** The build the site serves now; `undefined` when the site cannot be asked. */
export async function liveBuild(fetch: typeof globalThis.fetch = globalThis.fetch): Promise<string | undefined> {
  try {
    const page = await fetch(BASE, { cache: 'no-store' });
    return page.ok ? buildOf(new DOMParser().parseFromString(await page.text(), 'text/html')) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Loads the page again to reach `build`, once per build: a site that still hands out the page before must not be
 * asked for it without end. Returns whether it did.
 */
export function moveTo(
  build: string,
  reload: () => void = () => location.reload(),
  // Asked for inside the `try`: a browser that blocks storage throws on the read of `sessionStorage` itself.
  storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => sessionStorage,
): boolean {
  try {
    const store = storage();
    if (store.getItem(MOVED_TO) === build) return false;
    store.setItem(MOVED_TO, build);
  } catch {
    // Storage is blocked, so nothing would stop a second reload: stay on this page.
    return false;
  }
  reload();
  return true;
}

/**
 * A deploy leaves every open TV and phone on the code before it, talking to a server that has moved on: a game whose
 * server side changed sends them a view they cannot draw. So a page asks the site which build it serves, on every
 * connection (a deploy closes them all) and whenever the room comes to rest, and loads itself again when that is not
 * its own. `rest` is the phase the room rests in, or null while the page must stay as it is: a game is never
 * interrupted, and the room and the seat are kept by their tokens, so nobody has to do anything.
 */
export function useLiveBuild(status: Status, rest: RoomPhase | null): void {
  const [live, setLive] = useState<string>();
  useEffect(() => {
    if (status !== 'open' || rest === null) return;
    let wanted = true;
    let retry: number | undefined;
    const ask = async () => {
      const build = await liveBuild();
      if (!wanted) return;
      if (build) setLive(build);
      else retry = window.setTimeout(ask, RETRY_MS);
    };
    void ask();
    return () => {
      wanted = false;
      clearTimeout(retry);
    };
  }, [status, rest]);

  useEffect(() => {
    const own = buildOf(document);
    if (rest !== null && live && own && live !== own) moveTo(live);
  }, [rest, live]);
}
