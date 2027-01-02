import { useEffect } from 'react';
import type { RoomPhase } from '@tapup/shared/protocol';
import type { Status } from './net';
import { BASE } from './site';

const MOVED_TO = 'gameroom.build';
/** Kept by the page's own HTML (`index.html`), which loads the page again when its script or its styles fail to arrive. */
const BLANK = 'gameroom.blank';
/**
 * How long a page waits before each further time it loads itself again for one build: a second apart first, for a
 * site that answers from the old files and the new ones by turns, then longer, for one that hands out the old page
 * for good.
 */
const MOVE_AGAIN_MS = [1_000, 5_000, 10_000, 15_000];
const RETRY_MS = 5_000;
/** How long a resting room can be on the build before without knowing: a deploy leaves its connections open. */
const ASK_AGAIN_MS = 10_000;
/** How soon a page asks again while it is behind a build it loaded itself for. */
const SOON_MS = 1_000;
/**
 * How long after a load that brought the page before back the site may still answer from the old files and the new by
 * turns: it names the old build to a page that is on it, or the new one before its script is there.
 */
const SETTLING_MS = 20_000;

/** The build a page belongs to: the script its HTML starts, which every build names by its content. */
export function buildOf(doc: Document): string | undefined {
  return doc.querySelector('script[type="module"][src]')?.getAttribute('src') ?? undefined;
}

/**
 * The build the site serves now; `undefined` when the site cannot be asked. For a moment after a deploy the site
 * answers some requests from the new files and some from the old ones, so a build other than `own` counts only once
 * its script is there too: a page that loaded itself again for a script that is missing would stay blank.
 */
export async function liveBuild(
  fetch: typeof globalThis.fetch = globalThis.fetch,
  own: string | undefined = buildOf(document),
): Promise<string | undefined> {
  try {
    const page = await fetch(BASE, { cache: 'no-store' });
    if (!page.ok) return undefined;
    const build = buildOf(new DOMParser().parseFromString(await page.text(), 'text/html'));
    if (!build || build === own) return build;
    return (await fetch(build, { method: 'HEAD', cache: 'no-store' })).ok ? build : undefined;
  } catch {
    return undefined;
  }
}

/**
 * How long it is until the page may load itself again to reach `build`: nothing for a build it has not tried, and
 * `Infinity` once it has tried as often as it will, or when it cannot remember having tried.
 */
export function movesAgainIn(
  build: string,
  // Asked for inside the `try`: a browser that blocks storage throws on the read of `sessionStorage` itself.
  storage: () => Pick<Storage, 'getItem'> = () => sessionStorage,
  now = Date.now(),
): number {
  try {
    const [moves, at, to] = (storage().getItem(MOVED_TO) ?? '').split(' ');
    const tries = to === build ? Number(moves) : 0;
    if (tries === 0) return 0;
    const wait = MOVE_AGAIN_MS[tries - 1];
    return wait === undefined ? Infinity : Math.max(0, Number(at) + wait - now);
  } catch {
    return Infinity;
  }
}

/**
 * Whether the page, on `own`, loaded itself a moment ago to reach another build and may do so again. The page keeps
 * that with its tab, not with its connection: the room closes the socket of a screen behind its build, and the page
 * that connects again must not take the site's next answer from the old files for a site that has nothing new.
 */
export function cameBackBehind(
  own: string | undefined,
  storage: () => Pick<Storage, 'getItem'> = () => sessionStorage,
  now = Date.now(),
): boolean {
  try {
    const [, at, to] = (storage().getItem(MOVED_TO) ?? '').split(' ');
    return !!to && to !== own && now - Number(at) < SETTLING_MS && movesAgainIn(to, storage, now) < Infinity;
  } catch {
    return false;
  }
}

/**
 * Loads the page again to reach `build`. The load can bring the page before back while the site is still settling, so
 * it is tried again, each time after a longer wait and no more than a few times for a build: a site that hands out
 * the page before for good must not be asked for it without end. Returns whether it did.
 */
export function moveTo(
  build: string,
  reload: () => void = () => location.reload(),
  storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => sessionStorage,
  now = Date.now(),
): boolean {
  try {
    if (movesAgainIn(build, storage, now) > 0) return false;
    const store = storage();
    const [moves, , to] = (store.getItem(MOVED_TO) ?? '').split(' ');
    store.setItem(MOVED_TO, `${(to === build ? Number(moves) : 0) + 1} ${now} ${build}`);
  } catch {
    // Storage is blocked, so nothing would stop a second reload: stay on this page.
    return false;
  }
  reload();
  return true;
}

/** The page's script is running, so the next one that fails to arrive is counted from nothing. */
export function arrived(storage: () => Pick<Storage, 'removeItem'> = () => sessionStorage): void {
  try {
    storage().removeItem(BLANK);
  } catch {
    // Nothing was stored.
  }
}

/**
 * A deploy leaves every open TV and phone on the code before it, talking to a server that has moved on: a game whose
 * server side changed sends them a view they cannot draw. So a page asks the site which build it serves, on every
 * connection, whenever the room comes to rest and again and again while it rests (a deploy on Cloudflare leaves the
 * connections open, so nothing tells a resting room of it), and loads itself again when that is not its own. `rest` is the phase the room rests in, or null while the page must stay as it is: a game is never
 * interrupted, and the room and the seat are kept by their tokens, so nobody has to do anything.
 */
export function useLiveBuild(status: Status, rest: RoomPhase | null): void {
  useEffect(() => {
    if (status !== 'open' || rest === null) return;
    let wanted = true;
    let next: number | undefined;
    const ask = async () => {
      const build = await liveBuild();
      if (!wanted) return;
      const own = buildOf(document);
      let wait = build ? ASK_AGAIN_MS : RETRY_MS;
      // Asked of each answer, not of each new one: a load that brought the page before back is tried again, and as
      // soon as it may be, not a whole round later: the room holds a start for every screen that is still on it.
      if (build && own && build !== own) {
        const again = moveTo(build) ? 0 : movesAgainIn(build);
        // A page that cannot remember its loads, or has loaded as often as it will, has nothing to hurry for.
        if (again > 0 && again < Infinity) wait = Math.min(again, ASK_AGAIN_MS);
      } else if (cameBackBehind(own)) {
        // The site named another build a moment ago and not now: it answers from the old files and the new by turns.
        wait = SOON_MS;
      }
      next = window.setTimeout(ask, wait);
    };
    void ask();
    return () => {
      wanted = false;
      clearTimeout(next);
    };
  }, [status, rest]);
}
